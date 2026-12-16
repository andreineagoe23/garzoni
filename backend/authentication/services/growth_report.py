"""Weekly growth numbers behind ``manage.py growth_report`` (growth audit 2026-11, item 1.1).

Days and weeks are UTC; weeks run Monday to Sunday. "Activity" is any user-attributed
FunnelEvent, section completion or lesson completion, plus ``profile.last_seen_at`` (the
throttled last authenticated request), so a user who only opened the app still counts.
Staff, superusers and Play pre-launch robots are left out everywhere. Since 2026-12-16
``touch_last_seen`` also writes one ``active_day`` FunnelEvent per user per UTC day, so
return rates from then on no longer depend on ``last_seen_at`` alone.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta
from datetime import timezone as dt_timezone
from statistics import median, quantiles

from django.contrib.auth import get_user_model

from authentication.models import UserProfile
from education.models import LessonCompletion, SectionCompletion
from finance.models import FunnelEvent

TEST_EMAIL_DOMAINS = ("cloudtestlabaccounts.com",)
SESSION_GAP = timedelta(minutes=30)
# Rows written closer together than this by one user came from a bulk write
# (complete_course before 44fa3bfd), not from someone reading a lesson.
BULK_GAP = timedelta(milliseconds=500)
PAYING_STATUSES = ("active", "trialing")
PUSH_EVENTS = ("push_prompt_shown", "push_prompt_accepted", "push_prompt_declined")

# A lesson counts as read when the median gap between its section completions is at least
# this long: the shortest quarter of text sections is ~70 words, about 15 s at a fast 280 wpm.
READ_SECONDS_PER_SECTION = 15

GATE_MIN_NEW_USERS = 40
GATE_RETURN_D3 = 25.0
GATE_PUSH_OPT_IN = 40.0
GATE_LESSON_1_READ = 50.0


def real_users():
    qs = get_user_model().objects.filter(is_staff=False, is_superuser=False)
    for domain in TEST_EMAIL_DOMAINS:
        qs = qs.exclude(email__iendswith="@" + domain)
    return qs


def _utc_day(ts: datetime) -> date:
    return ts.astimezone(dt_timezone.utc).date()


def _day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=dt_timezone.utc)


def _pct(part: int, whole: int) -> float | None:
    return round(100 * part / whole, 1) if whole else None


def _activity_by_user(user_ids, since: datetime) -> dict[int, list[datetime]]:
    sources = [
        FunnelEvent.objects.filter(user_id__in=user_ids, created_at__gte=since).values_list(
            "user_id", "created_at"
        ),
        SectionCompletion.objects.filter(
            user_progress__user_id__in=user_ids, completed_at__gte=since
        ).values_list("user_progress__user_id", "completed_at"),
        LessonCompletion.objects.filter(
            user_progress__user_id__in=user_ids, completed_at__gte=since
        ).values_list("user_progress__user_id", "completed_at"),
        UserProfile.objects.filter(user_id__in=user_ids, last_seen_at__gte=since).values_list(
            "user_id", "last_seen_at"
        ),
    ]
    out: dict[int, list[datetime]] = defaultdict(list)
    for rows in sources:
        for user_id, ts in rows:
            out[user_id].append(ts)
    for stamps in out.values():
        stamps.sort()
    return out


def _first_session_minutes(stamps: list[datetime]) -> float:
    start = last = stamps[0]
    for ts in stamps[1:]:
        if ts - last > SESSION_GAP:
            break
        last = ts
    return (last - start).total_seconds() / 60


def _lesson_completions(user_ids, since: datetime) -> list[tuple[datetime, bool]]:
    """(completed_at, is_bulk) for every lesson completion since ``since``."""
    rows = (
        LessonCompletion.objects.filter(
            user_progress__user_id__in=user_ids, completed_at__gte=since
        )
        .order_by("user_progress__user_id", "completed_at")
        .values_list("user_progress__user_id", "completed_at")
    )
    out = []
    prev_user, prev_ts = None, None
    for user_id, ts in rows:
        bulk = user_id == prev_user and ts - prev_ts < BULK_GAP
        out.append((ts, bulk))
        prev_user, prev_ts = user_id, ts
    return out


def _first_lesson_section_gaps(user_ids) -> dict[int, float]:
    """Median seconds between section completions in each user's first completed lesson.

    Only users with at least three section completions in that lesson (two gaps) appear.
    """
    first_lesson: dict[int, int] = {}
    for user_id, lesson_id in (
        LessonCompletion.objects.filter(user_progress__user_id__in=user_ids)
        .order_by("completed_at")
        .values_list("user_progress__user_id", "lesson_id")
    ):
        first_lesson.setdefault(user_id, lesson_id)

    stamps: dict[int, list[datetime]] = defaultdict(list)
    for user_id, lesson_id, ts in SectionCompletion.objects.filter(
        user_progress__user_id__in=first_lesson.keys(),
        section__lesson_id__in=set(first_lesson.values()),
    ).values_list("user_progress__user_id", "section__lesson_id", "completed_at"):
        if first_lesson[user_id] == lesson_id:
            stamps[user_id].append(ts)

    out = {}
    for user_id, times in stamps.items():
        if len(times) < 3:
            continue
        times.sort()
        out[user_id] = median((b - a).total_seconds() for a, b in zip(times, times[1:]))
    return out


def build_growth_report(*, weeks: int = 6, as_of: date | None = None) -> dict:
    as_of = as_of or datetime.now(dt_timezone.utc).date()
    current_week = as_of - timedelta(days=as_of.weekday())
    week_starts = [current_week - timedelta(weeks=n) for n in range(weeks - 1, -1, -1)]
    window_start = _day_start(week_starts[0])
    window_end = _day_start(as_of + timedelta(days=1))

    users = real_users()
    joined = dict(users.values_list("id", "date_joined"))
    user_ids = list(joined)
    cohort = users.filter(date_joined__gte=window_start, date_joined__lt=window_end)
    cohort_ids = set(cohort.values_list("id", flat=True))

    activity = _activity_by_user(user_ids, window_start)
    completions = _lesson_completions(user_ids, window_start)
    push_events = list(
        FunnelEvent.objects.filter(
            user_id__in=user_ids, event_type__in=PUSH_EVENTS, created_at__gte=window_start
        ).values_list("event_type", "created_at", "metadata")
    )

    # Weekly table
    rows = []
    for start in week_starts:
        end = start + timedelta(days=7)
        in_week = lambda ts: start <= _utc_day(ts) < end  # noqa: E731
        signups = Counter(
            UserProfile.objects.filter(
                user_id__in=cohort_ids,
                user__date_joined__gte=_day_start(start),
                user__date_joined__lt=_day_start(end),
            ).values_list("signup_platform", flat=True)
        )
        active = {uid for uid, stamps in activity.items() if any(in_week(ts) for ts in stamps)}
        week_completions = [bulk for ts, bulk in completions if in_week(ts)]
        week_push = Counter(kind for kind, ts, _ in push_events if in_week(ts))
        rows.append(
            {
                "week_start": start.isoformat(),
                "partial": end > as_of + timedelta(days=1),
                "signups": sum(signups.values()),
                "signups_ios": signups.get("ios", 0),
                "signups_android": signups.get("android", 0),
                "signups_web": signups.get("web", 0),
                "signups_unknown": sum(
                    n for p, n in signups.items() if p not in ("ios", "android", "web")
                ),
                "active_users": len(active),
                "returning_active_users": sum(1 for uid in active if _utc_day(joined[uid]) < start),
                "lessons_completed": week_completions.count(False),
                "bulk_completions": week_completions.count(True),
                "push_prompts_shown": week_push["push_prompt_shown"],
                "push_prompts_accepted": week_push["push_prompt_accepted"],
            }
        )

    # Cohort: everyone who signed up inside the window
    sessions = sorted(
        _first_session_minutes(
            [ts for ts in activity.get(uid, []) if ts >= joined[uid] - timedelta(minutes=5)]
        )
        for uid in cohort_ids
        if any(ts >= joined[uid] - timedelta(minutes=5) for ts in activity.get(uid, []))
    )

    def returned(uid, first_day: int, last_day: int | None = None) -> bool:
        d0 = _utc_day(joined[uid])
        for ts in activity.get(uid, []):
            offset = (_utc_day(ts) - d0).days
            if offset >= first_day and (last_day is None or offset <= last_day):
                return True
        return False

    def cohort_rate(first_day: int, last_day: int | None, mature_after: int) -> dict:
        eligible = [
            uid for uid in cohort_ids if (as_of - _utc_day(joined[uid])).days >= mature_after
        ]
        hits = sum(1 for uid in eligible if returned(uid, first_day, last_day))
        return {"users": len(eligible), "returned": hits, "pct": _pct(hits, len(eligible))}

    finishers = set(
        LessonCompletion.objects.filter(user_progress__user_id__in=cohort_ids).values_list(
            "user_progress__user_id", flat=True
        )
    )
    with_token = set(
        UserProfile.objects.filter(user_id__in=finishers)
        .exclude(expo_push_token__isnull=True)
        .exclude(expo_push_token="")
        .values_list("user_id", flat=True)
    )
    push_by_source = Counter(
        ((meta or {}).get("source") or "unknown", kind) for kind, _, meta in push_events
    )

    gaps = _first_lesson_section_gaps(cohort_ids)
    read = sum(1 for g in gaps.values() if g >= READ_SECONDS_PER_SECTION)
    lesson_1_read = _pct(read, len(gaps))

    return_d1_3 = cohort_rate(1, 3, mature_after=4)
    push_opt_in = _pct(len(with_token), len(finishers))
    now = _day_start(as_of + timedelta(days=1))
    paying = Counter(
        users.filter(profile__subscription_status__in=PAYING_STATUSES)
        .exclude(profile__subscription_status="trialing", profile__trial_end__lt=now)
        .values_list("profile__subscription_status", flat=True)
    )
    all_profiles = UserProfile.objects.filter(user_id__in=user_ids)

    return {
        "as_of": as_of.isoformat(),
        "window_start": week_starts[0].isoformat(),
        "weeks": rows,
        "totals": {
            "users_all_time": len(user_ids),
            "paying": dict(paying),
            "with_timezone": all_profiles.exclude(timezone_name="").count(),
            "with_push_token": all_profiles.exclude(expo_push_token__isnull=True)
            .exclude(expo_push_token="")
            .count(),
        },
        "cohort": {
            "new_users": len(cohort_ids),
            "with_activity": len(sessions),
            "first_session_median_min": round(median(sessions), 1) if sessions else None,
            "first_session_p75_min": (
                round(quantiles(sessions, n=4)[2], 1) if len(sessions) >= 2 else None
            ),
            "returned_day_1_3": return_d1_3,
            "returned_ever": cohort_rate(1, None, mature_after=1),
            "active_day_7_plus": cohort_rate(7, None, mature_after=7),
            "active_day_28_plus": cohort_rate(28, None, mature_after=28),
            "lesson_finishers": len(finishers),
            "finishers_with_push_token": len(with_token),
            "push_opt_in_pct": push_opt_in,
            "lesson_1_read": {"users": len(gaps), "read": read, "pct": lesson_1_read},
            "lesson_1_median_section_seconds": (round(median(gaps.values()), 1) if gaps else None),
            "push_prompts_by_source": {
                f"{source}:{kind.removeprefix('push_prompt_')}": n
                for (source, kind), n in sorted(push_by_source.items())
            },
        },
        "gate": {
            "enough_new_users": len(cohort_ids) >= GATE_MIN_NEW_USERS,
            "return_d1_3_ok": (return_d1_3["pct"] or 0) >= GATE_RETURN_D3,
            "push_opt_in_ok": (push_opt_in or 0) >= GATE_PUSH_OPT_IN,
            "lesson_1_read_ok": (
                None if lesson_1_read is None else lesson_1_read >= GATE_LESSON_1_READ
            ),
        },
    }
