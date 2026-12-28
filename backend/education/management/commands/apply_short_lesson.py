"""
Switch a lesson to a short-format version from content/short_lessons/<slug>.json, or back.

The original sections are unpublished, never edited or deleted, and the new ones are added
from order SHORT_FORMAT_FIRST_ORDER up, so --revert only flips which set is published.
Rows are matched by course title + lesson slug because ids differ between environments.

The public lesson page renders text sections only, so the hidden sections' prose moves into
`detailed_content`, which that page shows as its intro and the lesson flow never reads.

Writes bypass post_save on purpose: the hook would queue an OpenAI translation that races
the Romanian copy in the file. Translations carry the current source hash, so later admin
saves leave them alone until the English changes.

Usage:
  python manage.py apply_short_lesson what-are-income-and-expenses --dry-run
  python manage.py apply_short_lesson what-are-income-and-expenses
  python manage.py apply_short_lesson what-are-income-and-expenses --revert
"""

import json
from pathlib import Path as FsPath

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from education.lesson_section_structure import SHORT_FORMAT_FIRST_ORDER
from education.models import (
    Lesson,
    LessonSection,
    LessonSectionTranslation,
    LessonTranslation,
    UserProgress,
)
from education.signals import _enqueue_chunk_reindex
from education.tasks import lesson_source_hash, section_source_hash

CONTENT_DIR = FsPath(__file__).resolve().parents[2] / "content" / "short_lessons"
LANG = "ro"


def exercise_payload(spec: dict, lang: str) -> dict:
    copy = spec[lang]
    data = {
        "question": copy["question"],
        "explanation": copy["explanation"],
        "hints": copy.get("hints", []),
        "difficulty": "easy",
    }
    if spec["exercise_type"] == "multiple-choice":
        data["options"] = copy["options"]
        data["correctAnswer"] = spec["correct"]
    else:
        data["expected_value"] = spec["expected_value"]
    return data


def as_html(text: str) -> str:
    return text if text.lstrip().startswith("<") else f"<p>{text}</p>"


class Command(BaseCommand):
    help = "Publish a lesson's short-format version (or --revert to the original sections)."

    def add_arguments(self, parser):
        parser.add_argument("slug")
        parser.add_argument("--dry-run", action="store_true")
        parser.add_argument("--revert", action="store_true")

    def handle(self, *args, **options):
        path = CONTENT_DIR / f"{options['slug']}.json"
        if not path.is_file():
            raise CommandError(f"No short lesson file: {path}")
        spec = json.loads(path.read_text(encoding="utf-8"))
        try:
            lesson = Lesson.objects.get(slug=spec["slug"], course__title=spec["course"])
        except Lesson.DoesNotExist:
            raise CommandError(f"Lesson {spec['slug']!r} not found in {spec['course']!r}")

        with transaction.atomic():
            before = lesson.sections.filter(is_published=True).count()
            if options["revert"]:
                self._publish(lesson, short=False)
            else:
                self._write_sections(lesson, spec["sections"])
                self._keep_public_prose(lesson)
                self._publish(lesson, short=True)
            after = lesson.sections.filter(is_published=True).count()
            moved = self._shift_saved_positions(lesson, before, after)
            if options["dry_run"]:
                transaction.set_rollback(True)

        if not options["dry_run"]:
            _enqueue_chunk_reindex(lesson.pk)
        self.stdout.write(
            self.style.SUCCESS(
                f"{'DRY RUN: ' if options['dry_run'] else ''}{lesson.title}: "
                f"published sections {before} -> {after}, saved positions moved: {moved}"
            )
        )

    def _write_sections(self, lesson, specs):
        now = timezone.now()
        for offset, spec in enumerate(specs):
            is_text = spec["content_type"] == "text"
            section = LessonSection(
                lesson=lesson,
                order=SHORT_FORMAT_FIRST_ORDER + offset,
                title=spec["en"]["title"],
                content_type=spec["content_type"],
                text_content=spec["en"]["text"] if is_text else "",
                exercise_type=None if is_text else spec["exercise_type"],
                exercise_data=None if is_text else exercise_payload(spec, "en"),
                is_published=False,
                updated_at=now,
            )
            LessonSection.objects.bulk_create(
                [section],
                update_conflicts=True,
                unique_fields=["lesson", "order"],
                update_fields=[
                    "title",
                    "content_type",
                    "text_content",
                    "exercise_type",
                    "exercise_data",
                    "updated_at",
                ],
            )
            section = LessonSection.objects.get(lesson=lesson, order=section.order)
            LessonSectionTranslation.objects.update_or_create(
                section=section,
                language=LANG,
                defaults={
                    "title": spec[LANG]["title"],
                    "text_content": spec[LANG]["text"] if is_text else None,
                    "exercise_data": None if is_text else exercise_payload(spec, LANG),
                    "source_hash": section_source_hash(section),
                },
            )
        lesson.sections.filter(order__gte=SHORT_FORMAT_FIRST_ORDER + len(specs)).delete()

    def _keep_public_prose(self, lesson):
        originals = list(
            lesson.sections.filter(order__lt=SHORT_FORMAT_FIRST_ORDER, content_type="text")
            .exclude(text_content__isnull=True)
            .exclude(text_content="")
            .order_by("order")
        )
        lesson.detailed_content = "\n".join(as_html(s.text_content) for s in originals)
        Lesson.objects.filter(pk=lesson.pk).update(detailed_content=lesson.detailed_content)

        translated = dict(
            LessonSectionTranslation.objects.filter(
                section__in=originals, language=LANG
            ).values_list("section_id", "text_content")
        )
        if all(translated.get(s.pk) for s in originals):
            LessonTranslation.objects.filter(lesson=lesson, language=LANG).update(
                detailed_content="\n".join(as_html(translated[s.pk]) for s in originals),
                source_hash=lesson_source_hash(lesson),
            )

    def _publish(self, lesson, *, short: bool):
        now = timezone.now()
        is_short = {"order__gte": SHORT_FORMAT_FIRST_ORDER}
        lesson.sections.filter(**is_short).update(is_published=short, updated_at=now)
        lesson.sections.exclude(**is_short).update(is_published=not short, updated_at=now)

    def _shift_saved_positions(self, lesson, before: int, after: int) -> int:
        """`flow_current_index` counts published screens across the whole course."""
        if before == after:
            return 0
        start = LessonSection.objects.filter(
            lesson__course_id=lesson.course_id, lesson_id__lt=lesson.pk, is_published=True
        ).count()
        rows = list(
            UserProgress.objects.filter(course_id=lesson.course_id, flow_current_index__gt=start)
        )
        for row in rows:
            past = row.flow_current_index >= start + before
            row.flow_current_index = row.flow_current_index + after - before if past else start
        UserProgress.objects.bulk_update(rows, ["flow_current_index"])
        return len(rows)
