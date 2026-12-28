import logging
import uuid
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.core import signing
from django.db import models, transaction
from django.utils import timezone

logger = logging.getLogger(__name__)


class UserProfile(models.Model):
    """
    The UserProfile model extends the default User model with additional attributes like earned money, points,
    referral details, and preferences such as dark mode and email reminders. It also tracks user activity
    through streaks and last completed dates, providing methods to update these attributes dynamically.
    """

    REMINDER_CHOICES = [
        ("none", "No Reminders"),
        ("weekly", "Weekly"),
        ("monthly", "Monthly"),
    ]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="profile")
    earned_money = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    points = models.IntegerField(default=0)
    # Google (and other) avatar URLs can exceed URLField's default max_length=200.
    profile_avatar = models.URLField(max_length=2000, null=True, blank=True)
    recommended_courses = models.JSONField(default=list, blank=True)
    recommendations_generated_at = models.DateTimeField(null=True, blank=True)
    path_input_hash = models.CharField(max_length=32, blank=True, default="")
    referral_code = models.CharField(
        max_length=20,
        unique=True,
        blank=False,
        null=True,
    )
    referral_points = models.PositiveIntegerField(default=0)
    dark_mode = models.BooleanField(default=False)
    has_paid = models.BooleanField(default=False)
    is_premium = models.BooleanField(default=False)
    subscription_plan_id = models.CharField(
        max_length=32,
        blank=True,
        null=True,
        help_text="Subscription tier identifier (starter, plus, pro).",
    )
    stripe_payment_id = models.CharField(max_length=255, blank=True, null=True, db_index=True)
    stripe_customer_id = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        db_index=True,
        help_text="Stripe customer ID; used for portal and to resolve subscription.",
    )
    stripe_subscription_id = models.CharField(
        max_length=255,
        blank=True,
        null=True,
        db_index=True,
        help_text="Stripe subscription ID for webhook updates (e.g. trial ended).",
    )
    subscription_status = models.CharField(
        max_length=50,
        default="inactive",
        help_text="Tracks the latest status returned by Stripe for this user's checkout session.",
    )
    trial_end = models.DateTimeField(
        null=True,
        blank=True,
        help_text="When the subscription trial ends (Stripe or RevenueCat); used for trial-ending reminder emails.",
    )
    email_reminder_preference = models.CharField(
        max_length=10, choices=REMINDER_CHOICES, default="weekly"
    )
    sound_enabled = models.BooleanField(
        default=True, help_text="Allow lesson/exercise audio feedback."
    )
    animations_enabled = models.BooleanField(
        default=True, help_text="Allow celebratory and mascot animations."
    )
    streak = models.IntegerField(default=0)
    last_completed_date = models.DateField(null=True, blank=True)
    # What the last break took, so a freeze can still give it back the day after.
    lost_streak = models.PositiveIntegerField(default=0)
    lost_streak_last_date = models.DateField(null=True, blank=True)
    last_login_date = models.DateField(null=True, blank=True)
    last_reminder_sent = models.DateTimeField(null=True, blank=True)
    # Duolingo-like hearts system (lives)
    hearts = models.PositiveSmallIntegerField(default=5)
    hearts_last_refill_at = models.DateTimeField(default=timezone.now)
    # Financial profile (single source of truth for tools)
    goal_types = models.JSONField(default=list, blank=True)
    timeframe = models.CharField(max_length=32, blank=True, default="")
    risk_comfort = models.CharField(max_length=32, blank=True, default="")
    income_range = models.CharField(max_length=64, blank=True, default="")
    savings_rate_estimate = models.CharField(max_length=32, blank=True, default="")
    investing_experience = models.CharField(max_length=32, blank=True, default="")
    # Expo / mobile push (lesson reminders, streak alerts); updated via POST /api/auth/push-token/
    expo_push_token = models.CharField(max_length=200, blank=True, null=True)
    # IANA zone reported by the device (e.g. "Europe/Bucharest"), sent alongside the
    # push token. Evening nudges are worthless if they land at 04:00 local, so the
    # streak sweep runs hourly and only picks users whose *local* hour matches.
    timezone_name = models.CharField(max_length=64, blank=True, default="")
    # App UI language ("en" | "ro") from the X-App-Language header, stored on the profile
    # fetch and sent to Customer.io so Romanian users can be segmented (audit 2026-11, 1.5).
    language = models.CharField(max_length=10, blank=True, default="")
    # Sign in with Apple: stable subject from Apple identity token (`sub` claim)
    apple_sub = models.CharField(
        max_length=255,
        unique=True,
        blank=True,
        null=True,
        db_index=True,
    )

    # Legal consent capture (GDPR Art. 7 — demonstrable consent). Set at signup
    # across every path (email/password, Google, Apple). terms_version pins which
    # document revision the user accepted so we can re-prompt when it changes.
    terms_version = models.CharField(max_length=32, blank=True, default="")
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    terms_accepted_ip = models.GenericIPAddressField(null=True, blank=True)
    # User confirmed they meet the minimum age (16, GDPR default) at signup.
    age_confirmed = models.BooleanField(default=False)
    # Client the account was created from: "web" | "ios" | "android" | "" (unknown,
    # e.g. accounts created before this was tracked). Powers the new-signups-by-
    # platform split in the admin analytics dashboard. Reporting-only.
    signup_platform = models.CharField(max_length=16, blank=True, default="")
    # First-touch acquisition context sent by the web register form: utm_* params,
    # referrer and landing path from the visitor's first page view. Empty for
    # mobile, Google OAuth and pre-2026-10 accounts. Reporting-only.
    signup_attribution = models.JSONField(default=dict, blank=True)
    # Last client seen on an authenticated request (updated at login + throttled middleware).
    last_seen_platform = models.CharField(max_length=16, blank=True, default="")
    # Last authenticated request timestamp (throttled to ~hourly by middleware).
    # auth.last_login only moves on token issuance; this shows real app usage.
    last_seen_at = models.DateTimeField(null=True, blank=True)
    # Set when onboarding questionnaire completes; powers signup → onboarding funnel.
    onboarding_completed_at = models.DateTimeField(null=True, blank=True)
    # First lesson completion timestamp; powers time-to-activate metrics.
    first_lesson_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return self.user.username

    def add_money(self, amount):
        amount = Decimal(str(amount))
        UserProfile.objects.filter(pk=self.pk).update(
            earned_money=models.F("earned_money") + amount
        )
        self.refresh_from_db(fields=["earned_money"])

    def add_points(self, points):
        UserProfile.objects.filter(pk=self.pk).update(points=models.F("points") + points)
        self.refresh_from_db(fields=["points"])

    def spend_points(self, amount: int) -> bool:
        """
        Debit `amount` points via a single conditional UPDATE (points >= amount),
        floored at 0. Returns True iff the debit applied. Safe under concurrency:
        two concurrent spends racing for the same balance can't both succeed and
        drive points negative, because the WHERE clause is evaluated atomically
        by the database for each UPDATE, not read-then-compared in Python.
        """
        amount = int(amount or 0)
        if amount <= 0:
            return False
        updated = UserProfile.objects.filter(pk=self.pk, points__gte=amount).update(
            points=models.F("points") - amount
        )
        if updated:
            self.refresh_from_db(fields=["points"])
        return bool(updated)

    def local_now(self):
        """
        `now` in this profile's own timezone, falling back to server local time
        when the device never reported one.

        The streak is a claim about the user's day, not the server's. Deciding it
        on `TIME_ZONE` (Europe/London) silently ate a day for anyone far enough
        east or west of it — a Bucharest user finishing a lesson at 01:00 local
        was still recorded against the previous London day.
        """
        tz_name = (self.timezone_name or "").strip()
        if tz_name:
            try:
                from zoneinfo import ZoneInfo

                return timezone.now().astimezone(ZoneInfo(tz_name))
            except Exception:
                logger.warning(
                    "invalid profile timezone_name=%r, falling back to server time",
                    tz_name,
                    exc_info=True,
                )
        return timezone.localtime()

    def local_today(self):
        """Today's date in this profile's own timezone. See {@link local_now}."""
        return self.local_now().date()

    def _try_bridge_one_gap_day_with_freeze(self, today) -> bool:
        """
        If the profile is more than one calendar day behind `today`, consume one
        streak freeze (if available) and advance `last_completed_date` by one day.
        Emits a zero-value ledger row for auditing.
        """
        if not self.last_completed_date:
            return False
        if (today - self.last_completed_date).days <= 1:
            return False

        from gamification.services.rewards import grant_reward
        from gamification.services.streak_freezes import consume_one_streak_freeze

        if not consume_one_streak_freeze(self.user):
            return False

        old = self.last_completed_date
        self.last_completed_date = old + timedelta(days=1)
        self.save(update_fields=["last_completed_date"])

        evt = (
            f"streak_freeze_used:{self.user_id}:"
            f"{today.isoformat()}:{old.isoformat()}->{self.last_completed_date.isoformat()}"
        )
        try:
            grant_reward(
                self.user,
                evt[:220],
                points=0,
                coins=Decimal("0"),
                bump_streak="none",
                evaluate_badges=False,
                record_zero_ledger=True,
            )
        except Exception:
            logger.debug("streak freeze ledger skipped", exc_info=True)
        return True

    def _bridge_gap_days_with_freezes(self, today) -> None:
        while self._try_bridge_one_gap_day_with_freeze(today):
            pass

    def update_streak(self):
        """
        Canonical learning streak on the profile. Consumes streak freezes one day
        at a time when the user returns after a gap.

        "Today" is the user's own day, not the server's — see {@link local_now}.
        """
        today = self.local_today()

        if self.last_completed_date == today:
            return

        if not self.last_completed_date:
            self.streak = 1
            self.last_completed_date = today
            self.save(update_fields=["streak", "last_completed_date"])
            return

        self._bridge_gap_days_with_freezes(today)

        difference = (today - self.last_completed_date).days
        if difference <= 0:
            return
        if difference == 1:
            self.streak = int(self.streak or 0) + 1
            self.last_completed_date = today
            self.save(update_fields=["streak", "last_completed_date"])
            return

        prior_streak = int(self.streak or 0)
        self.lost_streak = prior_streak
        self.lost_streak_last_date = self.last_completed_date
        self.streak = 1
        self.last_completed_date = today
        self.save(
            update_fields=[
                "streak",
                "last_completed_date",
                "lost_streak",
                "lost_streak_last_date",
            ]
        )
        if prior_streak > 3 and getattr(self, "user_id", None):

            def _notify_streak_broken():
                try:
                    from authentication.tasks import send_streak_broken_email

                    send_streak_broken_email.delay(self.user_id, prior_streak)
                except Exception:
                    logger.warning(
                        "streak_broken_notify_enqueue_failed user_id=%s",
                        self.user_id,
                        exc_info=True,
                    )

            transaction.on_commit(_notify_streak_broken)

    def restorable_streak(self) -> int:
        """The streak one freeze would bring back: only when a single day was missed."""
        if not self.lost_streak or not self.lost_streak_last_date:
            return 0
        if (self.local_today() - self.lost_streak_last_date).days != 2:
            return 0
        return int(self.lost_streak)

    def restore_lost_streak(self) -> bool:
        """Spend one freeze to undo yesterday's break. Today's lesson, if done, still counts."""
        from gamification.services.streak_freezes import consume_one_streak_freeze

        lost = self.restorable_streak()
        if not lost or not consume_one_streak_freeze(self.user):
            return False
        today = self.local_today()
        done_today = self.last_completed_date == today
        self.streak = lost + 1 if done_today else lost
        self.last_completed_date = today if done_today else today - timedelta(days=1)
        self.lost_streak = 0
        self.lost_streak_last_date = None
        self.save(
            update_fields=[
                "streak",
                "last_completed_date",
                "lost_streak",
                "lost_streak_last_date",
            ]
        )
        return True

    def apply_manual_streak_freezes(self, max_uses: int = 1) -> int:
        """Use up to `max_uses` freezes without requiring a lesson completion."""
        today = self.local_today()
        used = 0
        for _ in range(max(0, int(max_uses))):
            if not self._try_bridge_one_gap_day_with_freeze(today):
                break
            used += 1
        return used

    def save(self, *args, **kwargs):
        if not self.referral_code or self.referral_code.strip() == "":
            self.referral_code = None
        if not self.referral_code:
            self.referral_code = uuid.uuid4().hex[:8].upper()
        super().save(*args, **kwargs)

    def get_unsubscribe_token(self) -> str:
        """
        One-click unsubscribe token for reminder emails.
        Uses Django signing so we don't need to store a token in the DB.
        """
        return signing.dumps(
            {"profile_id": self.pk},
            salt="garzoni.email.unsubscribe",
        )

    class Meta:
        verbose_name = "User Profile"
        verbose_name_plural = "User Profiles"
        db_table = "core_userprofile"
        indexes = [
            # The streak-at-risk sweep runs hourly now (once per local-evening
            # timezone) instead of once a day, so its candidate query went from
            # one sequential scan of this table per day to 24.
            models.Index(
                fields=["last_completed_date", "streak"],
                name="userprofile_streak_idx",
            ),
        ]


class UserEmailPreference(models.Model):
    """Per-email-category preferences and reminder cadence."""

    REMINDER_FREQUENCY_CHOICES = [
        ("none", "No Reminders"),
        ("weekly", "Weekly"),
        ("monthly", "Monthly"),
    ]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="email_preferences")
    reminders = models.BooleanField(default=True)
    streak_alerts = models.BooleanField(default=True)
    weekly_digest = models.BooleanField(default=True)
    billing_alerts = models.BooleanField(default=True)
    marketing = models.BooleanField(default=False)
    push_notifications = models.BooleanField(
        default=True,
        help_text="Allow push notifications; enforced in NotificationService before transactional push.",
    )
    reminder_frequency = models.CharField(
        max_length=10, choices=REMINDER_FREQUENCY_CHOICES, default="weekly"
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "core_useremailpreference"

    def __str__(self):
        return f"Email prefs for {self.user.username}"


class Referral(models.Model):
    """
    Tracks referrals made by users. Links the referrer to the referred user and records the timestamp of the referral.
    Ensures that each referred user is linked to only one referrer.
    """

    REWARD_STATUS_PENDING = "pending"
    REWARD_STATUS_EARNED = "earned"
    REWARD_STATUS_CHOICES = [
        (REWARD_STATUS_PENDING, "Pending"),
        (REWARD_STATUS_EARNED, "Earned"),
    ]

    referrer = models.ForeignKey(User, on_delete=models.CASCADE, related_name="referrals_made")
    referred_user = models.OneToOneField(
        User, on_delete=models.CASCADE, related_name="referral_received"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    # Snapshot of referrer's public code at attribution time (not globally unique).
    referral_code = models.CharField(max_length=20, blank=True)
    referral_points = models.PositiveIntegerField(default=0)

    reward_status = models.CharField(
        max_length=16,
        choices=REWARD_STATUS_CHOICES,
        default=REWARD_STATUS_PENDING,
        db_index=True,
    )
    earned_at = models.DateTimeField(null=True, blank=True)

    referrer_promo_code = models.CharField(max_length=64, blank=True, default="")
    referrer_promo_stripe_id = models.CharField(max_length=64, blank=True, default="")
    referee_promo_code = models.CharField(max_length=64, blank=True, default="")
    referee_promo_stripe_id = models.CharField(max_length=64, blank=True, default="")
    referrer_redeemed_at = models.DateTimeField(null=True, blank=True)
    referee_redeemed_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"{self.referrer.username} -> {self.referred_user.username}"

    class Meta:
        db_table = "core_referral"


class FriendRequest(models.Model):
    """
    Represents a friend request between two users. Tracks the sender, receiver,
    the status of the request (pending, accepted, or rejected), and the timestamp of creation.
    """

    STATUS_CHOICES = [
        ("pending", "Pending"),
        ("accepted", "Accepted"),
        ("rejected", "Rejected"),
    ]

    sender = models.ForeignKey(User, on_delete=models.CASCADE, related_name="sent_requests")
    receiver = models.ForeignKey(User, on_delete=models.CASCADE, related_name="received_requests")
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="pending")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("sender", "receiver")
        db_table = "core_friendrequest"

    def __str__(self):
        return f"{self.sender.username} -> {self.receiver.username}"
