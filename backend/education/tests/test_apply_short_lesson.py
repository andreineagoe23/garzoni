import json
from io import StringIO

from django.contrib.auth.models import User
from django.core.management import call_command
from django.test import TestCase, override_settings

from education.models import (
    Course,
    Lesson,
    LessonSection,
    LessonSectionTranslation,
    LessonTranslation,
    Path,
    UserProgress,
)
from education.tasks import lesson_source_hash, section_source_hash

SLUG = "what-are-income-and-expenses"


@override_settings(OPENAI_API_KEY="", CONTENT_TRANSLATION_ENABLED=False, RAG_HYBRID_ENABLED=False)
class ApplyShortLessonTests(TestCase):
    def setUp(self):
        path = Path.objects.create(title="Basic Finance", description="")
        self.course = Course.objects.create(
            path=path, title="Understanding Income & Expenses", description=""
        )
        self.lesson = Lesson.objects.create(
            course=self.course, title="What Are Income and Expenses?", slug=SLUG
        )
        LessonTranslation.objects.create(lesson=self.lesson, language="ro", title="Venituri")
        self.next_lesson = Lesson.objects.create(course=self.course, title="Next")
        for lesson in (self.lesson, self.next_lesson):
            for order in range(1, 10):
                section = LessonSection.objects.create(
                    lesson=lesson,
                    order=order,
                    title=f"S{order}",
                    text_content=f"<p>Old {order}</p>",
                )
                LessonSectionTranslation.objects.create(
                    section=section, language="ro", title=f"R{order}", text_content=f"Vechi {order}"
                )

    def run_command(self, *args):
        out = StringIO()
        call_command("apply_short_lesson", SLUG, *args, stdout=out)
        return out.getvalue()

    def published(self):
        return list(
            self.lesson.sections.filter(is_published=True)
            .order_by("order")
            .values_list("order", flat=True)
        )

    def progress(self, index):
        user = User.objects.create_user(username=f"u{index}", password="pass12345")
        return UserProgress.objects.create(user=user, course=self.course, flow_current_index=index)

    def test_publishes_short_version_and_keeps_the_original(self):
        self.run_command()

        self.assertEqual(self.published(), [11, 12, 13, 14, 15, 16])
        originals = self.lesson.sections.filter(order__lt=10)
        self.assertEqual(originals.count(), 9)
        self.assertEqual(originals.get(order=1).text_content, "<p>Old 1</p>")

    def test_dry_run_writes_nothing(self):
        self.assertIn("DRY RUN", self.run_command("--dry-run"))
        self.assertEqual(self.published(), list(range(1, 10)))
        self.assertEqual(self.lesson.sections.count(), 9)

    def test_revert_restores_the_nine_sections(self):
        self.run_command()
        self.run_command("--revert")
        self.assertEqual(self.published(), list(range(1, 10)))

    def test_rerun_is_idempotent(self):
        ahead = self.progress(12)
        self.run_command()
        self.run_command()
        ahead.refresh_from_db()
        self.assertEqual(ahead.flow_current_index, 9)
        self.assertEqual(self.lesson.sections.count(), 15)

    def test_saved_positions_follow_the_shorter_lesson(self):
        fresh, inside, next_start, later = (self.progress(i) for i in (0, 5, 9, 13))
        self.run_command()
        for row, expected in ((fresh, 0), (inside, 0), (next_start, 6), (later, 10)):
            row.refresh_from_db()
            self.assertEqual(row.flow_current_index, expected)

    def test_romanian_counts_as_current(self):
        self.run_command()
        for section in self.lesson.sections.filter(order__gte=11):
            row = section.translations.get(language="ro")
            self.assertEqual(row.source_hash, section_source_hash(section))
            if section.content_type == "exercise":
                self.assertEqual(
                    row.exercise_data.get("correctAnswer"),
                    section.exercise_data.get("correctAnswer"),
                )
        self.lesson.refresh_from_db()
        self.assertEqual(
            self.lesson.translations.get(language="ro").source_hash,
            lesson_source_hash(self.lesson),
        )

    def test_public_page_keeps_the_long_text_in_both_languages(self):
        self.run_command()
        self.lesson.refresh_from_db()
        self.assertIn("Old 8", self.lesson.detailed_content)
        self.assertIn("Vechi 8", self.lesson.translations.get(language="ro").detailed_content)

    def test_short_version_passes_the_quality_gate(self):
        self.run_command()
        out = StringIO()
        call_command("validate_lesson_quality_gates", "--json", stdout=out)
        rows = {r["lesson_id"]: r for r in json.loads(out.getvalue())["results"]}
        self.assertEqual(rows[self.lesson.id]["reasons"], [])
        self.assertEqual(rows[self.next_lesson.id]["status"], "fail")
