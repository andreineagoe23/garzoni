"""Badge names and personalized-path text follow the app language."""

from unittest.mock import patch

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from authentication.models import FriendRequest, UserProfile
from education.models import (
    Course,
    CourseTranslation,
    Lesson,
    LessonTranslation,
    Path,
    PathPlan,
    PathTranslation,
)
from gamification.badge_ro import _BADGES, badge_description, badge_name
from gamification.models import Badge, UserBadge
from onboarding.models import QuestionnaireProgress, QuestionnaireVersion

RO = {"HTTP_X_APP_LANGUAGE": "ro"}


class BadgeLanguageTest(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user("badge_user")
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.badge = Badge.objects.create(
            name="First Steps",
            description="Complete your first lesson!",
            image="badges/x.png",
            criteria_type="lessons_completed",
            threshold=1,
        )

    def _badge(self, **headers):
        return next(
            b for b in self.client.get("/api/badges/", **headers).json() if b["id"] == self.badge.id
        )

    def test_catalogue(self):
        self.assertEqual(self._badge()["name"], "First Steps")
        romanian = self._badge(**RO)
        self.assertEqual(romanian["name"], "Primii pași")
        self.assertEqual(romanian["description"], "Termină prima ta lecție!")

    def test_friend_profile_and_activity(self):
        friend = User.objects.create_user("badge_friend")
        FriendRequest.objects.create(sender=self.user, receiver=friend, status="accepted")
        UserBadge.objects.create(user=friend, badge=self.badge)
        profile = self.client.get(f"/api/users/{friend.id}/public-profile/", **RO)
        self.assertEqual(profile.status_code, 200)
        self.assertEqual([b["name"] for b in profile.json()["badges"]], ["Primii pași"])
        feed = self.client.get("/api/friends/activity-feed/", **RO).content.decode()
        self.assertIn("Primii pași", feed)
        self.assertNotIn("First Steps", feed)

    def test_edited_or_new_badges_keep_their_text(self):
        new = Badge(name="Brand New", description="Something.")
        self.assertEqual(badge_name(new, "ro"), "Brand New")
        self.assertEqual(badge_description(new, "ro"), "Something.")
        edited = Badge(name="First Steps", description="Edited.")
        self.assertEqual(badge_description(edited, "ro"), "Edited.")

    def test_names_are_distinct(self):
        self.assertEqual(len({ro for ro, _ in _BADGES.values()}), len(_BADGES))


class PersonalizedPathLanguageTest(TestCase):
    URL = "/api/personalized-path/"

    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user("path_ro_user")
        UserProfile.objects.get_or_create(user=self.user)
        version = QuestionnaireVersion.objects.create(
            version=998, is_active=True, questionnaire_structure={"sections": []}
        )
        QuestionnaireProgress.objects.update_or_create(
            user=self.user,
            defaults={
                "version": version,
                "status": "completed",
                "answers": {"primary_goal": "invest"},
            },
        )
        self.path = Path.objects.create(title="Basic Finance", description="Basics")
        PathTranslation.objects.create(
            path=self.path, language="ro", title="Bazele", description=""
        )
        self.course = Course.objects.create(path=self.path, title="Budgets", is_active=True)
        CourseTranslation.objects.create(
            course=self.course, language="ro", title="Bugete", description=""
        )
        lesson = Lesson.objects.create(course=self.course, title="Lesson one")
        LessonTranslation.objects.create(lesson=lesson, language="ro", title="Lecția unu")

        self.client = APIClient()
        self.client.force_authenticate(self.user)
        for target, value in (
            ("education.views._allowed_path_ids", [self.path.id]),
            ("education.views.PersonalizedPathView._personalized_path_enabled", False),
        ):
            patcher = patch(target, return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def _ai(self, bilingual_ok=True):
        def ranked(*, bilingual=False, **_kwargs):
            row = {"title": "Basic Finance", "reason": "It fits you."}
            if bilingual and bilingual_ok:
                row["reason_ro"] = "Ți se potrivește."
            return [row]

        return patch("education.views.generate_path_recommendations", side_effect=ranked)

    def _course(self, **headers):
        response = self.client.get(self.URL, **headers)
        self.assertEqual(response.status_code, 200)
        return response.json()["courses"][0]

    def test_ai_reason_in_both_languages_without_a_call_per_switch(self):
        with self._ai() as ai:
            self.assertEqual(self._course()["reason"], "It fits you.")
            self.assertEqual(self._course()["reason"], "It fits you.")
            self.assertEqual(ai.call_count, 1)
            self.assertFalse(ai.call_args.kwargs["bilingual"])

            for _ in range(2):
                self.assertEqual(self._course(**RO)["reason"], "Ți se potrivește.")
                self.assertEqual(self._course()["reason"], "It fits you.")
            self.assertEqual(ai.call_count, 2)

    def test_first_visit_in_romanian_takes_one_call(self):
        with self._ai() as ai:
            self.assertEqual(self._course(**RO)["reason"], "Ți se potrivește.")
            self.assertEqual(self._course()["reason"], "It fits you.")
            self.assertEqual(ai.call_count, 1)

    def test_failed_ai_keeps_english_plan_and_shows_builtin_romanian(self):
        with self._ai():
            self._course()
        before = list(PathPlan.objects.values_list("course_id", "rank", "reason"))
        with patch("education.views.generate_path_recommendations", return_value=[]) as ai:
            for _ in range(2):
                self.assertEqual(
                    self._course(**RO)["reason"], "Se potrivește cu obiectivul tău: Investiții."
                )
            self.assertEqual(ai.call_count, 1)
        self.assertEqual(list(PathPlan.objects.values_list("course_id", "rank", "reason")), before)

    def test_rest_of_the_card(self):
        with self._ai(bilingual_ok=False):
            body = self.client.get(self.URL, **RO).json()
        course = body["courses"][0]
        self.assertEqual(course["next_lesson_title"], "Lecția unu")
        self.assertEqual(course["starter_tasks"][0], "Termină prima secțiune ca să prinzi avânt.")
        self.assertEqual(body["meta"]["onboarding_goals"], ["Investiții"])
        self.assertIn("Prima etapă e gratuită", body["upgrade_prompt"])
        self.assertIn("Primul curs e deblocat", body["message"])
