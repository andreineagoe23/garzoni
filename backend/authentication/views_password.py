import logging
import threading

from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.decorators import api_view, permission_classes
from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.utils.http import urlsafe_base64_encode, urlsafe_base64_decode
from django.utils.encoding import force_bytes, force_str
from django.contrib.auth.tokens import PasswordResetTokenGenerator
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.core import signing
from django.http import HttpResponse

from authentication.models import UserEmailPreference, UserProfile
from authentication.throttles import PasswordResetRateThrottle
from notifications.tasks import (
    send_password_changed_email_task,
    send_password_reset_email_task,
)

logger = logging.getLogger(__name__)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def change_password(request):
    """Allow logged-in users to change their password."""
    user = request.user
    current_password = request.data.get("current_password")
    new_password = request.data.get("new_password")
    confirm_password = request.data.get("confirm_password")

    if not user.has_usable_password():
        # Google/Apple account. A session alone must not be enough to add a
        # password, so the first one goes through the emailed reset link.
        return Response(
            {
                "error": (
                    "This account has no password yet. Use Forgot password on the "
                    "sign-in screen to add one."
                ),
                "code": "no_password",
            },
            status=400,
        )

    if not user.check_password(current_password):
        return Response({"error": "Current password is incorrect."}, status=400)

    if new_password != confirm_password:
        return Response({"error": "New passwords do not match."}, status=400)

    try:
        validate_password(new_password, user=user)
    except DjangoValidationError as exc:
        return Response({"error": " ".join(exc.messages)}, status=400)

    user.set_password(new_password)
    user.save()
    update_session_auth_hash(request, user)

    # Revoke every existing refresh token (kills sessions on other devices and
    # any session an attacker may hold), then issue a fresh session for the
    # device that made this change so it stays logged in. Web reads the new
    # refresh cookie; native clients read the tokens from the response body.
    from rest_framework_simplejwt.tokens import RefreshToken

    from authentication.tokens import revoke_all_user_tokens
    from authentication.views_auth import set_refresh_cookie

    revoke_all_user_tokens(user)
    refresh = RefreshToken.for_user(user)
    new_access = str(refresh.access_token)
    new_refresh = str(refresh)

    from authentication.services.profile_analytics import record_token_login

    record_token_login(user, request)

    def _enqueue_changed_notice():
        uid = user.pk
        idem = f"pwd_changed:{uid}:{timezone.now().date().isoformat()}"

        def _dispatch():
            try:
                send_password_changed_email_task.delay(uid, idempotency_key=idem)
            except Exception:
                logger.warning(
                    "send_password_changed_email_task dispatch failed for user_id=%s",
                    uid,
                    exc_info=True,
                )

        threading.Thread(target=_dispatch, daemon=True).start()

    transaction.on_commit(_enqueue_changed_notice)

    response = Response(
        {
            "message": "Password changed successfully.",
            "access": new_access,
            "refresh": new_refresh,
        },
        status=200,
    )
    set_refresh_cookie(response, new_refresh)
    return response


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def delete_account(request):
    """Delete the currently authenticated user's account."""
    user = request.user
    # Web asks for the password; the app confirms with a typed phrase and sends none.
    password = request.data.get("password")
    if password and user.has_usable_password() and not user.check_password(password):
        return Response(
            {"error": "Current password is incorrect.", "code": "wrong_password"}, status=400
        )
    try:
        from notifications.profile_sync import NotificationProfileSync

        NotificationProfileSync().delete_user(user)
        user.delete()
        return Response({"message": "Account deleted successfully."}, status=200)
    except Exception:
        logger.exception("delete_account failed for user_id=%s", getattr(user, "id", None))
        return Response({"error": "Account could not be deleted. Please try again."}, status=500)


class PasswordResetRequestView(APIView):
    """Handle password reset requests by generating a reset token and sending an email with the reset link."""

    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetRateThrottle]

    def post(self, request):
        """Process password reset requests by validating the email and sending a reset link."""
        email = str(request.data.get("email") or "").strip()
        if not email:
            return Response({"error": "Email is required."}, status=status.HTTP_400_BAD_REQUEST)

        generic_response = Response(
            {"message": "Password reset link sent."}, status=status.HTTP_200_OK
        )

        try:
            user = User.objects.get(email__iexact=email)
        except User.DoesNotExist:
            # Run dummy token generation to equalise timing with the found-user path
            # and prevent user-enumeration via response latency.
            _dummy = User()
            _dummy.password = "!"
            PasswordResetTokenGenerator().make_token(_dummy)
            return generic_response
        except User.MultipleObjectsReturned:
            user = (
                User.objects.filter(email__iexact=email, is_active=True)
                .order_by("-last_login", "-date_joined")
                .first()
            )
            if user is None:
                logger.warning(
                    "password_reset.multiple_users_no_active email_hash=%s",
                    hash(email),
                )
                return generic_response

        try:
            token = PasswordResetTokenGenerator().make_token(user)
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            reset_link = f"{settings.FRONTEND_URL}/password-reset/{uid}/{token}"
        except Exception:
            logger.exception("password_reset.token_generation_failed user_id=%s", user.pk)
            return generic_response

        uid = user.pk

        def _enqueue():
            def _dispatch():
                try:
                    send_password_reset_email_task.delay(uid, reset_link, idempotency_key=None)
                except Exception:
                    logger.warning(
                        "send_password_reset_email_task dispatch failed for user_id=%s — "
                        "broker may be unavailable (Redis, Celery).",
                        uid,
                        exc_info=True,
                    )

            threading.Thread(target=_dispatch, daemon=True).start()

        transaction.on_commit(_enqueue)

        return generic_response


class PasswordResetConfirmView(APIView):
    """Handle password reset confirmation by validating the token and updating the user's password."""

    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetRateThrottle]

    def get(self, request, uidb64, token):
        """Validate the reset token and user ID to ensure the reset process can proceed."""
        try:
            uid = force_str(urlsafe_base64_decode(uidb64))
            user = User.objects.get(pk=uid)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist):
            return Response(
                {"error": "Invalid user ID or token."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if PasswordResetTokenGenerator().check_token(user, token):
            return Response(
                {"message": "Token is valid, proceed with password reset."},
                status=status.HTTP_200_OK,
            )
        return Response({"error": "Invalid token."}, status=status.HTTP_400_BAD_REQUEST)

    def post(self, request, uidb64, token):
        """Reset the user's password after validating the token and ensuring the passwords match."""
        try:
            uid = force_str(urlsafe_base64_decode(uidb64))
            user = User.objects.get(pk=uid)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist):
            return Response(
                {"error": "Invalid user ID or token."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not PasswordResetTokenGenerator().check_token(user, token):
            return Response(
                {"error": "Invalid or expired token."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        new_password = request.data.get("new_password")
        confirm_password = request.data.get("confirm_password")

        if not new_password or not confirm_password or new_password != confirm_password:
            return Response(
                {"error": "Passwords do not match."}, status=status.HTTP_400_BAD_REQUEST
            )

        # Enforce the configured password policy on reset (previously unvalidated,
        # so a reset could set a 1-character password).
        try:
            validate_password(new_password, user=user)
        except DjangoValidationError as exc:
            return Response({"error": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

        user.set_password(new_password)
        user.save()

        # A reset is account-recovery: kill every existing session so a prior
        # holder of the credentials (or a stale token) can't keep access. The
        # user re-authenticates with the new password.
        from authentication.tokens import revoke_all_user_tokens

        revoke_all_user_tokens(user)

        return Response({"message": "Password reset successful."}, status=status.HTTP_200_OK)


class EmailUnsubscribeView(APIView):
    """
    One-click unsubscribe endpoint used by reminder emails.
    This disables reminder emails for the user profile tied to the signed token.
    """

    permission_classes = [AllowAny]

    def get(self, request):
        token = request.query_params.get("token", "").strip()
        if not token:
            return HttpResponse(
                "<h2>Missing token</h2><p>The unsubscribe link is invalid.</p>",
                status=400,
                content_type="text/html",
            )
        try:
            payload = signing.loads(
                token, salt="garzoni.email.unsubscribe", max_age=60 * 60 * 24 * 365
            )
            profile_id = payload.get("profile_id")
            profile = UserProfile.objects.select_related("user").get(id=profile_id)
        except Exception:
            return HttpResponse(
                "<h2>Invalid link</h2><p>This unsubscribe link is invalid or has expired.</p>",
                status=400,
                content_type="text/html",
            )

        profile.email_reminder_preference = "none"
        profile.save(update_fields=["email_reminder_preference"])

        prefs, _ = UserEmailPreference.objects.get_or_create(
            user=profile.user,
            defaults={
                "reminder_frequency": "none",
                "reminders": False,
                "weekly_digest": False,
            },
        )
        prefs.reminders = False
        prefs.reminder_frequency = "none"
        prefs.weekly_digest = False
        prefs.save(
            update_fields=[
                "reminders",
                "reminder_frequency",
                "weekly_digest",
                "updated_at",
            ]
        )

        frontend = getattr(settings, "FRONTEND_URL", "https://garzoni.app").rstrip("/")
        html = f"""
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Unsubscribed</title>
  </head>
  <body style="margin:0;padding:0;background:#0B0F14;color:#E5E7EB;font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial;">
    <div style="max-width:640px;margin:40px auto;padding:0 16px;">
      <div style="border:1px solid rgba(255,255,255,0.10);border-radius:16px;overflow:hidden;background:#111827;">
        <div style="padding:18px 20px;background:linear-gradient(135deg, rgba(29,83,48,0.60), rgba(11,15,20,0.20));border-bottom:1px solid rgba(255,255,255,0.10);">
          <div style="font-size:14px;font-weight:800;color:#E6C87A;text-transform:uppercase;">Garzoni</div>
          <div style="margin-top:4px;font-size:20px;font-weight:900;color:#FFFFFF;">You’re unsubscribed</div>
        </div>
        <div style="padding:18px 20px;font-size:15px;line-height:1.6;">
          <p style="margin:0 0 12px 0;">We won’t send you reminder emails anymore.</p>
          <p style="margin:0 0 18px 0;color:rgba(229,231,235,0.78);font-size:13px;">
            You can re-enable reminders anytime in Settings.
          </p>
          <a href="{frontend}/settings"
             style="display:inline-block;background:#1D5330;color:#FFFFFF;text-decoration:none;font-weight:800;padding:12px 16px;border-radius:12px;">
            Open Settings
          </a>
        </div>
      </div>
    </div>
  </body>
</html>
"""
        return HttpResponse(html, status=200, content_type="text/html")


_PREF_FIELDS = (
    ("reminders", "Reminder emails"),
    ("weekly_digest", "Weekly progress digest"),
    ("streak_alerts", "Streak alerts"),
    ("marketing", "Tips and announcements"),
    ("billing_alerts", "Billing and subscription"),
    ("push_notifications", "Mobile push notifications"),
)


class EmailPreferencesView(APIView):
    """
    GET  /api/auth/email/preferences/?token=<signed>
        Render a self-contained HTML page with checkboxes for every email
        preference. No login required — the signed token identifies the profile.

    POST /api/auth/email/preferences/
        Body must include `token` and any subset of the boolean fields. Saves
        the new values and re-renders the page with a confirmation.

    Designed for the "Manage preferences" link in transactional + marketing
    emails so users land on a page that actually edits their preferences
    instead of bouncing off /settings into the auth wall.
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    @staticmethod
    def _load_profile(token: str) -> UserProfile | None:
        if not token:
            return None
        try:
            payload = signing.loads(
                token, salt="garzoni.email.unsubscribe", max_age=60 * 60 * 24 * 365
            )
            return UserProfile.objects.select_related("user").get(id=payload.get("profile_id"))
        except Exception:
            return None

    def get(self, request):
        token = request.query_params.get("token", "").strip()
        profile = self._load_profile(token)
        if profile is None:
            return HttpResponse(
                "<h2>Invalid link</h2><p>This preferences link is invalid or has expired.</p>",
                status=400,
                content_type="text/html",
            )
        prefs, _ = UserEmailPreference.objects.get_or_create(user=profile.user)
        return HttpResponse(
            self._render(token, prefs, saved=False), status=200, content_type="text/html"
        )

    def post(self, request):
        token = (request.data.get("token") or request.POST.get("token") or "").strip()
        profile = self._load_profile(token)
        if profile is None:
            return HttpResponse(
                "<h2>Invalid link</h2><p>This preferences link is invalid or has expired.</p>",
                status=400,
                content_type="text/html",
            )
        prefs, _ = UserEmailPreference.objects.get_or_create(user=profile.user)
        # Browser form posts checkboxes only when checked; treat absence as "off".
        # Falls back to request.POST when DRF parsed the body as form-urlencoded.
        source = request.data if hasattr(request, "data") else request.POST
        changed = []
        for field, _label in _PREF_FIELDS:
            new_val = bool(source.get(field))
            if getattr(prefs, field, None) != new_val:
                setattr(prefs, field, new_val)
                changed.append(field)
        if changed:
            prefs.save(update_fields=changed + ["updated_at"])
        return HttpResponse(
            self._render(token, prefs, saved=True), status=200, content_type="text/html"
        )

    @staticmethod
    def _render(token: str, prefs: UserEmailPreference, *, saved: bool) -> str:
        rows = []
        for field, label in _PREF_FIELDS:
            checked = "checked" if getattr(prefs, field, False) else ""
            rows.append(
                f"""
        <label style="display:flex;align-items:center;gap:12px;padding:12px 14px;border:1px solid rgba(255,255,255,0.10);border-radius:12px;margin-bottom:10px;cursor:pointer;background:rgba(255,255,255,0.02);">
          <input type="checkbox" name="{field}" value="1" {checked} style="width:18px;height:18px;accent-color:#1D5330;" />
          <span style="font-weight:600;">{label}</span>
        </label>"""
            )
        rows_html = "".join(rows)
        banner = (
            '<div style="margin:0 0 14px 0;padding:10px 12px;background:rgba(29,83,48,0.30);border:1px solid rgba(29,83,48,0.6);border-radius:10px;color:#A7F3D0;font-size:13px;">Preferences saved.</div>'
            if saved
            else ""
        )
        return f"""
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Email preferences</title>
  </head>
  <body style="margin:0;padding:0;background:#0B0F14;color:#E5E7EB;font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial;">
    <div style="max-width:640px;margin:40px auto;padding:0 16px;">
      <div style="border:1px solid rgba(255,255,255,0.10);border-radius:16px;overflow:hidden;background:#111827;">
        <div style="padding:18px 20px;background:linear-gradient(135deg, rgba(29,83,48,0.60), rgba(11,15,20,0.20));border-bottom:1px solid rgba(255,255,255,0.10);">
          <div style="font-size:14px;font-weight:800;color:#E6C87A;text-transform:uppercase;">Garzoni</div>
          <div style="margin-top:4px;font-size:20px;font-weight:900;color:#FFFFFF;">Email preferences</div>
        </div>
        <div style="padding:18px 20px;font-size:15px;line-height:1.6;">
          {banner}
          <p style="margin:0 0 14px 0;color:rgba(229,231,235,0.78);font-size:13px;">Pick what you want to hear about. Untick anything to stop receiving it.</p>
          <form method="post" action="">
            <input type="hidden" name="token" value="{token}" />
            {rows_html}
            <button type="submit" style="margin-top:6px;display:inline-block;background:#1D5330;color:#FFFFFF;border:0;text-decoration:none;font-weight:800;padding:12px 18px;border-radius:12px;cursor:pointer;">Save preferences</button>
          </form>
        </div>
      </div>
    </div>
  </body>
</html>
"""
