"""Which lessons are readable without an account at /learn/<slug>.

A lesson is public when an editor flagged it (`Lesson.is_public`) or when it is the first
lesson of an active course — every course gets one free sample page for search and a taste
before signup. The rest of each course stays behind login.

"First" is the lowest id in the course: lessons have no order field, and the app walks a
course in id order (`views._next_lesson_title`, the personalized-path index). A first lesson
with no published prose is skipped rather than replaced by the second one, so a course's
sample page never moves to a different URL when content is edited.

Computed at query time on purpose: making these public through the flag would need a data
write in production, and a new course would then need someone to remember to flag it.
"""

from django.db.models import Min, Q

from education.models import Lesson, LessonSection

# Lessons whose subject is UK rules (income tax, National Insurance, ISAs, HMRC). Their
# translation reads as advice for Romania, so the public page exists in English only. The
# in-app lesson is unaffected. frontend moneyQuiz.ts and SavingsGoalPage.tsx link around them.
HIDDEN_PUBLIC_SLUGS = {
    "ro": (
        "why-we-pay-taxes-and-where-it-goes",
        "how-to-read-your-payslip",
        "income-tax-tax-free-allowances",
        "national-insurance-other-deductions",
        "where-to-keep-your-emergency-fund",
        "short-term-vs-long-term-goals",
        "managing-rental-expenses",
    ),
}


def first_lesson_ids():
    """Subquery: the first lesson of every active course."""
    return (
        Lesson.objects.filter(course__is_active=True)
        .values("course_id")
        .annotate(first_id=Min("id"))
        .values("first_id")
    )


def _lessons_with_prose():
    return (
        LessonSection.objects.filter(content_type="text", is_published=True)
        .exclude(text_content__isnull=True)
        .exclude(text_content="")
        .values("lesson_id")
    )


def public_lessons(queryset=None):
    """Restrict a Lesson queryset to the publicly readable ones."""
    if queryset is None:
        queryset = Lesson.objects.all()
    return queryset.filter(
        Q(is_public=True) | (Q(pk__in=first_lesson_ids()) & Q(pk__in=_lessons_with_prose()))
    ).exclude(slug="")
