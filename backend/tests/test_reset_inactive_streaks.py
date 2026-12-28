"""Tests for education.tasks.reset_inactive_streaks (annotate + inactivity threshold)."""

from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone

from authentication.models import UserProfile
from education.models import Course, Path, UserProgress
from education.tasks import reset_inactive_streaks


class ResetInactiveStreaksTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="streakuser", password="test-pass-123!")
        self.path = Path.objects.create(title="P", description="")
        self.course = Course.objects.create(title="C", description="", path=self.path)

    def test_annotate_resolves_user_progress_max_date(self):
        """Regression: ORM must use related_name user_progress, not userprogress."""
        today = timezone.localdate()
        UserProgress.objects.create(
            user=self.user,
            course=self.course,
            last_course_activity_date=today - timedelta(days=1),
        )
        # Should not raise FieldError
        reset_inactive_streaks.apply()

    def test_no_reset_when_active_today(self):
        today = timezone.localdate()
        UserProgress.objects.create(
            user=self.user,
            course=self.course,
            last_course_activity_date=today,
        )
        profile = self.user.profile
        UserProfile.objects.filter(pk=profile.pk).update(streak=4, last_completed_date=today)
        reset_inactive_streaks.apply()
        profile.refresh_from_db()
        self.assertEqual(profile.streak, 4)

    def test_no_reset_when_inactive_one_calendar_day(self):
        today = timezone.localdate()
        UserProgress.objects.create(
            user=self.user,
            course=self.course,
            last_course_activity_date=today - timedelta(days=1),
        )
        profile = self.user.profile
        UserProfile.objects.filter(pk=profile.pk).update(
            streak=3, last_completed_date=today - timedelta(days=1)
        )
        reset_inactive_streaks.apply()
        profile.refresh_from_db()
        self.assertEqual(profile.streak, 3)

    def test_reset_when_inactive_two_plus_calendar_days(self):
        today = timezone.localdate()
        UserProgress.objects.create(
            user=self.user,
            course=self.course,
            last_course_activity_date=today - timedelta(days=3),
        )
        profile = self.user.profile
        UserProfile.objects.filter(pk=profile.pk).update(
            streak=5, last_completed_date=today - timedelta(days=3)
        )
        with patch("authentication.tasks.send_streak_broken_email") as m:
            reset_inactive_streaks.apply()
            m.delay.assert_called_once_with(self.user.id, 5)
        profile.refresh_from_db()
        self.assertEqual(profile.streak, 0)
        self.assertIsNone(profile.last_completed_date)
        self.assertEqual(
            UserProgress.objects.get(user=self.user, course=self.course).learning_session_count,
            0,
        )

    def test_no_streak_broken_email_when_prior_streak_le_three(self):
        today = timezone.localdate()
        UserProgress.objects.create(
            user=self.user,
            course=self.course,
            last_course_activity_date=today - timedelta(days=3),
        )
        profile = self.user.profile
        UserProfile.objects.filter(pk=profile.pk).update(
            streak=2, last_completed_date=today - timedelta(days=3)
        )
        with patch("authentication.tasks.send_streak_broken_email") as m:
            reset_inactive_streaks.apply()
            m.delay.assert_not_called()
        profile.refresh_from_db()
        self.assertEqual(profile.streak, 0)

    def test_max_last_activity_across_courses(self):
        today = timezone.localdate()
        course2 = Course.objects.create(title="C2", description="", path=self.path)
        UserProgress.objects.create(
            user=self.user,
            course=self.course,
            last_course_activity_date=today - timedelta(days=10),
        )
        UserProgress.objects.create(
            user=self.user,
            course=course2,
            last_course_activity_date=today,
        )
        profile = self.user.profile
        UserProfile.objects.filter(pk=profile.pk).update(streak=2, last_completed_date=today)
        reset_inactive_streaks.apply()
        profile.refresh_from_db()
        self.assertEqual(profile.streak, 2)

    def test_owned_freeze_covers_the_missed_day(self):
        from gamification.models import StreakItem

        today = timezone.localdate()
        profile = self.user.profile
        UserProfile.objects.filter(pk=profile.pk).update(
            streak=5, last_completed_date=today - timedelta(days=2)
        )
        StreakItem.objects.create(user=self.user, item_type="streak_freeze", quantity=1)

        reset_inactive_streaks.apply()

        profile.refresh_from_db()
        self.assertEqual(profile.streak, 5)
        self.assertEqual(profile.last_completed_date, today - timedelta(days=1))
        self.assertEqual(StreakItem.objects.get(user=self.user).quantity, 0)

    def test_streak_meta_says_when_today_already_counts(self):
        from rest_framework.test import APIClient

        from authentication.services.profile import invalidate_profile_cache

        profile = self.user.profile
        client = APIClient()
        client.force_authenticate(self.user)
        for last, expected in ((profile.local_today(), True), (None, False)):
            with self.subTest(last=last):
                UserProfile.objects.filter(pk=profile.pk).update(streak=1, last_completed_date=last)
                self.user.refresh_from_db()
                invalidate_profile_cache(self.user)
                body = client.get("/api/userprofile/").json()
                self.assertIs(body["streak_meta"]["completed_today"], expected)


class RestoreLostStreakTests(TestCase):
    def setUp(self):
        from rest_framework.test import APIClient

        self.user = User.objects.create_user(username="restoreuser", password="test-pass-123!")
        self.today = self.user.profile.local_today()
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def _break_streak(self, days_ago, coins=10):
        UserProfile.objects.filter(user=self.user).update(
            streak=6, last_completed_date=self.today - timedelta(days=days_ago), earned_money=coins
        )
        with patch("authentication.tasks.send_streak_broken_email"):
            reset_inactive_streaks.apply()

    def _restore(self):
        self.user.refresh_from_db()  # force_authenticate keeps one user object across requests
        return self.client.post("/api/streak-items/", {"item_type": "streak_freeze"}, format="json")

    def _profile(self):
        return UserProfile.objects.get(user=self.user)

    def _payload(self):
        self.user.refresh_from_db()
        return self.client.get("/api/userprofile/").json()

    def test_coins_bring_back_yesterdays_break(self):
        self._break_streak(days_ago=2)
        self.assertEqual(self._profile().streak, 0)
        meta = self._payload()["streak_meta"]
        self.assertEqual(meta["restorable_streak"], 6)

        resp = self._restore()

        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertEqual(resp.data["streak"], 6)
        profile = self._profile()
        self.assertEqual(profile.last_completed_date, self.today - timedelta(days=1))
        self.assertEqual(profile.earned_money, 0)
        body = self._payload()
        self.assertEqual(body["streak"], 6)
        self.assertEqual(body["streak_meta"]["restorable_streak"], 0)

    def test_a_lesson_done_first_still_counts(self):
        self._break_streak(days_ago=2)
        self._profile().update_streak()
        self.assertEqual(self._profile().streak, 1)

        self.assertEqual(self._restore().data["streak"], 7)
        self.assertEqual(self._profile().last_completed_date, self.today)

    def test_two_missed_days_are_too_late_and_cost_nothing(self):
        self._break_streak(days_ago=3)

        self.assertEqual(self._restore().status_code, 400)
        profile = self._profile()
        self.assertEqual(profile.streak, 0)
        self.assertEqual(profile.earned_money, 10)

    def test_restores_only_once(self):
        self._break_streak(days_ago=2, coins=20)
        self.assertEqual(self._restore().status_code, 200)
        self.assertEqual(self._restore().status_code, 400)
        self.assertEqual(self._profile().earned_money, 10)
