from unittest.mock import Mock, patch

from django.contrib.auth.models import User
from django.urls import reverse
from django.contrib.auth.tokens import PasswordResetTokenGenerator
from django.test import override_settings
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

from authentication.models import UserProfile

# Throttles and rate limits read the cache; pin it to local memory so these
# tests don't depend on a running Redis (the default backend in this project).
_LOCMEM_CACHE = override_settings(
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
)


@_LOCMEM_CACHE
class PasswordChangeRevokesSessionsTest(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="pw-user", email="pw@example.com", password="Old-pass-123!"
        )
        UserProfile.objects.get_or_create(user=self.user)

    def test_change_password_revokes_old_sessions_and_keeps_current(self):
        old_refresh = RefreshToken.for_user(self.user)
        self.client.force_authenticate(user=self.user)

        response = self.client.post(
            "/api/change-password/",
            {
                "current_password": "Old-pass-123!",
                "new_password": "New-pass-456!",
                "confirm_password": "New-pass-456!",
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("access", response.data)
        self.assertIn("refresh", response.data)

        # The current device's fresh refresh token still works.
        self.client.force_authenticate(user=None)
        new_ok = self.client.post(
            "/api/token/refresh/",
            {"refresh": response.data["refresh"]},
            format="json",
        )
        self.assertEqual(new_ok.status_code, status.HTTP_200_OK)

        # The pre-existing refresh token is now revoked.
        old_rejected = self.client.post(
            "/api/token/refresh/",
            {"refresh": str(old_refresh)},
            format="json",
        )
        self.assertEqual(old_rejected.status_code, status.HTTP_401_UNAUTHORIZED)


@_LOCMEM_CACHE
class AccountWithoutPasswordTest(APITestCase):
    """Google/Apple accounts have no password: they add one by email, not in-session."""

    def setUp(self):
        self.user = User.objects.create_user(username="social", email="social@example.com")
        self.assertFalse(self.user.has_usable_password())
        UserProfile.objects.get_or_create(user=self.user)
        self.client.force_authenticate(user=self.user)

    def test_settings_say_whether_the_account_has_a_password(self):
        self.assertIs(self.client.get("/api/user/settings/").data["has_password"], False)
        self.user.set_password("Some-pass-123!")
        self.user.save()
        self.assertIs(self.client.get("/api/user/settings/").data["has_password"], True)

    def test_change_password_cannot_set_the_first_password(self):
        response = self.client.post(
            "/api/change-password/",
            {
                "current_password": "",
                "new_password": "New-pass-456!",
                "confirm_password": "New-pass-456!",
            },
            format="json",
            HTTP_ACCEPT_LANGUAGE="ro",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["code"], "no_password")
        self.assertIn("nu are încă parolă", response.json()["error"])
        self.user.refresh_from_db()
        self.assertFalse(self.user.has_usable_password())

    def test_the_emailed_link_sets_the_first_password(self):
        with (
            patch("authentication.views_password.send_password_reset_email_task") as task,
            patch("authentication.views_password.threading.Thread") as thread,
            self.captureOnCommitCallbacks(execute=True),
        ):
            thread.side_effect = lambda target, daemon: Mock(start=target)
            response = self.client.post(
                "/api/password-reset/", {"email": self.user.email}, format="json"
            )
        self.assertEqual(response.status_code, 200)
        uid, token = task.delay.call_args.args[1].rstrip("/").split("/")[-2:]

        response = self.client.post(
            f"/api/password-reset-confirm/{uid}/{token}/",
            {"new_password": "New-pass-456!", "confirm_password": "New-pass-456!"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("New-pass-456!"))


@_LOCMEM_CACHE
@patch("notifications.profile_sync.NotificationProfileSync.delete_user")
class DeleteAccountPasswordTest(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="bye", email="bye@example.com", password="Right-pass-123!"
        )
        UserProfile.objects.get_or_create(user=self.user)
        # A real token: middleware then sees the same user object the view deletes.
        access = RefreshToken.for_user(self.user).access_token
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")

    def _delete(self, body):
        return self.client.delete("/api/delete-account/", body, format="json").status_code

    def test_wrong_password_keeps_the_account(self, _sync):
        self.assertEqual(self._delete({"password": "nope"}), 400)
        self.assertTrue(User.objects.filter(pk=self.user.pk).exists())

    def test_right_password_deletes(self, _sync):
        self.assertEqual(self._delete({"password": "Right-pass-123!"}), 200)
        self.assertFalse(User.objects.filter(pk=self.user.pk).exists())

    def test_app_deletes_without_sending_a_password(self, _sync):
        self.assertEqual(self._delete({}), 200)
        self.assertFalse(User.objects.filter(pk=self.user.pk).exists())


@_LOCMEM_CACHE
class RecaptchaMobileBypassTest(APITestCase):
    """A spoofable client_type=mobile flag must not let a *present* token skip verification."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="rc-login", email="rc@example.com", password="Right-pass-123!"
        )
        UserProfile.objects.get_or_create(user=self.user)

    @patch("authentication.views_auth.verify_recaptcha", return_value=False)
    @patch("authentication.views_auth._recaptcha_required", return_value=True)
    def test_mobile_client_with_token_is_still_verified(self, _req, _verify):
        response = self.client.post(
            "/api/login-secure/",
            {
                "username": "rc-login",
                "password": "Right-pass-123!",
                "client_type": "mobile",
                "recaptcha_token": "spoofed-or-stale",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["code"], "recaptcha_failed")

    @patch("authentication.views_auth.verify_recaptcha", return_value=False)
    @patch("authentication.views_auth._recaptcha_required", return_value=True)
    def test_mobile_client_without_token_may_skip(self, _req, _verify):
        # Native apps can't run reCAPTCHA; with no token they pass the gate and
        # fail only on credentials — never with a reCAPTCHA code.
        response = self.client.post(
            "/api/login-secure/",
            {"username": "rc-login", "password": "Right-pass-123!", "client_type": "mobile"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)


@_LOCMEM_CACHE
class RefreshRejectsDeletedOrInactiveUserTest(APITestCase):
    """A still-valid refresh token must stop working once the account is gone.

    Regression: deleting/deactivating an account server-side used to leave the
    mobile app stuck — every request 401s but the silent refresh kept issuing
    fresh access tokens, so the client never logged out.
    """

    def test_refresh_rejected_after_account_deleted(self):
        user = User.objects.create_user(
            username="gone-user", email="gone@example.com", password="Old-pass-123!"
        )
        UserProfile.objects.get_or_create(user=user)
        refresh = RefreshToken.for_user(user)

        user.delete()

        rejected = self.client.post(
            "/api/token/refresh/",
            {"refresh": str(refresh)},
            format="json",
        )
        self.assertEqual(rejected.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_refresh_rejected_when_account_deactivated(self):
        user = User.objects.create_user(
            username="banned-user", email="banned@example.com", password="Old-pass-123!"
        )
        UserProfile.objects.get_or_create(user=user)
        refresh = RefreshToken.for_user(user)

        user.is_active = False
        user.save(update_fields=["is_active"])

        rejected = self.client.post(
            "/api/token/refresh/",
            {"refresh": str(refresh)},
            format="json",
        )
        self.assertEqual(rejected.status_code, status.HTTP_401_UNAUTHORIZED)


@_LOCMEM_CACHE
class PasswordResetRevokesSessionsTest(APITestCase):
    def test_reset_confirm_revokes_existing_sessions(self):
        user = User.objects.create_user(
            username="reset-user", email="reset@example.com", password="Old-pass-123!"
        )
        UserProfile.objects.get_or_create(user=user)
        old_refresh = RefreshToken.for_user(user)

        uidb64 = urlsafe_base64_encode(force_bytes(user.pk))
        token = PasswordResetTokenGenerator().make_token(user)
        response = self.client.post(
            f"/api/password-reset-confirm/{uidb64}/{token}/",
            {"new_password": "New-pass-456!", "confirm_password": "New-pass-456!"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        rejected = self.client.post(
            "/api/token/refresh/",
            {"refresh": str(old_refresh)},
            format="json",
        )
        self.assertEqual(rejected.status_code, status.HTTP_401_UNAUTHORIZED)


class VerifySessionSecurityTest(APITestCase):
    def test_verify_session_requires_authentication(self):
        response = self.client.post(
            "/api/verify-session/",
            {"session_id": "cs_test_unauth"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def setUp(self):
        self.payer = User.objects.create_user(username="payer", password="unit-test-password!")
        self.attacker = User.objects.create_user(
            username="attacker", password="unit-test-password!"
        )
        UserProfile.objects.get_or_create(user=self.payer)
        UserProfile.objects.get_or_create(user=self.attacker)

    @patch("finance.views.stripe.checkout.Session.retrieve")
    def test_verify_session_rejects_cross_user_session(self, mock_retrieve):
        mock_retrieve.return_value = Mock(
            payment_status="paid",
            payment_intent=Mock(id="pi_test_123"),
            client_reference_id=str(self.payer.id),
            metadata={"user_id": str(self.payer.id)},
            mode="payment",
            subscription=None,
            status="complete",
        )
        self.client.force_authenticate(user=self.attacker)
        response = self.client.post(
            "/api/verify-session/",
            {"session_id": "cs_test_cross_user"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


class RevenueCatSyncSecurityTest(APITestCase):
    @patch("authentication.views_revenuecat_sync.reconcile_profile_subscription_state")
    def test_revenuecat_sync_ignores_client_rc_user_id(self, mock_reconcile):
        user = User.objects.create_user(username="rc-user", password="unit-test-password!")
        UserProfile.objects.get_or_create(user=user)
        mock_reconcile.return_value = {"provider": "revenuecat"}
        self.client.force_authenticate(user=user)
        self.client.post(
            reverse("revenuecat-sync"),
            {"rc_app_user_id": "999999"},
            format="json",
        )
        mock_reconcile.assert_called_once()
        self.assertEqual(mock_reconcile.call_args.kwargs["rc_app_user_id"], str(user.pk))


class HeartsEndpointSecurityTest(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(username="hearts-user", password="unit-test-password!")
        self.profile = UserProfile.objects.get_or_create(user=self.user)[0]
        self.profile.hearts = 3
        self.profile.save(update_fields=["hearts"])
        self.client.force_authenticate(user=self.user)

    def test_hearts_grant_requires_zero_hearts(self):
        response = self.client.post("/api/user/hearts/grant/", {"amount": 1}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_hearts_grant_allowed_when_out_of_hearts(self):
        self.profile.hearts = 0
        self.profile.save(update_fields=["hearts"])
        response = self.client.post("/api/user/hearts/grant/", {"amount": 1}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["hearts"], 1)

    def test_hearts_refill_noop_when_already_full(self):
        hearts_response = self.client.get("/api/user/hearts/")
        max_hearts = hearts_response.data["max_hearts"]
        self.profile.hearts = max_hearts
        self.profile.save(update_fields=["hearts"])
        response = self.client.post("/api/user/hearts/refill/", {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["hearts"], max_hearts)


@_LOCMEM_CACHE
class HeartsRefillDailyCapTest(APITestCase):
    """Free users get a small daily cap on instant refills; Plus/Pro do not."""

    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.user = User.objects.create_user(
            username="refill-cap-user", password="unit-test-password!"
        )
        self.profile = UserProfile.objects.get_or_create(user=self.user)[0]
        self.client.force_authenticate(user=self.user)

    def _drain_and_refill(self):
        """Set hearts to 0 then hit the refill endpoint once."""
        self.profile.refresh_from_db()
        self.profile.hearts = 0
        self.profile.save(update_fields=["hearts"])
        return self.client.post("/api/user/hearts/refill/", {}, format="json")

    def test_free_user_capped_after_three_refills(self):
        for _ in range(3):
            response = self._drain_and_refill()
            self.assertEqual(response.status_code, status.HTTP_200_OK)

        # 4th instant refill of the day is blocked. Reported as 200 + a flag, not
        # 4xx: clients shipped before the cap call this without a `.catch()`, and
        # a rejected promise leaves their refill button dead with no message.
        response = self._drain_and_refill()
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.data.get("refill_capped"))
        self.assertTrue(response.data.get("upgrade_hint"))
        self.assertIn("detail", response.data)
        # And the cap really held — no hearts were granted.
        self.profile.refresh_from_db()
        self.assertEqual(self.profile.hearts, 0)

    def test_full_refill_is_noop_and_does_not_consume_cap(self):
        # Already full -> no-op, no cap consumed
        hearts_response = self.client.get("/api/user/hearts/")
        max_hearts = hearts_response.data["max_hearts"]
        self.profile.hearts = max_hearts
        self.profile.save(update_fields=["hearts"])
        for _ in range(5):
            response = self.client.post("/api/user/hearts/refill/", {}, format="json")
            self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_premium_user_not_capped(self):
        self.profile.has_paid = True
        self.profile.is_premium = True
        self.profile.subscription_plan_id = "plus"
        self.profile.save(update_fields=["has_paid", "is_premium", "subscription_plan_id"])

        for _ in range(5):
            response = self._drain_and_refill()
            self.assertEqual(response.status_code, status.HTTP_200_OK)
