import json
import tempfile
from io import StringIO
from pathlib import Path as FsPath

from django.core.management import call_command
from django.test import TestCase, override_settings

from education.management.commands.apply_fact_corrections import DEFAULT_FILE, hint_gives_answer
from education.models import (
    Course,
    Exercise,
    Lesson,
    LessonSection,
    LessonSectionTranslation,
    Path,
)
from education.tasks import section_source_hash


@override_settings(OPENAI_API_KEY="", CONTENT_TRANSLATION_ENABLED=False, RAG_HYBRID_ENABLED=False)
class ApplyFactCorrectionsTests(TestCase):
    def setUp(self):
        path = Path.objects.create(title="P", description="")
        course = Course.objects.create(path=path, title="C", description="")
        self.lesson = Lesson.objects.create(course=course, title="L", slug="l")
        self.text = self._section(1, "text", text_content="Up to £85,000.")
        self.payslip = self._section(
            2,
            "exercise",
            exercise_type="numeric",
            exercise_data={
                "question": 'Tax "200". Net?',
                "expected_value": 1580,
                "placeholder": "e.g. 1580",
            },
        )

    def _section(self, order, content_type, **fields):
        section = LessonSection.objects.create(
            lesson=self.lesson, order=order, title="T", content_type=content_type, **fields
        )
        LessonSectionTranslation.objects.update_or_create(
            section=section,
            language="ro",
            defaults={
                "title": "T",
                "text_content": fields.get("text_content"),
                "exercise_data": fields.get("exercise_data"),
                "source_hash": section_source_hash(section),
            },
        )
        return section

    def run_command(self, sections, *args):
        with tempfile.NamedTemporaryFile("w", suffix=".json", encoding="utf-8") as f:
            json.dump({"sections": sections, "articles": []}, f)
            f.flush()
            out = StringIO()
            call_command("apply_fact_corrections", "--file", f.name, *args, stdout=out)
        self.text.refresh_from_db()
        self.payslip.refresh_from_db()
        return out.getvalue()

    def entry(self, order, old, new, **extra):
        pairs = [[old, new]]
        return {"slug": "l", "order": order, "why": "w", "en": pairs, "ro": pairs, **extra}

    def test_fixes_both_languages_and_keeps_romanian_current(self):
        entries = [
            self.entry(1, "£85,000", "£120,000"),
            self.entry(2, 'Tax "200"', 'Tax "190"', expected_value=[1580, 1634]),
        ]
        self.run_command(entries)
        for section, field in ((self.text, "text_content"), (self.payslip, "exercise_data")):
            ro = section.translations.get(language="ro")
            self.assertEqual(getattr(ro, field), getattr(section, field))
            self.assertEqual(ro.source_hash, section_source_hash(section))
        self.assertEqual(self.text.text_content, "Up to £120,000.")
        self.assertEqual(self.payslip.exercise_data["question"], 'Tax "190". Net?')
        self.assertEqual(self.payslip.exercise_data["expected_value"], 1634)
        self.assertNotIn("placeholder", self.payslip.exercise_data)

        self.assertIn("already fixed 2", self.run_command(entries))

    def test_changed_text_is_reported_and_left_alone(self):
        entry = self.entry(1, "£85,000", "£120,000")
        entry["ro"] = [["not there", "x"]]
        self.assertIn("NOT APPLIED l #1", self.run_command([entry]))
        self.assertEqual(self.text.text_content, "Up to £85,000.")

    def test_dry_run_writes_nothing(self):
        out = self.run_command([self.entry(1, "£85,000", "£120,000")], "--dry-run")
        self.assertIn("would fix: 1", out)
        self.assertEqual(self.text.text_content, "Up to £85,000.")
        self.assertIn("placeholder", self.payslip.exercise_data)

    def test_removes_hints_that_are_the_answer(self):
        self.run_command([])
        self.assertNotIn("placeholder", self.payslip.exercise_data)
        self.assertTrue(hint_gives_answer({"placeholder": "e.g. 2,400", "expected_value": 2400}))
        self.assertFalse(hint_gives_answer({"placeholder": "e.g. 500", "expected_value": 50}))

    def test_repairs_garbled_pound_signs(self):
        exercise = Exercise.objects.create(
            type="numeric",
            question="Save Â£150",
            exercise_data={"unit": "Â£"},
            correct_answer=900,
        )
        self.run_command([])
        exercise.refresh_from_db()
        self.assertEqual(exercise.question, "Save £150")
        self.assertEqual(exercise.exercise_data, {"unit": "£"})
        self.assertEqual(exercise.correct_answer, 900)

    def test_shipped_file_changes_every_line_in_both_languages(self):
        spec = json.loads(FsPath(DEFAULT_FILE).read_text(encoding="utf-8"))
        for entry in spec["sections"] + spec["articles"]:
            self.assertEqual(len(entry["en"]), len(entry["ro"]), entry["slug"])
            for old, new in entry["en"] + entry["ro"]:
                self.assertTrue(old and new and old != new and new not in old, entry["slug"])
