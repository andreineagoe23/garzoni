"""
Analytics timestamp helpers for UserProfile.

Centralizes one-time writes for onboarding completion and first lesson so admin,
product dashboards, and Customer.io stay aligned.
"""

from __future__ import annotations

import logging
from datetime import timezone as dt_timezone
from typing import TYPE_CHECKING

from django.utils import timezone

from authentication.models import UserProfile

if TYPE_CHECKING:
    from django.contrib.auth.models import User

logger = logging.getLogger(__name__)


def mark_onboarding_completed(user: User, *, when=None) -> bool:
    """Set onboarding_completed_at once when the questionnaire finishes."""
    when = when or timezone.now()
    profile = UserProfile.objects.filter(user=user, onboarding_completed_at__isnull=True).first()
    if not profile:
        return False
    profile.onboarding_completed_at = when
    profile.save(update_fields=["onboarding_completed_at"])
    return True


def mark_first_lesson(user: User, *, when=None) -> bool:
    """Set first_lesson_at once on the user's first lesson completion."""
    when = when or timezone.now()
    profile = UserProfile.objects.filter(user=user, first_lesson_at__isnull=True).first()
    if not profile:
        return False
    profile.first_lesson_at = when
    profile.save(update_fields=["first_lesson_at"])
    return True


def sync_last_login_date(user: User, *, when=None) -> bool:
    """Mirror auth last_login onto profile.last_login_date (calendar day, local TZ)."""
    when = when or getattr(user, "last_login", None) or timezone.now()
    login_date = timezone.localtime(when).date()
    profile = getattr(user, "profile", None)
    if profile is None:
        try:
            profile = UserProfile.objects.get(user=user)
        except UserProfile.DoesNotExist:
            return False
    if profile.last_login_date == login_date:
        return False
    profile.last_login_date = login_date
    profile.save(update_fields=["last_login_date"])
    return True


def update_last_seen_platform(user: User, platform: str) -> bool:
    """Persist last_seen_platform when the client header/UA resolves to a known platform."""
    platform = (platform or "").strip().lower()
    if platform not in {"web", "ios", "android"}:
        return False
    updated = (
        UserProfile.objects.filter(user=user)
        .exclude(last_seen_platform=platform)
        .update(last_seen_platform=platform)
    )
    return bool(updated)


def touch_last_seen(user: User, platform: str = "") -> bool:
    """Stamp profile.last_seen_at (and platform when valid) on authenticated activity.

    Called from LastSeenPlatformMiddleware (throttled to ~once per hour per user)
    so admins can see real app activity — auth.last_login only moves on token
    issuance, not on continued sessions kept alive by refresh rotation.
    """
    platform = (platform or "").strip().lower()
    if platform not in {"web", "ios", "android"}:
        platform = ""
    now = timezone.now()
    profiles = UserProfile.objects.filter(user=user)
    previous = profiles.values_list("last_seen_at", flat=True).first()
    values: dict = {"last_seen_at": now}
    if platform:
        values["last_seen_platform"] = platform
    updated = bool(profiles.update(**values))
    if updated and (previous is None or _utc_day(previous) < _utc_day(now)):
        _record_active_day(user, platform)
    return updated


def _utc_day(ts):
    return ts.astimezone(dt_timezone.utc).date()


def _record_active_day(user: User, platform: str) -> None:
    """One ``active_day`` FunnelEvent per user per UTC day, for return-rate reporting.

    last_seen_at only keeps the latest visit, so without this a day-2 return followed by a
    day-10 one is indistinguishable from a day-10 return (growth_report).
    """
    from finance.models import FunnelEvent

    try:
        FunnelEvent.objects.create(user=user, event_type="active_day", platform=platform)
    except Exception:
        logger.warning("active_day event failed for user %s", user.pk, exc_info=True)


def record_token_login(user: User, request=None) -> None:
    """Mark a successful login for flows that mint JWTs directly.

    Register, Google OAuth, Apple Sign-In and post-password-reset all call
    RefreshToken.for_user(), which — unlike TokenObtainPairView — never updates
    auth.last_login. Without this, those users show "Last login: -" in admin
    forever. Mirrors the user_logged_in signal handler's bookkeeping.
    """
    now = timezone.now()
    user.last_login = now
    user.save(update_fields=["last_login"])
    sync_last_login_date(user, when=now)
    platform = ""
    if request is not None:
        from core.request_platform import resolve_request_platform

        platform = resolve_request_platform(request)
    touch_last_seen(user, platform)
