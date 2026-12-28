"""
Apply the wording and number fixes in content/fixes/fact_corrections_2026_12.json, plus two
sweeps: exercises whose number hint gives the answer away, and "£" stored as "Â£".

Each fix is an exact old -> new replacement in English and Romanian, matched by lesson slug +
section order (ids differ between environments). A fix is applied to both languages or not at
all: if any old text is missing the row has changed since the file was written, so it is
reported and left alone. Fixes already in place are skipped, so re-running is safe.

Writes bypass post_save on purpose: the hook would queue an OpenAI translation over the
Romanian in the file. Romanian rows that were current are stamped with the new source hash.

Usage:
  python manage.py apply_fact_corrections --dry-run
  python manage.py apply_fact_corrections
"""

import json
import re
from functools import partial
from pathlib import Path as FsPath

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from education.management.commands.translate_articles_to_ro import _source_hash as article_hash
from education.models import (
    Article,
    ArticleTranslation,
    Exercise,
    LessonSection,
    LessonSectionTranslation,
)
from education.signals import _enqueue_chunk_reindex
from education.tasks import section_source_hash

DEFAULT_FILE = "education/content/fixes/fact_corrections_2026_12.json"
LANG = "ro"


class Mismatch(Exception):
    pass


def map_strings(value, fn):
    if isinstance(value, str):
        return fn(value)
    if isinstance(value, list):
        return [map_strings(v, fn) for v in value]
    if isinstance(value, dict):
        return {k: map_strings(v, fn) for k, v in value.items()}
    return value


def replace_all(value, pairs):
    """Apply every pair to a string or nested exercise payload. Already-new text is left as is."""
    for old, new in pairs:
        text = json.dumps(value, ensure_ascii=False)
        # Compare inside JSON so quotes in the payload are escaped the same way on both sides.
        if json.dumps(new, ensure_ascii=False)[1:-1] in text:
            continue
        if json.dumps(old, ensure_ascii=False)[1:-1] not in text:
            raise Mismatch(old[:70])
        value = map_strings(value, lambda s, old=old, new=new: s.replace(old, new))
    return value


def hint_gives_answer(data) -> bool:
    if not isinstance(data, dict) or data.get("expected_value") is None:
        return False
    numbers = re.findall(r"\d[\d,]*(?:\.\d+)?", str(data.get("placeholder") or ""))
    try:
        return float(data["expected_value"]) in {float(n.replace(",", "")) for n in numbers}
    except (TypeError, ValueError):
        return False


def without_hint(data):
    return {k: v for k, v in data.items() if k != "placeholder"}


def set_expected(data, change):
    """Swap the answer and drop the hint, which was written for the old one."""
    old, new = change
    if data.get("expected_value") not in (old, new):
        raise Mismatch(f"expected_value {data.get('expected_value')!r}")
    return {**without_hint(data), "expected_value": new}


def fix_pound(value):
    return map_strings(value, lambda s: s.replace("Â£", "£"))


class Command(BaseCommand):
    help = "Correct outdated or wrong facts in lessons and guides (EN + RO)."

    def add_arguments(self, parser):
        parser.add_argument("--file", default=DEFAULT_FILE)
        parser.add_argument("--dry-run", action="store_true")

    def handle(self, *args, **options):
        path = FsPath(options["file"])
        if not path.is_file():
            raise CommandError(f"File not found: {path.resolve()}")
        spec = json.loads(path.read_text(encoding="utf-8"))
        self.dry_run = options["dry_run"]
        self.counts = {"fixed": 0, "already": 0, "problem": 0}

        with transaction.atomic():
            for entry in spec["sections"]:
                self._run(f"{entry['slug']} #{entry['order']}", self._section, entry)
            for entry in spec["articles"]:
                self._run(f"guide {entry['slug']} {entry['field']}", self._article, entry)
            hints = self._remove_answer_hints()
            pounds = self._repair_pound_signs()

        self.stdout.write(
            self.style.SUCCESS(
                f"{'DRY RUN, would fix' if self.dry_run else 'Fixed'}: {self.counts['fixed']}; "
                f"already fixed {self.counts['already']}; not applied {self.counts['problem']}; "
                f"answer hints removed {hints}; exercises with a garbled pound sign {pounds}"
            )
        )

    def _run(self, ref, apply, entry):
        try:
            changed = apply(entry)
        except Mismatch as exc:
            self.counts["problem"] += 1
            self.stdout.write(self.style.WARNING(f"NOT APPLIED {ref}: {exc}"))
            return
        self.counts["fixed" if changed else "already"] += 1
        self.stdout.write(f"{'fix' if changed else 'already fixed'} {ref}: {entry['why']}")

    def _section(self, entry) -> bool:
        section = LessonSection.objects.filter(
            lesson__slug=entry["slug"], order=entry["order"]
        ).first()
        if section is None:
            raise Mismatch("section not found")
        ro = LessonSectionTranslation.objects.filter(section=section, language=LANG).first()
        if ro is None:
            raise Mismatch("no Romanian row")
        field = "text_content" if section.content_type == "text" else "exercise_data"
        new_en = replace_all(getattr(section, field), entry["en"])
        new_ro = replace_all(getattr(ro, field), entry["ro"])
        if "expected_value" in entry:
            new_en = set_expected(new_en, entry["expected_value"])
            new_ro = set_expected(new_ro, entry["expected_value"])
        return self._save_section(section, ro, field, new_en, new_ro)

    def _save_section(self, section, ro, field, new_en, new_ro) -> bool:
        if new_en == getattr(section, field) and (ro is None or new_ro == getattr(ro, field)):
            return False
        ro_was_current = ro is not None and ro.source_hash == section_source_hash(section)
        setattr(section, field, new_en)
        if self.dry_run:
            return True
        LessonSection.objects.filter(pk=section.pk).update(
            **{field: new_en, "updated_at": timezone.now()}
        )
        if ro is not None:
            values = {field: new_ro}
            if ro_was_current:
                values["source_hash"] = section_source_hash(section)
            LessonSectionTranslation.objects.filter(pk=ro.pk).update(**values)
        transaction.on_commit(partial(_enqueue_chunk_reindex, section.lesson_id))
        return True

    def _article(self, entry) -> bool:
        field = entry["field"]
        article = Article.objects.filter(slug=entry["slug"]).first()
        if article is None:
            raise Mismatch("guide not found")
        ro = ArticleTranslation.objects.filter(article=article, language=LANG).first()
        new_en = replace_all(getattr(article, field), entry["en"])
        new_ro = replace_all(getattr(ro, field), entry["ro"]) if ro else None
        if new_en == getattr(article, field) and (ro is None or new_ro == getattr(ro, field)):
            return False
        ro_was_current = ro is not None and ro.source_hash == article_hash(article)
        setattr(article, field, new_en)
        if self.dry_run:
            return True
        Article.objects.filter(pk=article.pk).update(
            **{field: new_en, "updated_at": timezone.now()}
        )
        if ro is not None:
            values = {field: new_ro}
            if ro_was_current:
                values["source_hash"] = article_hash(article)
            ArticleTranslation.objects.filter(pk=ro.pk).update(**values)
        return True

    def _remove_answer_hints(self) -> int:
        n = 0
        sections = LessonSection.objects.filter(content_type="exercise", exercise_type="numeric")
        for section in sections.order_by("lesson_id", "order"):
            ro = LessonSectionTranslation.objects.filter(section=section, language=LANG).first()
            ro_data = ro.exercise_data if ro else None
            if not (hint_gives_answer(section.exercise_data) or hint_gives_answer(ro_data)):
                continue
            n += self._save_section(
                section,
                ro,
                "exercise_data",
                without_hint(section.exercise_data),
                without_hint(ro_data) if isinstance(ro_data, dict) else ro_data,
            )
        return n

    def _repair_pound_signs(self) -> int:
        n = 0
        for exercise in Exercise.objects.all():
            fixed = {
                f: fix_pound(getattr(exercise, f))
                for f in ("question", "exercise_data", "correct_answer")
            }
            if all(fixed[f] == getattr(exercise, f) for f in fixed):
                continue
            n += 1
            if not self.dry_run:
                Exercise.objects.filter(pk=exercise.pk).update(**fixed)
        return n
