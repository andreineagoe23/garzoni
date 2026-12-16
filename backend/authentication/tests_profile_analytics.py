from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from authentication.models import UserProfile
from authentication.services.profile_analytics import (
    mark_first_lesson,
    mark_onboarding_completed,
    touch_last_seen,
    update_last_seen_platform,
)
from finance.models import FunnelEvent


class ProfileAnalyticsTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.user = User.objects.create_user(username="analytics_user", password="pass")

    def test_mark_onboarding_completed_once(self):
        self.assertTrue(mark_onboarding_completed(self.user))
        self.user.profile.refresh_from_db()
        self.assertIsNotNone(self.user.profile.onboarding_completed_at)
        self.assertFalse(mark_onboarding_completed(self.user))

    def test_mark_first_lesson_once(self):
        self.assertTrue(mark_first_lesson(self.user))
        self.user.profile.refresh_from_db()
        self.assertIsNotNone(self.user.profile.first_lesson_at)
        self.assertFalse(mark_first_lesson(self.user))

    def test_sync_last_login_date(self):
        self.user.last_login = timezone.now()
        self.user.save(update_fields=["last_login"])
        self.user.profile.refresh_from_db()
        self.assertIsNotNone(self.user.profile.last_login_date)

    def test_update_last_seen_platform(self):
        self.assertTrue(update_last_seen_platform(self.user, "ios"))
        self.user.profile.refresh_from_db()
        self.assertEqual(self.user.profile.last_seen_platform, "ios")
        self.assertFalse(update_last_seen_platform(self.user, "ios"))

    def test_touch_last_seen_records_one_active_day_per_day(self):
        active_days = FunnelEvent.objects.filter(user=self.user, event_type="active_day")
        self.assertTrue(touch_last_seen(self.user, "ios"))
        self.assertTrue(touch_last_seen(self.user, "ios"))
        self.assertEqual(active_days.count(), 1)
        self.assertEqual(active_days.get().platform, "ios")

        UserProfile.objects.filter(user=self.user).update(
            last_seen_at=timezone.now() - timedelta(days=1)
        )
        touch_last_seen(self.user, "bogus")
        self.assertEqual(active_days.count(), 2)
        self.assertEqual(active_days.latest("created_at").platform, "")
