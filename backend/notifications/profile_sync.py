from __future__ import annotations

import logging
from typing import Any

from django.conf import settings
from django.contrib.auth.models import User
from django.utils import timezone

from authentication.models import UserEmailPreference, UserProfile
from authentication.user_display import normalize_display_string
from notifications.customer_io import identify_person
from notifications.identity import customer_io_person_id

logger = logging.getLogger(__name__)


# Traits that must reach Customer.io even when empty. The generic filter below
# drops empty strings so a partial identify never blanks a good value — but for
# the push token that is exactly wrong: clearing the token locally then dropping
# it from the payload left a dead ExponentPushToken on the CIO profile forever.
_ALWAYS_SEND_TRAITS = frozenset({"expo_push_token"})


def build_identify_traits(user: User) -> dict[str, Any]:
    profile = UserProfile.objects.filter(user=user).select_related("user").first()
    prefs = UserEmailPreference.objects.filter(user=user).first()
    # CIO transactional templates often use {{ customer.first_name }}; never omit or
    # leave empty or Liquid falls back to "there" / blank while CDP has no trait.
    legal_first = normalize_display_string(user.first_name).strip()
    greeting = normalize_display_string(user.first_name or user.username or "there")
    traits: dict[str, Any] = {
        "id": customer_io_person_id(user),
        "email": (user.email or "").strip() or None,
        "first_name": legal_first or greeting,
        "last_name": user.last_name or "",
        "username": user.username or "",
        "workspace": "garzoni",
        "created_at": int(user.date_joined.timestamp()) if user.date_joined else None,
    }
    push_opt_in = bool(getattr(prefs, "push_notifications", True)) if prefs else True
    if profile:
        traits["subscription_status"] = profile.subscription_status or ""
        traits["is_premium"] = bool(profile.is_premium)
        traits["is_paying_customer"] = bool(profile.is_premium and profile.has_paid)
        traits["subscription_plan_id"] = profile.subscription_plan_id or ""
        traits["expo_push_token"] = profile.expo_push_token or ""
        # `has_mobile_app` is the gate every CIO journey uses to pick push over
        # email ("Has Mobile App?" conditional branch, `has_mobile_app eq true`).
        # It must therefore mean "push is deliverable AND wanted", not merely
        # "a token exists" — otherwise a user who turned push off in Settings
        # keeps getting routed down the push branch instead of the email one.
        traits["has_mobile_app"] = bool((profile.expo_push_token or "").strip()) and push_opt_in
        traits["email_reminder_preference"] = profile.email_reminder_preference or "none"
        traits["language"] = profile.language or ""
        if profile.last_login_date:
            traits["last_login_date"] = profile.last_login_date.isoformat()
        if profile.last_completed_date:
            traits["last_lesson_date"] = profile.last_completed_date.isoformat()
        traits["streak"] = int(profile.streak or 0)
        # last_active_at = max(last_login_date, last_completed_date) as unix ts.
        # CIO inactivity segments need a single timestamp regardless of activity type.
        candidates = [d for d in (profile.last_login_date, profile.last_completed_date) if d]
        if candidates:
            from datetime import datetime, time

            last_active_dt = datetime.combine(max(candidates), time.min)
            last_active_dt = timezone.make_aware(last_active_dt, timezone.get_current_timezone())
            traits["last_active_at"] = int(last_active_dt.timestamp())
    # Fallback when profile date fields are unset (29 users in CIO had null
    # last_active_at because profile.last_login_date was never written): use the
    # auth-managed user.last_login datetime, which Django updates on every login.
    if "last_active_at" not in traits and getattr(user, "last_login", None):
        traits["last_active_at"] = int(user.last_login.timestamp())
    if prefs:
        traits["marketing_opt_in"] = bool(prefs.marketing)
        traits["reminders_opt_in"] = bool(prefs.reminders)
        traits["weekly_digest_opt_in"] = bool(prefs.weekly_digest)
        traits["billing_alerts_opt_in"] = bool(prefs.billing_alerts)
        traits["streak_alerts_opt_in"] = bool(prefs.streak_alerts)
        traits["reminder_frequency"] = prefs.reminder_frequency or "weekly"
        traits["push_opt_in"] = push_opt_in
    if profile is not None:
        if profile.onboarding_completed_at:
            traits["onboarding_completed"] = True
        else:
            try:
                from onboarding.models import QuestionnaireProgress

                traits["onboarding_completed"] = QuestionnaireProgress.objects.filter(
                    user=user, status="completed"
                ).exists()
            except Exception:
                traits["onboarding_completed"] = False
        if profile.first_lesson_at:
            traits["first_lesson_at"] = int(profile.first_lesson_at.timestamp())
        if profile.last_seen_platform:
            traits["last_seen_platform"] = profile.last_seen_platform
    else:
        traits["onboarding_completed"] = False
    try:
        from education.models import LessonCompletion

        traits["lessons_completed"] = int(
            LessonCompletion.objects.filter(user_progress__user=user).count()
        )
    except Exception:
        traits["lessons_completed"] = 0
    # Per-user manage-preferences + one-click unsubscribe URLs so CIO templates
    # can render `{{customer.preferences_url}}` / `{{customer.unsubscribe_url}}`
    # instead of pointing recipients at /settings (which bounces them off the
    # auth wall when they're not logged in).
    #
    # These two traits must ALWAYS be present. A CIO template that renders
    # `{{customer.preferences_url}}` on a profile that lacks the trait does not
    # fall back — Liquid raises "undefined variable" and the send is dropped
    # with state=failed. That accounted for 43 of 355 emails created in the 60
    # days to 2026-08-20. The signed-token URL is the good one; the settings
    # page is the floor so the trait is never missing.
    web_base = (getattr(settings, "FRONTEND_URL", "") or "").rstrip("/")
    fallback_url = f"{web_base}/settings" if web_base else "https://www.garzoni.app/settings"
    traits["preferences_url"] = fallback_url
    traits["unsubscribe_url"] = fallback_url
    if profile is not None:
        api_base = (getattr(settings, "BACKEND_URL", "") or "").rstrip("/")
        if api_base:
            try:
                token = profile.get_unsubscribe_token()
                traits["preferences_url"] = f"{api_base}/email/preferences/?token={token}"
                traits["unsubscribe_url"] = f"{api_base}/email/unsubscribe/?token={token}"
            except Exception:
                # Best-effort: the signed URL is nicer, but the fallback above
                # already guarantees the trait exists.
                logger.debug("unsubscribe token URL build failed", exc_info=True)
    traits["last_seen_at"] = int(timezone.now().timestamp())

    def _keep(k: str, v: Any) -> bool:
        if v is None:
            return False
        if isinstance(v, bool):
            return True
        if v == "":
            return k in _ALWAYS_SEND_TRAITS
        return True

    return {k: v for k, v in traits.items() if _keep(k, v)}


class NotificationProfileSync:
    """Sync people to Customer.io (identify)."""

    def sync_user(self, user: User) -> tuple[bool, str | None]:
        pid = customer_io_person_id(user)
        traits = build_identify_traits(user)
        ok, err = identify_person(pid, traits)
        if not ok:
            logger.warning("Customer.io identify failed user=%s: %s", pid, err)
        return ok, err

    def delete_user(self, user: User) -> tuple[bool, str | None]:
        from notifications.customer_io import delete_person

        pid = customer_io_person_id(user)
        return delete_person(pid)

    def sync_device(
        self, user: User, token: str | None, platform: str | None = None
    ) -> tuple[bool, str | None]:
        """Push device state via traits (Expo token on profile).

        `has_mobile_app` travels with the token: it is the branch condition every
        journey uses, so writing the token without it leaves CIO routing on a
        stale gate (token present but `has_mobile_app=false`, or vice versa).
        """
        pid = customer_io_person_id(user)
        prefs = UserEmailPreference.objects.filter(user=user).first()
        push_opt_in = bool(getattr(prefs, "push_notifications", True)) if prefs else True
        traits: dict[str, Any] = {
            "expo_push_token": token or "",
            "has_mobile_app": bool((token or "").strip()) and push_opt_in,
        }
        if platform:
            traits["push_platform"] = platform
        return identify_person(pid, traits)
