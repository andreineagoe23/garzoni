import json
import tempfile
from io import StringIO

from django.core.management import call_command
from django.test import TestCase, override_settings

from education.models import Course, Lesson, LessonTranslation, Path
from education.tasks import lesson_source_hash


@override_settings(OPENAI_API_KEY="", CONTENT_TRANSLATION_ENABLED=False, RAG_HYBRID_ENABLED=False)
class ApplyPlaceholderDescriptionsTests(TestCase):
    def setUp(self):
        path = Path.objects.create(title="P", description="")
        course = Course.objects.create(path=path, title="C", description="")
        self.placeholder = Lesson.objects.create(
            course=course, title="A", slug="a", short_description="Auto-generated lesson on A."
        )
        self.written = Lesson.objects.create(
            course=course, title="B", slug="b", short_description="Real copy."
        )
        for lesson in (self.placeholder, self.written):
            LessonTranslation.objects.create(
                lesson=lesson,
                language="ro",
                title="T",
                short_description="Vechi",
                source_hash=lesson_source_hash(lesson),
            )
        self.file = tempfile.NamedTemporaryFile("w", suffix=".json", encoding="utf-8")
        json.dump([{"course": "C", "slug": s, "en": "New.", "ro": "Nou."} for s in "ab"], self.file)
        self.file.flush()
        self.addCleanup(self.file.close)

    def run_command(self, *args):
        call_command(
            "apply_placeholder_descriptions", "--file", self.file.name, *args, stdout=StringIO()
        )
        self.placeholder.refresh_from_db()
        self.written.refresh_from_db()

    def test_replaces_only_placeholders_and_keeps_romanian_current(self):
        self.run_command()
        self.assertEqual(self.placeholder.short_description, "New.")
        self.assertEqual(self.written.short_description, "Real copy.")
        ro = self.placeholder.translations.get(language="ro")
        self.assertEqual(ro.short_description, "Nou.")
        self.assertEqual(ro.source_hash, lesson_source_hash(self.placeholder))
        self.assertEqual(self.written.translations.get().short_description, "Vechi")

    def test_replaces_a_leftover_romanian_placeholder_only(self):
        ro = self.written.translations.filter(language="ro")
        ro.update(short_description="Lecție generată automat pentru a finaliza setul.")
        self.run_command("--dry-run")
        self.assertIn("generată automat", ro.get().short_description)
        self.run_command()
        self.assertEqual(self.written.short_description, "Real copy.")
        self.assertEqual(ro.get().short_description, "Nou.")

    def test_dry_run_writes_nothing(self):
        self.run_command("--dry-run")
        self.assertIn("Auto-generated", self.placeholder.short_description)
