"""
Replace the "Auto-generated lesson ..." placeholder in Lesson.short_description with the
written EN + RO copy in education/content/fixes/placeholder_descriptions.json.

Lessons are matched by course title + slug, never by id. A lesson whose English text is no
longer the placeholder is skipped, unless only its Romanian is still one; re-running is safe.

Writes go through QuerySet.update(), not save(): the Lesson post_save signal queues
translate_lesson_async, which re-translates every section with a stale source_hash as well as
the lesson row. The RO row is stamped with the hash of the new English text so later saves
do not replace the hand-written Romanian. Search indexing is queued explicitly instead.

Usage:
    python manage.py apply_placeholder_descriptions --dry-run
    python manage.py apply_placeholder_descriptions
"""

import json
from functools import partial
from pathlib import Path as FsPath

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from education.models import Lesson, LessonTranslation
from education.signals import enqueue_lesson_embedding, reindex_chunks_for_lesson
from education.tasks import LANGUAGE_CODE, lesson_source_hash

PLACEHOLDER = "auto-generated lesson"
RO_PLACEHOLDER = "lecție generată automat"
DEFAULT_FILE = "education/content/fixes/placeholder_descriptions.json"


def load_entries(path: str) -> list[dict]:
    fs_path = FsPath(path)
    if not fs_path.is_file():
        raise CommandError(f"File not found: {fs_path.resolve()}")
    return json.loads(fs_path.read_text(encoding="utf-8"))


def _queue_indexing(lesson: Lesson) -> None:
    enqueue_lesson_embedding(Lesson, lesson)
    reindex_chunks_for_lesson(Lesson, lesson)


class Command(BaseCommand):
    help = "Apply written EN + RO short descriptions to lessons that still have the placeholder."

    def add_arguments(self, parser):
        parser.add_argument("--file", default=DEFAULT_FILE)
        parser.add_argument("--dry-run", action="store_true")

    def _warn(self, message: str) -> None:
        self.stdout.write(self.style.WARNING(message))

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        n_en = n_ro = n_skipped = n_missing = 0

        with transaction.atomic():
            for entry in load_entries(options["file"]):
                ref = f"{entry['course']} / {entry['slug']}"
                lesson = Lesson.objects.filter(
                    course__title=entry["course"], slug=entry["slug"]
                ).first()
                if lesson is None:
                    n_missing += 1
                    self._warn(f"not found: {ref}")
                    continue
                if PLACEHOLDER not in (lesson.short_description or "").lower():
                    # Real English, but its Romanian row still carries the placeholder.
                    ro_row = LessonTranslation.objects.filter(
                        lesson=lesson,
                        language=LANGUAGE_CODE,
                        short_description__icontains=RO_PLACEHOLDER,
                    )
                    if ro_row.exists():
                        self.stdout.write(f"{ref}\n  RO only: {entry['ro']}")
                        n_ro += 1
                        if not dry_run:
                            ro_row.update(short_description=entry["ro"])
                        continue
                    n_skipped += 1
                    self.stdout.write(f"skip, already written: {ref}")
                    continue

                translation = LessonTranslation.objects.filter(
                    lesson=lesson, language=LANGUAGE_CODE
                ).first()
                ro_fields = {"short_description": entry["ro"]}
                if translation is None:
                    self._warn(f"no RO translation row, English only: {ref}")
                elif translation.source_hash == lesson_source_hash(lesson):
                    lesson.short_description = entry["en"]
                    ro_fields["source_hash"] = lesson_source_hash(lesson)
                else:
                    # The RO title/body were already out of date; stamping would hide that.
                    self._warn(f"RO row already stale, hash left as is: {ref}")

                self.stdout.write(f"{ref}\n  EN: {entry['en']}\n  RO: {entry['ro']}")
                n_en += 1
                n_ro += translation is not None
                if dry_run:
                    continue

                Lesson.objects.filter(pk=lesson.pk).update(short_description=entry["en"])
                if translation is not None:
                    LessonTranslation.objects.filter(pk=translation.pk).update(**ro_fields)
                transaction.on_commit(partial(_queue_indexing, lesson))

        self.stdout.write(
            self.style.SUCCESS(
                f"{'DRY RUN, would update' if dry_run else 'Updated'}: {n_en} EN, {n_ro} RO; "
                f"{n_skipped} already written, {n_missing} not found."
            )
        )
