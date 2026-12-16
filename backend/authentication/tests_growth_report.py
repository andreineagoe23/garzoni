from datetime import date, datetime, timedelta
from datetime import timezone as dt_timezone
from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase

from authentication.services.growth_report import build_growth_report
from education.models import (
    Course,
    Lesson,
    LessonCompletion,
    LessonSection,
    Path,
    SectionCompletion,
    UserProgress,
)
from finance.models import FunnelEvent

AS_OF = date(2026, 12, 16)


def at(day, hour, minute=0, ms=0):
    return datetime(2026, 12, day, hour, minute, tzinfo=dt_timezone.utc) + timedelta(
        milliseconds=ms
    )


class GrowthReportTests(TestCase):
    def setUp(self):
        User = get_user_model()
        path = Path.objects.create(title="Budgeting", description="")
        course = Course.objects.create(path=path, title="Budgeting", description="")
        self.lessons = [
            Lesson.objects.create(course=course, title=f"L{n}", detailed_content="x")
            for n in (1, 2)
        ]
        self.course = course

        def user(name, joined, platform="ios", **extra):
            u = User.objects.create_user(username=name, email=f"{name}@example.com", **extra)
            u.date_joined = joined
            u.save(update_fields=["date_joined"])
            u.profile.signup_platform = platform
            u.profile.save(update_fields=["signup_platform"])
            return u

        self.alice = user("alice", at(8, 10))
        self.bob = user("bob", at(9, 12), platform="android")
        self.old = user("old", datetime(2026, 11, 1, tzinfo=dt_timezone.utc))
        staff = user("staff", at(8, 9), is_staff=True)
        robot = user("robot", at(8, 9))
        robot.email = "robot@cloudtestlabaccounts.com"
        robot.save(update_fields=["email"])

        # alice: a 20-minute first session, a later visit the same day, back on day 2
        for ts in (at(8, 10), at(8, 10, 10), at(8, 10, 20), at(8, 11, 30), at(10, 9)):
            self.event(self.alice, "journey_view", ts)
        self.event(self.alice, "push_prompt_shown", at(8, 10, 16), source="lesson_flow")
        self.event(self.alice, "push_prompt_accepted", at(8, 10, 16), source="lesson_flow")
        self.alice.profile.expo_push_token = "ExponentPushToken[alice]"
        self.alice.profile.save(update_fields=["expo_push_token"])
        # one real completion plus one written 100 ms later by a bulk path
        self.complete(self.alice, self.lessons[0], at(8, 10, 15))
        self.complete(self.alice, self.lessons[1], at(8, 10, 15, ms=100))

        # alice reads lesson 1 (30 s per section), bob taps through it (2 s)
        sections = [
            LessonSection.objects.create(lesson=self.lessons[0], order=i, title=f"S{i}")
            for i in (1, 2, 3)
        ]
        for i, section in enumerate(sections):
            self.section(self.alice, section, at(8, 10) + timedelta(seconds=30 * i))
            self.section(self.bob, section, at(9, 12) + timedelta(seconds=2 * i))

        self.event(self.bob, "journey_view", at(9, 12))
        self.complete(self.bob, self.lessons[0], at(9, 12))

        self.event(self.old, "journey_view", at(15, 8))
        for u in (staff, robot):
            self.event(u, "journey_view", at(15, 8))

    def event(self, user, kind, ts, **metadata):
        e = FunnelEvent.objects.create(user=user, event_type=kind, metadata=metadata)
        FunnelEvent.objects.filter(pk=e.pk).update(created_at=ts)

    def complete(self, user, lesson, ts):
        progress, _ = UserProgress.objects.get_or_create(user=user, course=self.course)
        c = LessonCompletion.objects.create(user_progress=progress, lesson=lesson)
        LessonCompletion.objects.filter(pk=c.pk).update(completed_at=ts)

    def section(self, user, section, ts):
        progress, _ = UserProgress.objects.get_or_create(user=user, course=self.course)
        c = SectionCompletion.objects.create(user_progress=progress, section=section)
        SectionCompletion.objects.filter(pk=c.pk).update(completed_at=ts)

    def test_weekly_rows(self):
        report = build_growth_report(weeks=2, as_of=AS_OF)
        last_week, this_week = report["weeks"]

        self.assertEqual(last_week["week_start"], "2026-12-07")
        self.assertEqual(last_week["signups"], 2)
        self.assertEqual((last_week["signups_ios"], last_week["signups_android"]), (1, 1))
        self.assertEqual(last_week["active_users"], 2)
        self.assertEqual(last_week["returning_active_users"], 0)
        self.assertEqual(last_week["lessons_completed"], 2)
        self.assertEqual(last_week["bulk_completions"], 1)
        self.assertEqual(
            (last_week["push_prompts_shown"], last_week["push_prompts_accepted"]), (1, 1)
        )

        self.assertTrue(this_week["partial"])
        self.assertEqual(this_week["active_users"], 1)
        self.assertEqual(this_week["returning_active_users"], 1)

    def test_cohort_and_totals_exclude_staff_and_robots(self):
        report = build_growth_report(weeks=2, as_of=AS_OF)
        cohort = report["cohort"]

        self.assertEqual(report["totals"]["users_all_time"], 3)
        self.assertEqual(report["totals"]["with_push_token"], 1)
        self.assertEqual(cohort["new_users"], 2)
        self.assertEqual(cohort["first_session_median_min"], 10.0)
        self.assertEqual(cohort["returned_day_1_3"], {"users": 2, "returned": 1, "pct": 50.0})
        self.assertEqual(cohort["active_day_28_plus"]["users"], 0)
        self.assertEqual((cohort["lesson_finishers"], cohort["push_opt_in_pct"]), (2, 50.0))
        self.assertEqual(cohort["push_prompts_by_source"]["lesson_flow:accepted"], 1)
        self.assertEqual(cohort["lesson_1_read"], {"users": 2, "read": 1, "pct": 50.0})
        self.assertEqual(cohort["lesson_1_median_section_seconds"], 16.0)
        self.assertTrue(report["gate"]["lesson_1_read_ok"])
        self.assertTrue(report["gate"]["return_d1_3_ok"])
        self.assertFalse(report["gate"]["enough_new_users"])

    def test_command_prints_table(self):
        out = StringIO()
        call_command("growth_report", "--weeks", "2", "--as-of", "2026-12-16", stdout=out)
        self.assertIn("2026-12-07", out.getvalue())
        self.assertIn("came back day 1-3    1/2 (50.0%)", out.getvalue())
