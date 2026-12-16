"""Device time zone (audit 0.3) and app language (audit 1.5) captured on the profile fetch."""

from unittest import mock

from django.contrib.auth.models import User
from django.urls import reverse
from rest_framework.test import APITestCase

from authentication.models import UserProfile
from authentication.services.client_timezone import normalize_timezone
from notifications.profile_sync import build_identify_traits


class ClientTimezoneTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="tz-user", email="tz@example.com", password="pass12345"
        )
        self.profile, _ = UserProfile.objects.get_or_create(user=self.user)
        self.client.force_authenticate(user=self.user)

    def _fetch(self, tz=None):
        headers = {"HTTP_X_GARZONI_TIMEZONE": tz} if tz is not None else {}
        return self.client.get(reverse("userprofile"), **headers)

    def test_profile_fetch_stores_device_timezone(self):
        resp = self._fetch("America/New_York")

        self.assertEqual(resp.status_code, 200)
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.timezone_name, "America/New_York")

    def test_invalid_or_missing_header_keeps_existing_zone(self):
        self.profile.timezone_name = "Europe/Bucharest"
        self.profile.save(update_fields=["timezone_name"])

        for value in (None, "", "Mars/Olympus", "../../etc/passwd"):
            self.assertEqual(self._fetch(value).status_code, 200)

        self.profile.refresh_from_db()
        self.assertEqual(self.profile.timezone_name, "Europe/Bucharest")

    def test_normalize_timezone(self):
        self.assertEqual(normalize_timezone(" Europe/London "), "Europe/London")
        self.assertEqual(normalize_timezone("Not/AZone"), "")
        self.assertEqual(normalize_timezone(None), "")


@mock.patch("authentication.views_profile.safe_enqueue_sync_user_to_customer_io")
class ClientLanguageTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="lang-user", email="lang@example.com", password="pass12345"
        )
        self.profile, _ = UserProfile.objects.get_or_create(user=self.user)
        self.client.force_authenticate(user=self.user)

    def _fetch(self, lang):
        return self.client.get(reverse("userprofile"), HTTP_X_APP_LANGUAGE=lang)

    def test_language_stored_and_synced_once(self, sync):
        self.assertEqual(self._fetch("ro").status_code, 200)
        self.assertEqual(self._fetch("ro").status_code, 200)

        self.profile.refresh_from_db()
        self.assertEqual(self.profile.language, "ro")
        sync.assert_called_once_with(self.user.id)
        self.assertEqual(build_identify_traits(self.user)["language"], "ro")

    def test_unsupported_language_ignored(self, sync):
        self.profile.language = "en"
        self.profile.save(update_fields=["language"])

        for value in ("fr", "", "xx-YY"):
            self.assertEqual(self._fetch(value).status_code, 200)

        self.profile.refresh_from_db()
        self.assertEqual(self.profile.language, "en")
        sync.assert_not_called()
