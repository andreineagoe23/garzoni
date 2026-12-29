# education/views.py
from rest_framework import viewsets, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.decorators import action, api_view, permission_classes
from django.apps import apps
from django.core.cache import cache
from django.utils import timezone
from django.db import transaction
from django.db.models import Count, F, Prefetch, Q, Sum
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from collections import defaultdict
import json
import logging
import stripe
from django.conf import settings
from finance.utils import record_funnel_event
from core.messages_ro import to_romanian
from core.request_platform import resolve_request_platform
from authentication.services.profile import invalidate_profile_cache

from education.services.checkpoint_quizzes import ensure_checkpoint_quizzes_for_lesson
from education.services.activity import record_activity
from education import progress as progress_calc
from education.services.ai_tutor import (
    generate_feedback as ai_generate_feedback,
    generate_hint as ai_generate_hint,
    generate_path_recommendations,
)

from education.models import (
    Path,
    Course,
    CourseTranslation,
    Lesson,
    LessonSection,
    Quiz,
    UserProgress,
    QuizCompletion,
    Exercise,
    ExerciseCompletion,
    UserExerciseProgress,
    Question,
    Mastery,
    MasterySnapshot,
)
from education.serializers import (
    quiz_translation_is_usable,
    PathSerializer,
    PathListSerializer,
    CourseSerializer,
    LessonSerializer,
    LessonSectionSerializer,
    LessonSectionWriteSerializer,
    QuizSerializer,
    UserProgressSerializer,
    ExerciseSerializer,
)
from education.permissions import IsStaffOrSuperuser
from education.utils import (
    DEFAULT_LANGUAGE,
    get_request_language,
    log_admin_action,
    resolve_path_access_tier,
)
from education.exercise_visibility import (
    apply_learner_exercise_filters,
    learner_can_access_exercise,
)
from authentication.models import UserProfile
from authentication.entitlements import (
    allowed_plan_tiers,
    get_entitlements_for_user,
    get_user_plan,
    plan_allows,
)
from onboarding.answers import answer_values, primary_answer
from onboarding.i18n import goal_label
from onboarding.models import QuestionnaireProgress
from gamification.models import MissionCompletion
from gamification.services.missions import (
    current_cycle_completions,
    current_mission_deltas,
    touch_assigned_completions,
)
from gamification.services.rewards import (
    COINS_COURSE_COMPLETE,
    COINS_LESSON_FIRST_COMPLETION,
    COINS_PATH_COMPLETE,
    COINS_QUIZ_PASS,
    COINS_SECTION_FIRST_COMPLETION,
    XP_COURSE_COMPLETE,
    XP_EXERCISE_ATTEMPT_CAP,
    XP_FIRST_LESSON_EVER_BONUS,
    XP_LESSON_FIRST_COMPLETION,
    XP_PATH_COMPLETE,
    XP_QUIZ_FIRST_COMPLETION_BONUS,
    XP_QUIZ_PASS,
    XP_SECTION_FIRST_COMPLETION,
    grant_reward,
)

logger = logging.getLogger(__name__)


def _catalog_request_force_learner(request) -> bool:
    """True when client asks for the same exercise catalog rules as learners (e.g. mobile/web practice)."""
    v = request.query_params.get("as_learner")
    if v is None:
        return False
    return str(v).strip().lower() in ("1", "true", "yes", "on")


def _user_is_staff(user) -> bool:
    return bool(getattr(user, "is_staff", False) or getattr(user, "is_superuser", False))


def _allowed_path_ids(user):
    if _user_is_staff(user):
        return Path.objects.values_list("id", flat=True)
    plan = get_user_plan(user)
    allowed_tiers = allowed_plan_tiers(plan)
    return [
        path.id
        for path in Path.objects.all().only("id", "title", "access_tier")
        if resolve_path_access_tier(path) in allowed_tiers
    ]


def _user_can_access_path(user, path: Path) -> bool:
    if _user_is_staff(user):
        return True
    plan = get_user_plan(user)
    return plan_allows(plan, resolve_path_access_tier(path))


def _path_access_denied_response(path: Path):
    return Response(
        {
            "error": "Upgrade required to access this learning path.",
            "required_plan": path.access_tier,
        },
        status=403,
    )


# Fields to load for Exercise when DB may lack version/is_published (use .only() to avoid selecting them)
EXERCISE_SAFE_FIELDS = [
    "id",
    "type",
    "question",
    "exercise_data",
    "correct_answer",
    "category",
    "difficulty",
    "misconception_tags",
    "error_patterns",
    "created_at",
    "is_published",
]


def _resolve_exercise_submit_section(request, exercise: Exercise):
    """
    Optional section_id ties a catalog exercise completion to a lesson section.
    Returns LessonSection or None; raises ValueError on invalid client input.
    """
    raw = request.data.get("section_id")
    if raw is None or raw == "":
        return None
    try:
        section_pk = int(raw)
    except (TypeError, ValueError) as exc:
        raise ValueError("Invalid section_id") from exc

    section = (
        LessonSection.objects.select_related("lesson", "lesson__course", "lesson__course__path")
        .filter(pk=section_pk)
        .first()
    )
    if not section:
        raise ValueError("Section not found")
    user = request.user
    if not section.is_published and not _user_is_staff(user):
        raise ValueError("Section not available")
    course = getattr(section.lesson, "course", None)
    path = getattr(course, "path", None) if course else None
    if path and not _user_can_access_path(user, path):
        raise ValueError("Section not available for this account")

    if section.content_type != "exercise":
        raise ValueError("Section is not an exercise section")

    data = section.exercise_data if isinstance(section.exercise_data, dict) else {}
    linked = None
    for key in ("catalog_exercise_id", "exercise_id", "exerciseId", "linkedExerciseId"):
        v = data.get(key)
        if v is None:
            continue
        try:
            linked = int(v)
        except (TypeError, ValueError):
            continue
        break
    if linked is not None and linked != exercise.id:
        raise ValueError("section_id does not match this exercise")

    return section


class PathViewSet(viewsets.ModelViewSet):
    """ViewSet to manage paths, including listing and retrieving paths."""

    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        # Catalog content is shared platform-wide: only staff may mutate it.
        # Writable serializer fields like `access_tier` gate the paywall, so an
        # unrestricted PATCH would let any user unlock premium paths for everyone.
        if getattr(self, "action", None) in {"create", "update", "partial_update", "destroy"}:
            return [IsAuthenticated(), IsStaffOrSuperuser()]
        return [IsAuthenticated()]

    def get_queryset(self):
        if self.action == "list":
            user = self.request.user
            course_qs = (
                Course.objects.annotate(
                    lesson_count=Count("lessons"),
                    total_sections=Count(
                        "lessons__sections",
                        filter=Q(lessons__sections__is_published=True),
                    ),
                )
                .prefetch_related("translations")
                .order_by("order")
            )
            if getattr(user, "is_authenticated", False):
                course_qs = course_qs.prefetch_related(
                    Prefetch(
                        "progress_courses",
                        queryset=UserProgress.objects.filter(user=user).prefetch_related(
                            "completed_lessons",
                            "completed_sections",
                        ),
                    ),
                )
            return Path.objects.prefetch_related(
                "translations",
                Prefetch("courses", queryset=course_qs),
            ).order_by("sort_order", "id")
        return Path.objects.prefetch_related("translations").order_by("sort_order", "id")

    def get_serializer_class(self):
        if self.action == "list":
            return PathListSerializer
        return PathSerializer

    def list(self, request, *args, **kwargs):
        """Handle GET requests to list all paths (lightweight list)."""
        return super().list(request, *args, **kwargs)


class CourseViewSet(viewsets.ModelViewSet):
    """ViewSet to manage courses, including listing, retrieving, and updating course data."""

    queryset = Course.objects.select_related("path").prefetch_related(
        "translations",
        "path__translations",
        "lessons__translations",
        "lessons__sections__translations",
    )
    serializer_class = CourseSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        # Shared catalog content — restrict create/update/delete to staff.
        if getattr(self, "action", None) in {"create", "update", "partial_update", "destroy"}:
            return [IsAuthenticated(), IsStaffOrSuperuser()]
        return [IsAuthenticated()]

    def get_queryset(self):
        """Filter courses by path if path_id is provided."""
        queryset = Course.objects.select_related("path").prefetch_related(
            "translations",
            "path__translations",
            "lessons__translations",
            "lessons__sections__translations",
        )
        if not _user_is_staff(self.request.user):
            queryset = queryset.filter(path_id__in=_allowed_path_ids(self.request.user))
        path_id = self.request.query_params.get("path", None)
        if path_id:
            queryset = queryset.filter(path_id=path_id)
        return queryset.order_by("order")

    def list(self, request, *args, **kwargs):
        path_id = request.query_params.get("path")
        if path_id:
            path = Path.objects.filter(id=path_id).first()
            if path and not _user_can_access_path(request.user, path):
                return _path_access_denied_response(path)
        return super().list(request, *args, **kwargs)

    def retrieve(self, request, *args, **kwargs):
        instance = (
            Course.objects.select_related("path")
            .prefetch_related(
                "translations",
                "path__translations",
                "lessons__translations",
                "lessons__sections__translations",
            )
            .filter(pk=kwargs.get("pk"))
            .first()
        )
        if not instance:
            return Response({"error": "Course not found."}, status=404)
        if instance.path and not _user_can_access_path(request.user, instance.path):
            return _path_access_denied_response(instance.path)
        serializer = self.get_serializer(instance)
        return Response(serializer.data)


class LessonViewSet(viewsets.ModelViewSet):
    """ViewSet to manage lessons, including tracking progress and marking sections as complete."""

    queryset = Lesson.objects.all()
    serializer_class = LessonSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        admin_actions = {
            "create",
            "update",
            "partial_update",
            "destroy",
            "add_section",
            "update_section",
            "reorder_sections",
        }

        if getattr(self, "action", None) in admin_actions:
            permissions = [IsAuthenticated, IsStaffOrSuperuser]
        else:
            permissions = [IsAuthenticated]

        return [permission() for permission in permissions]

    def get_queryset(self):
        queryset = super().get_queryset()
        if _user_is_staff(self.request.user):
            return queryset
        return queryset.filter(course__path_id__in=_allowed_path_ids(self.request.user))

    @action(detail=True, methods=["post"])
    def complete_section(self, request, pk=None):
        """Mark a specific section of a lesson as completed."""
        lesson = self.get_object()
        section_id = request.data.get("section_id")
        try:
            section = LessonSection.objects.get(id=section_id)
            if section.lesson_id != lesson.id:
                return Response({"error": "Section not found"}, status=400)
            if not section.is_published and not (
                request.user.is_staff or request.user.is_superuser
            ):
                return Response({"error": "Section not available."}, status=403)
            _complete_section_for_user(request.user, section, request=request)
            invalidate_profile_cache(request.user)
            return Response({"message": "Section completed!"})
        except LessonSection.DoesNotExist:
            return Response({"error": "Section not found"}, status=400)

    @action(detail=False, methods=["get"], permission_classes=[IsAuthenticated])
    def with_progress(self, request):
        """Retrieve lessons with progress information for a specific course."""
        course_id = request.query_params.get("course", None)
        if not course_id:
            return Response({"error": "Course ID is required."}, status=400)
        try:
            course = Course.objects.select_related("path").get(id=course_id)
        except Course.DoesNotExist:
            return Response({"error": "Course not found."}, status=404)
        if course.path and not _user_can_access_path(request.user, course.path):
            return _path_access_denied_response(course.path)

        include_unpublished = request.query_params.get("include_unpublished") == "true" and (
            request.user.is_staff or request.user.is_superuser
        )

        try:
            user_progress = UserProgress.objects.get(user=request.user, course_id=course_id)
            completed_lesson_ids = list(
                user_progress.completed_lessons.values_list("id", flat=True)
            )
            completed_sections = list(user_progress.completed_sections.values_list("id", flat=True))
        except UserProgress.DoesNotExist:
            completed_lesson_ids = []
            completed_sections = []

        section_queryset = LessonSection.objects.prefetch_related("translations")
        if not include_unpublished:
            section_queryset = section_queryset.filter(is_published=True)

        lessons = (
            self.get_queryset()
            .filter(course_id=course_id)
            .prefetch_related(
                Prefetch("sections", queryset=section_queryset.order_by("order")),
                "translations",
            )
        )
        completed_section_ids = set(completed_sections)
        serializer = self.get_serializer(
            lessons,
            many=True,
            context={
                "completed_lesson_ids": completed_lesson_ids,
                "completed_section_ids": completed_section_ids,
                "request": request,
            },
        )
        lesson_data = serializer.data

        for lesson in lesson_data:
            total = len(lesson["sections"])
            completed = sum(1 for s in lesson["sections"] if s["id"] in completed_section_ids)
            lesson["total_sections"] = total
            lesson["completed_sections"] = completed
            lesson["progress"] = f"{(completed / total * 100) if total > 0 else 0}%"

        return Response(lesson_data)

    @action(detail=True, methods=["post"], url_path="sections/reorder")
    def reorder_sections(self, request, pk=None):
        lesson = self.get_object()
        new_order = request.data.get("order", [])

        if not isinstance(new_order, list):
            return Response({"error": "Order must be a list"}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            for index, section_id in enumerate(new_order, start=1):
                LessonSection.objects.filter(id=section_id, lesson=lesson).update(
                    order=index, updated_by=request.user
                )

        ordered_sections = lesson.sections.order_by("order")

        log_admin_action(
            user=request.user,
            action="reordered_sections",
            target_type="Lesson",
            target_id=lesson.id,
            metadata={"order": new_order},
        )

        return Response(
            {
                "sections": LessonSectionSerializer(
                    ordered_sections, many=True, context={"request": request}
                ).data
            }
        )

    @action(detail=True, methods=["post"], url_path="sections")
    def add_section(self, request, pk=None):
        lesson = self.get_object()
        data = request.data.copy()
        order = data.get("order")

        if order is None:
            order = lesson.sections.count() + 1

        data["order"] = order
        serializer = LessonSectionWriteSerializer(data=data)
        serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            LessonSection.objects.filter(lesson=lesson, order__gte=order).update(
                order=F("order") + 1
            )
            section = serializer.save(lesson=lesson, updated_by=request.user)

        log_admin_action(
            user=request.user,
            action="created_section",
            target_type="LessonSection",
            target_id=section.id,
            metadata={"lesson_id": lesson.id},
        )

        return Response(
            LessonSectionSerializer(section, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(
        detail=True,
        methods=["patch", "delete"],
        url_path="sections/(?P<section_id>\\d+)",
    )
    def update_section(self, request, pk=None, section_id=None):
        lesson = self.get_object()

        try:
            section = lesson.sections.get(id=section_id)
        except LessonSection.DoesNotExist:
            return Response({"error": "Section not found"}, status=status.HTTP_404_NOT_FOUND)

        # Handle section deletion on the same endpoint to avoid router collisions
        if request.method == "DELETE":
            section_order = section.order
            section_id_value = section.id
            section.delete()

            LessonSection.objects.filter(lesson=lesson, order__gt=section_order).update(
                order=F("order") - 1
            )

            log_admin_action(
                user=request.user,
                action="deleted_section",
                target_type="LessonSection",
                target_id=section_id_value,
                metadata={"lesson_id": lesson.id},
            )

            return Response(status=status.HTTP_204_NO_CONTENT)

        serializer = LessonSectionWriteSerializer(section, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)

        desired_order = serializer.validated_data.get("order")

        with transaction.atomic():
            if desired_order is not None and desired_order != section.order:
                LessonSection.objects.filter(lesson=lesson, order__gte=desired_order).exclude(
                    id=section.id
                ).update(order=F("order") + 1)

            section = serializer.save(updated_by=request.user)

        log_admin_action(
            user=request.user,
            action="updated_section",
            target_type="LessonSection",
            target_id=section.id,
            metadata={"lesson_id": lesson.id},
        )

        return Response(LessonSectionSerializer(section, context={"request": request}).data)

    @action(detail=False, methods=["post"], permission_classes=[IsAuthenticated])
    def complete(self, request):
        """Mark a lesson as completed using the shared completion flow."""
        lesson_id = request.data.get("lesson_id")

        try:
            lesson = Lesson.objects.get(id=lesson_id)
            if lesson.course and lesson.course.path:
                if not _user_can_access_path(request.user, lesson.course.path):
                    return _path_access_denied_response(lesson.course.path)
            _, completion_meta = _complete_lesson_for_user(request.user, lesson, request=request)
            invalidate_profile_cache(request.user)
            cache.delete(f"progress_summary_{request.user.id}")
            return Response(
                {"message": "Lesson completed!", **completion_meta},
                status=status.HTTP_200_OK,
            )
        except Lesson.DoesNotExist:
            return Response({"error": "Lesson not found."}, status=status.HTTP_404_NOT_FOUND)


class QuizViewSet(viewsets.ModelViewSet):
    """ViewSet to manage quizzes, including retrieving and completing quizzes."""

    queryset = Quiz.objects.prefetch_related("translations")
    serializer_class = QuizSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        # `correct_answer` is a writable serializer field; only staff may create,
        # edit, or delete quizzes so learners can't rewrite the shared answer key.
        # Custom actions (checkpoint, complete) stay IsAuthenticated (not in this set).
        if getattr(self, "action", None) in {"create", "update", "partial_update", "destroy"}:
            return [IsAuthenticated(), IsStaffOrSuperuser()]
        return [IsAuthenticated()]

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        course_id = self.request.query_params.get("course")
        user = getattr(self.request, "user", None)
        if course_id and user and user.is_authenticated:
            ctx["quiz_completed_ids"] = frozenset(
                QuizCompletion.objects.filter(user=user, quiz__course_id=course_id).values_list(
                    "quiz_id", flat=True
                )
            )
        else:
            ctx["quiz_completed_ids"] = frozenset()
        return ctx

    def get_queryset(self):
        """Retrieve quizzes for a specific course."""
        course_id = self.request.query_params.get("course")
        if not course_id:
            return Quiz.objects.none()

        quizzes = Quiz.objects.filter(
            course_id=course_id,
            source_lesson_section__isnull=True,
        ).prefetch_related("translations")
        return quizzes

    def list(self, request, *args, **kwargs):
        course_id = request.query_params.get("course")
        if not course_id:
            return Response([], status=status.HTTP_200_OK)
        course = Course.objects.select_related("path").filter(id=course_id).first()
        if not course:
            return Response({"error": "Course not found."}, status=404)
        if course.path and not _user_can_access_path(request.user, course.path):
            return _path_access_denied_response(course.path)
        return super().list(request, *args, **kwargs)

    @action(
        detail=False, methods=["get"], permission_classes=[IsAuthenticated], url_path="checkpoint"
    )
    def checkpoint(self, request):
        """
        Lesson checkpoint: up to 3 multiple-choice questions materialized from the lesson's
        own exercise sections (Duolingo-style). Empty when the lesson has no suitable MC sections.
        """
        lesson_id = request.query_params.get("lesson")
        if not lesson_id:
            return Response({"error": "lesson is required"}, status=status.HTTP_400_BAD_REQUEST)
        try:
            lesson_id_int = int(lesson_id)
        except (TypeError, ValueError):
            return Response(
                {"error": "lesson must be an integer"}, status=status.HTTP_400_BAD_REQUEST
            )

        lesson = (
            Lesson.objects.select_related("course", "course__path").filter(pk=lesson_id_int).first()
        )
        if not lesson:
            return Response({"error": "Lesson not found."}, status=status.HTTP_404_NOT_FOUND)
        course = lesson.course
        if course and course.path and not _user_can_access_path(request.user, course.path):
            return _path_access_denied_response(course.path)

        ensure_checkpoint_quizzes_for_lesson(lesson)
        qs = (
            Quiz.objects.filter(lesson=lesson, source_lesson_section__isnull=False)
            # A checkpoint is a materialized copy of a multiple-choice section.
            # When a section is later converted to another exercise type nothing
            # revisits its Quiz row, so the lesson would show (say) a numeric
            # input and the checkpoint modal would then ask the multiple-choice
            # question the lesson no longer contains. Filtered rather than
            # deleted: deleting cascades the learner's QuizCompletion rows.
            .filter(source_lesson_section__exercise_type="multiple-choice")
            .select_related("course", "source_lesson_section")
            .prefetch_related("translations")
            .order_by("source_lesson_section__order")
        )
        completed_ids = frozenset(
            QuizCompletion.objects.filter(user=request.user, quiz__in=qs).values_list(
                "quiz_id", flat=True
            )
        )
        ctx = {**self.get_serializer_context(), "quiz_completed_ids": completed_ids}
        return Response(QuizSerializer(qs, many=True, context=ctx).data)

    @action(detail=False, methods=["post"], permission_classes=[IsAuthenticated])
    def complete(self, request):
        """Mark a quiz as completed and reward the user if the answer is correct."""
        quiz_id = request.data.get("quiz_id")
        selected_answer = request.data.get("selected_answer")

        try:
            quiz = Quiz.objects.get(id=quiz_id)
            if quiz.course and quiz.course.path:
                if not _user_can_access_path(request.user, quiz.course.path):
                    return _path_access_denied_response(quiz.course.path)
            # The learner picks from the wording they were shown, so a translated quiz
            # is answered with the translated option.
            accepted = {quiz.correct_answer} | {
                tr.correct_answer
                for tr in quiz.translations.all()
                if quiz_translation_is_usable(quiz, tr)
            }
            romanian = get_request_language(request) == "ro"
            if selected_answer in accepted:
                _qc, created_quiz = QuizCompletion.objects.get_or_create(
                    user=request.user, quiz=quiz
                )
                if not created_quiz:
                    return Response(
                        {
                            "message": (
                                "Ai terminat deja acest quiz."
                                if romanian
                                else "Quiz already completed."
                            ),
                            "correct": True,
                            "already_completed": True,
                            "earned_money": 0,
                            "earned_points": 0,
                        },
                        status=status.HTTP_200_OK,
                    )
                mastery = _get_or_create_mastery(
                    request.user,
                    getattr(quiz.course, "title", None) or "Quiz",
                    course=quiz.course,
                )
                mastery.proficiency = min(100, mastery.proficiency + 12)
                mastery.due_at = timezone.now() + timedelta(
                    days=_mastery_interval_days(mastery.proficiency)
                )
                mastery.save(update_fields=["proficiency", "due_at", "last_reviewed"])
                total_xp = XP_QUIZ_PASS + XP_QUIZ_FIRST_COMPLETION_BONUS
                record_activity(
                    user=request.user,
                    activity_type="quiz",
                    object_id=quiz.id,
                    course=quiz.course,
                )
                grant_reward(
                    request.user,
                    f"quiz_first_pass:{request.user.id}:{quiz.id}",
                    points=total_xp,
                    coins=COINS_QUIZ_PASS,
                    bump_streak="profile",
                )
                invalidate_profile_cache(request.user)

                logger.info(
                    "quiz_completed",
                    extra={
                        "user_id": request.user.id,
                        "quiz_id": quiz.id,
                        "course_id": quiz.course_id,
                        "xp": total_xp,
                    },
                )

                return Response(
                    {
                        "message": "Quiz terminat!" if romanian else "Quiz completed!",
                        "correct": True,
                        "already_completed": False,
                        "earned_money": float(COINS_QUIZ_PASS),
                        "earned_points": total_xp,
                    },
                    status=status.HTTP_200_OK,
                )
            else:
                if quiz.course_id:
                    mastery = _get_or_create_mastery(
                        request.user,
                        getattr(quiz.course, "title", None) or "Quiz",
                        course=quiz.course,
                    )
                    mastery.proficiency = max(0, mastery.proficiency - 8)
                    mastery.due_at = timezone.now()
                    mastery.save(update_fields=["proficiency", "due_at", "last_reviewed"])
                return Response(
                    {
                        "message": (
                            "Răspuns greșit. Mai încearcă."
                            if romanian
                            else "Incorrect answer. Please try again."
                        ),
                        "correct": False,
                    },
                    status=status.HTTP_200_OK,
                )
        except Quiz.DoesNotExist:
            return Response({"error": "Quiz not found."}, status=status.HTTP_404_NOT_FOUND)


class UserProgressViewSet(viewsets.ModelViewSet):
    """ViewSet to manage user progress, including tracking lessons, courses, and paths."""

    queryset = UserProgress.objects.all()
    serializer_class = UserProgressSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        """Filter progress by the authenticated user."""
        return UserProgress.objects.filter(user=self.request.user)

    @action(detail=False, methods=["post"], url_path="complete")
    def complete(self, request):
        """Mark a lesson as completed and update the user's progress and streak."""
        lesson_id = request.data.get("lesson_id")
        if not lesson_id:
            return Response({"error": "lesson_id is required"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            lesson = Lesson.objects.get(id=lesson_id)
            course = lesson.course
            if course and course.path:
                if not _user_can_access_path(request.user, course.path):
                    return _path_access_denied_response(course.path)

            # Snapshot open mission rows before completion so the response can
            # tell clients which missions this action finished (vs. ones that
            # were already complete).
            open_before = set(
                current_cycle_completions(request.user, ["complete_lesson", "complete_path"])
                .filter(status__in=["not_started", "in_progress"])
                .values_list("mission_id", flat=True)
            )
            user_progress, completion_meta = _complete_lesson_for_user(
                request.user, lesson, request=request
            )
            invalidate_profile_cache(request.user)
            cache.delete(f"progress_summary_{request.user.id}")
            # Current-cycle mission states touched by this action, in
            # /missions/ item shape — clients merge these into cache
            # instead of polling or guessing progress.
            mission_deltas = current_mission_deltas(
                request.user, ["complete_lesson", "complete_path"]
            )
            return Response(
                {
                    "status": "Lesson completed",
                    "streak": request.user.profile.streak,
                    "missions": mission_deltas,
                    "missions_completed_now": [
                        d
                        for d in mission_deltas
                        if d["status"] == "completed" and d["id"] in open_before
                    ],
                    **completion_meta,
                },
                status=status.HTTP_200_OK,
            )

        except Lesson.DoesNotExist:
            return Response({"error": "Lesson not found"}, status=status.HTTP_404_NOT_FOUND)

    @action(detail=False, methods=["get"])
    def progress_summary(self, request):
        """Retrieve a summary of the user's progress across all courses and paths.
        Progress is section-based: percent = (completed_sections / total_sections_in_course) * 100.
        Includes all courses in allowed paths (0%% for not started) so overall progress is meaningful.
        """
        user = request.user
        _cache_key = f"progress_summary_{user.id}"
        _cached = cache.get(_cache_key)
        if _cached is not None:
            return Response(_localize_resume(_cached, request))

        allowed_ids = list(_allowed_path_ids(user))
        if not allowed_ids:
            progress_data = []
        else:
            courses = (
                Course.objects.filter(path_id__in=allowed_ids)
                .select_related("path")
                .order_by("path__sort_order", "path_id", "order", "id")
            )
            course_ids = list(courses.values_list("id", flat=True))
            section_counts = progress_calc.published_section_totals(course_ids)
            lesson_counts = dict(
                Lesson.objects.filter(course_id__in=course_ids)
                .values("course_id")
                .annotate(c=Count("id"))
                .values_list("course_id", "c")
            )
            progress_by_course = {
                p.course_id: p
                for p in UserProgress.objects.filter(
                    user=user, course_id__in=course_ids
                ).prefetch_related("completed_sections", "completed_lessons")
            }

            progress_data = []
            total_completed_sections = 0
            total_sections_all = 0
            total_completed_lessons = 0
            total_lessons_all = 0
            for course in courses:
                total_sections = section_counts.get(course.id, 0)
                total_lessons = lesson_counts.get(course.id, 0)
                progress = progress_by_course.get(course.id)
                # Iterate the prefetched M2M (not .filter().count()) so this stays
                # one query for all courses. Section-based, published-only — the
                # single source of truth shared with PersonalizedPathView.
                completed_sections = progress_calc.completed_published_section_count(progress)
                completed_lessons = len(progress.completed_lessons.all()) if progress else 0
                percent_complete = progress_calc.course_percent(completed_sections, total_sections)
                total_completed_sections += completed_sections
                total_sections_all += total_sections
                total_completed_lessons += completed_lessons
                total_lessons_all += total_lessons
                progress_data.append(
                    {
                        "path": course.path.title if course.path else None,
                        "path_id": course.path_id,
                        "course": course.title,
                        "course_id": course.id,
                        "percent_complete": percent_complete,
                        "completed_sections": completed_sections,
                        "total_sections": total_sections,
                        "completed_lessons": completed_lessons,
                        "total_lessons": total_lessons,
                    }
                )

        # Global totals across ALL published content (not gated by plan).
        global_total_sections = LessonSection.objects.filter(
            lesson__course__isnull=False, is_published=True
        ).count()
        global_total_lessons = Lesson.objects.filter(course__isnull=False).count()

        # Resume: last place in the flow (most recently updated flow position)
        resume = None
        last_flow = (
            UserProgress.objects.filter(user=user)
            .exclude(flow_current_index=0)
            .select_related("course", "course__path")
            .order_by("-flow_updated_at")
            .first()
        )
        if not last_flow and progress_data:
            # No flow progress yet; use any course with most recent update
            last_flow = (
                UserProgress.objects.filter(user=user)
                .select_related("course", "course__path")
                .order_by("-flow_updated_at")
                .first()
            )
        if last_flow:
            resume = {
                "course_id": last_flow.course_id,
                "course_title": last_flow.course.title,
                "flow_current_index": getattr(last_flow, "flow_current_index", 0) or 0,
                "path_id": last_flow.course.path_id,
            }

        # Start here: first course of first path the user can access (for "Browse topics" with no resume)
        start_here = None
        if allowed_ids:
            first_path = (
                Path.objects.filter(id__in=allowed_ids)
                .order_by("sort_order", "id")
                .values_list("id", flat=True)
                .first()
            )
            if first_path:
                first_course = (
                    Course.objects.filter(path_id=first_path)
                    .order_by("order", "id")
                    .values_list("id", flat=True)
                    .first()
                )
                if first_course:
                    start_here = {"path_id": first_path, "course_id": first_course}

        # First-week checklist signals (UX Phase 2, plan §2.5): activation
        # timestamp + a cheap "used any tool" flag from the funnel log.
        first_lesson_at = getattr(getattr(user, "profile", None), "first_lesson_at", None)
        try:
            from finance.models import FunnelEvent

            has_used_tool = FunnelEvent.objects.filter(
                user=user, event_type__in=("tool_open", "tool_opened")
            ).exists()
        except Exception:
            has_used_tool = False

        _payload = {
            "overall_progress": (
                sum(d["percent_complete"] for d in progress_data) / len(progress_data)
                if progress_data
                else 0
            ),
            "completed_sections": total_completed_sections if progress_data else 0,
            "total_sections": global_total_sections,
            "completed_lessons": total_completed_lessons if progress_data else 0,
            "total_lessons": global_total_lessons,
            "paths": progress_data,
            "resume": resume,
            "start_here": start_here,
            "first_lesson_at": first_lesson_at.isoformat() if first_lesson_at else None,
            "has_used_tool": has_used_tool,
        }
        cache.set(_cache_key, _payload, 60)
        return Response(_localize_resume(_payload, request))

    @action(detail=False, methods=["post"], url_path="complete_section")
    def complete_section(self, request):
        """Mark a specific section of a lesson as completed."""
        section_id = request.data.get("section_id")
        user = request.user
        try:
            section = LessonSection.objects.get(id=section_id)
            if not section.is_published and not (user.is_staff or user.is_superuser):
                return Response({"error": "Section not available."}, status=403)
            if section.lesson and section.lesson.course and section.lesson.course.path:
                if not _user_can_access_path(user, section.lesson.course.path):
                    return _path_access_denied_response(section.lesson.course.path)
            open_before = set(
                current_cycle_completions(user, ["complete_lesson", "complete_path"])
                .filter(status__in=["not_started", "in_progress"])
                .values_list("mission_id", flat=True)
            )
            _, _, lesson_meta = _complete_section_for_user(user, section, request=request)
            invalidate_profile_cache(user)
            cache.delete(f"progress_summary_{user.id}")
            payload = {"status": "Section completed", "lesson_completed": lesson_meta is not None}
            if lesson_meta is not None:
                mission_deltas = current_mission_deltas(user, ["complete_lesson", "complete_path"])
                payload.update(
                    lesson_id=section.lesson_id,
                    streak=user.profile.streak,
                    missions=mission_deltas,
                    missions_completed_now=[
                        d
                        for d in mission_deltas
                        if d["status"] == "completed" and d["id"] in open_before
                    ],
                    **lesson_meta,
                )
            return Response(payload)
        except LessonSection.DoesNotExist:
            return Response({"error": "Invalid section"}, status=400)

    @action(detail=False, methods=["post"], url_path="complete_course")
    def complete_course(self, request):
        """Mark every published section of a course complete (flow Finish).

        Idempotent. Closes the resume-gap: finishing the flow lands the learner
        at 100% even if earlier steps were skipped before the saved index.
        """
        course_id = request.data.get("course_id") or request.data.get("course")
        if not course_id:
            return Response({"error": "course_id is required"}, status=status.HTTP_400_BAD_REQUEST)
        try:
            course = Course.objects.select_related("path").get(id=course_id)
        except Course.DoesNotExist:
            return Response({"error": "Course not found."}, status=404)
        if course.path and not _user_can_access_path(request.user, course.path):
            return _path_access_denied_response(course.path)
        _complete_course_for_user(request.user, course)
        invalidate_profile_cache(request.user)
        cache.delete(f"progress_summary_{request.user.id}")
        return Response({"status": "Course completed"})

    @action(detail=False, methods=["get", "post"], url_path="flow_state")
    def flow_state(self, request):
        """
        Persist / fetch the current index for the immersive course flow.

        GET  /api/userprogress/flow_state/?course=<course_id>
        POST /api/userprogress/flow_state/ { course: <course_id>, current_index: <int> }
        """
        course_id = (
            request.query_params.get("course")
            if request.method == "GET"
            else request.data.get("course")
        )
        if not course_id:
            return Response({"error": "course is required"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            course_id = int(course_id)
        except (TypeError, ValueError):
            return Response(
                {"error": "course must be an integer"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        course = Course.objects.select_related("path").filter(id=course_id).first()
        if not course:
            return Response({"error": "Course not found."}, status=404)
        if course.path and not _user_can_access_path(request.user, course.path):
            return _path_access_denied_response(course.path)

        progress, _ = UserProgress.objects.get_or_create(user=request.user, course_id=course_id)

        if request.method == "GET":
            return Response(
                {
                    "course": course_id,
                    "current_index": int(getattr(progress, "flow_current_index", 0) or 0),
                    "updated_at": (
                        progress.flow_updated_at.isoformat()
                        if getattr(progress, "flow_updated_at", None)
                        else None
                    ),
                }
            )

        current_index = request.data.get("current_index", 0)
        try:
            current_index = int(current_index)
        except (TypeError, ValueError):
            return Response(
                {"error": "current_index must be an integer"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if current_index < 0:
            return Response(
                {"error": "current_index must be >= 0"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        progress.flow_current_index = current_index
        progress.save(update_fields=["flow_current_index", "flow_updated_at"])

        return Response(
            {
                "course": course_id,
                "current_index": int(progress.flow_current_index or 0),
                "updated_at": (
                    progress.flow_updated_at.isoformat() if progress.flow_updated_at else None
                ),
            }
        )


def _safe_decimal(value):
    """Convert numeric-like strings to Decimal while handling percentages."""
    if value is None:
        return None
    try:
        if isinstance(value, (int, float)):
            return Decimal(str(value))
        string_value = str(value).strip()
        if not string_value:
            return None
        if string_value.endswith("%"):
            number = string_value.rstrip("%")
            return Decimal(number) / Decimal("100")
        return Decimal(string_value)
    except (InvalidOperation, ValueError):
        return None


COURSE_SKILL_ALIASES = {
    "crypto": "cryptocurrency",
    "cryptocurrency": "cryptocurrency",
    "financial mindset": "financial planning",
    "financial planning": "financial planning",
}


def _canonical_skill_key(value: str | None) -> str:
    key = _normalize_skill_key(value or "")
    return COURSE_SKILL_ALIASES.get(key, key)


def _course_skill_keys(course: Course | None) -> set[str]:
    if not course:
        return set()
    keys = {_canonical_skill_key(course.title)}
    try:
        if course.path and course.path.title:
            keys.add(_canonical_skill_key(course.path.title))
    except Exception:
        logger.warning(
            "course_skill_keys path lookup failed for course_id=%s", course.id, exc_info=True
        )
    return {key for key in keys if key}


def _resolve_course_for_skill(skill: str | None) -> Course | None:
    key = _canonical_skill_key(skill)
    if not key:
        return None
    courses = (
        Course.objects.select_related("path")
        .filter(is_active=True)
        .order_by("path__sort_order", "order", "id")
    )
    for course in courses:
        if key in _course_skill_keys(course):
            return course
    return None


def _section_catalog_exercise_ids(section: LessonSection) -> set[int]:
    data = section.exercise_data if isinstance(section.exercise_data, dict) else {}
    ids = set()
    for key in ("catalog_exercise_id", "exercise_id", "exerciseId", "linkedExerciseId"):
        raw = data.get(key)
        try:
            value = int(raw)
        except (TypeError, ValueError):
            continue
        if value > 0:
            ids.add(value)
    return ids


def _resolve_course_for_exercise(exercise: Exercise) -> Course | None:
    for section in LessonSection.objects.select_related("lesson__course").filter(is_published=True):
        if exercise.id in _section_catalog_exercise_ids(section):
            return section.lesson.course
    return _resolve_course_for_skill(getattr(exercise, "category", None))


def _get_or_create_mastery(user, skill, course: Course | None = None):
    if course is not None:
        mastery = Mastery.objects.filter(user=user, course=course).first()
        if mastery:
            return mastery

        legacy = Mastery.objects.filter(user=user, skill=course.title, course__isnull=True).first()
        if legacy:
            legacy.course = course
            legacy.legacy = False
            legacy.save(update_fields=["course", "legacy", "last_reviewed"])
            return legacy

        mastery, _ = Mastery.objects.get_or_create(
            user=user,
            course=course,
            defaults={"skill": course.title},
        )
        return mastery

    mastery, _ = Mastery.objects.get_or_create(user=user, skill=skill)
    return mastery


def _select_skill(exercise):
    return getattr(exercise, "category", "General") or "General"


def _compute_xp_delta(is_correct, attempts, hints_used=0, confidence=None):
    base = 15 if is_correct else -5
    if is_correct and attempts == 1:
        base += 5
    base -= hints_used * 2
    if confidence == "low" and is_correct:
        base += 2
    elif confidence == "high" and not is_correct:
        base -= 2
    return base


def _mastery_level_band(proficiency: int) -> str:
    if proficiency >= 95:
        return "mastered"
    if proficiency >= 70:
        return "proficient"
    if proficiency >= 30:
        return "familiar"
    if proficiency >= 1:
        return "attempted"
    return "not_started"


def _mastery_level_label(proficiency: int) -> str:
    band = _mastery_level_band(proficiency)
    if band == "mastered":
        return "Mastered"
    if band == "proficient":
        return "Proficient"
    if band == "familiar":
        return "Familiar"
    if band == "attempted":
        return "Attempted"
    return "Not started"


def _skill_exercise_stats(user):
    """Per-skill exercise engagement for personalized weakness ranking."""
    rows = (
        UserExerciseProgress.objects.filter(user=user)
        .exclude(exercise__category="")
        .values("exercise__category")
        .annotate(
            total_attempts=Sum("attempts"),
            tracked_count=Count("id"),
            completed_count=Count("id", filter=Q(completed=True)),
        )
    )
    return {
        row["exercise__category"]: {
            "total_attempts": row["total_attempts"] or 0,
            "tracked_count": row["tracked_count"] or 0,
            "completed_count": row["completed_count"] or 0,
        }
        for row in rows
    }


def _compute_weakness_score(
    *,
    proficiency: int,
    is_due_now: bool,
    overdue_days: int | None,
    delta_7d: int | None,
    last_reviewed,
    skill: str,
    exercise_stats: dict,
    now,
) -> float:
    """Higher score = more urgent / personalized weak area for dashboard ranking."""
    score = float(100 - proficiency)

    if is_due_now:
        score += 50.0
        score += min(30.0, float(overdue_days or 0) * 5.0)

    if delta_7d is not None and delta_7d < 0:
        score += min(40.0, abs(float(delta_7d)) * 2.0)

    stats = exercise_stats.get(skill, {})
    attempts = stats.get("total_attempts", 0)
    if attempts == 0:
        score += 30.0
    elif attempts <= 2:
        score += 20.0
    elif attempts <= 5:
        score += 8.0

    if last_reviewed:
        days_since = max(0, (now - last_reviewed).days)
        if days_since >= 14 and proficiency < 40:
            score += min(15.0, days_since * 0.5)
    elif proficiency < 50:
        score += 10.0

    return round(score, 2)


def _normalize_skill_key(skill: str) -> str:
    return (skill or "").strip().lower()


def _skill_tokens(skill: str) -> set[str]:
    return {tok for tok in _normalize_skill_key(skill).replace("-", " ").split() if tok}


def _lesson_skill_tags(lesson: Lesson, section_categories: list[str] | None = None) -> set[str]:
    tags: set[str] = set()
    exercise_data = lesson.exercise_data if isinstance(lesson.exercise_data, dict) else {}
    lesson_category = exercise_data.get("category")
    if lesson_category:
        tags.add(_normalize_skill_key(str(lesson_category)))
    try:
        path_title = lesson.course.path.title if lesson.course.path else None
        if path_title:
            tags.add(_normalize_skill_key(str(path_title)))
    except Exception:
        logger.warning(
            "lesson_skill_tags path lookup failed for lesson_id=%s", lesson.id, exc_info=True
        )
    for category in section_categories or []:
        if category:
            tags.add(_normalize_skill_key(str(category)))
    return tags


def _skill_matches_lesson(
    skill: str, lesson: Lesson, section_categories: list[str] | None = None
) -> bool:
    key = _normalize_skill_key(skill)
    if not key:
        return False
    tags = _lesson_skill_tags(lesson, section_categories)
    if key in tags:
        return True
    for tag in tags:
        if key in tag or tag in key:
            return True
        key_tokens = _skill_tokens(key)
        tag_tokens = _skill_tokens(tag)
        if key_tokens and tag_tokens and key_tokens.intersection(tag_tokens):
            return True
    return False


def _quiz_skill_tags(quiz: Quiz) -> set[str]:
    tags: set[str] = set()
    if quiz.lesson_id and quiz.lesson:
        tags.update(_lesson_skill_tags(quiz.lesson))
    try:
        path_title = quiz.course.path.title if quiz.course.path else None
        if path_title:
            tags.add(_normalize_skill_key(str(path_title)))
    except Exception:
        logger.warning("quiz_skill_tags path lookup failed for quiz_id=%s", quiz.id, exc_info=True)
    return tags


def _exercise_matches_course(exercise: Exercise, course: Course | None) -> bool:
    if not course:
        return False
    return _canonical_skill_key(exercise.category) in _course_skill_keys(course)


def _build_next_step_indexes(user, masteries: list[Mastery]):
    """Batch content lookups for course-keyed next-step routing."""
    course_ids = {m.course_id for m in masteries if m.course_id}
    if not course_ids:
        return {
            "lessons_by_course": {},
            "quizzes_by_course": {},
            "exercises_by_course": {},
        }

    completed_lesson_ids: set[int] = set()
    for progress in UserProgress.objects.filter(
        user=user, course_id__in=course_ids
    ).prefetch_related("completed_lessons"):
        completed_lesson_ids.update(progress.completed_lessons.values_list("id", flat=True))

    completed_quiz_ids = set(
        QuizCompletion.objects.filter(user=user, quiz__course_id__in=course_ids).values_list(
            "quiz_id", flat=True
        )
    )
    completed_exercise_ids = set(
        UserExerciseProgress.objects.filter(user=user, completed=True).values_list(
            "exercise_id", flat=True
        )
    )

    lessons_by_course: dict[int, list[dict]] = defaultdict(list)
    lesson_qs = (
        Lesson.objects.filter(course_id__in=course_ids)
        .select_related("course", "course__path")
        .order_by("course__order", "id")
    )
    for lesson in lesson_qs:
        if lesson.id in completed_lesson_ids:
            continue
        lessons_by_course[lesson.course_id].append(
            {
                "lesson_id": lesson.id,
                "course_id": lesson.course_id,
                "title": lesson.title,
            }
        )

    quizzes_by_course: dict[int, list[dict]] = defaultdict(list)
    quiz_qs = Quiz.objects.filter(course_id__in=course_ids).order_by("course_id", "lesson_id", "id")
    for quiz in quiz_qs:
        if quiz.id in completed_quiz_ids:
            continue
        quizzes_by_course[quiz.course_id].append(
            {
                "quiz_id": quiz.id,
                "course_id": quiz.course_id,
                "title": quiz.title,
            }
        )

    courses = {c.id: c for c in Course.objects.select_related("path").filter(id__in=course_ids)}
    exercises_by_course: dict[int, list[dict]] = defaultdict(list)
    exercise_qs = apply_learner_exercise_filters(
        Exercise.objects.only("id", "category", "question", "difficulty"),
        user,
    ).order_by("category", "difficulty", "id")
    for exercise in exercise_qs:
        if exercise.id in completed_exercise_ids:
            continue
        for course_id, course in courses.items():
            if _exercise_matches_course(exercise, course):
                exercises_by_course[course_id].append(
                    {
                        "exercise_id": exercise.id,
                        "course_id": course_id,
                        "title": (exercise.question or exercise.category or "Practice")[:120],
                    }
                )
                break

    return {
        "lessons_by_course": lessons_by_course,
        "quizzes_by_course": quizzes_by_course,
        "exercises_by_course": exercises_by_course,
    }


def _resolve_next_step_for_skill(
    *,
    mastery: Mastery,
    is_due_now: bool,
    review_exercise_id: int | None,
    indexes: dict,
) -> dict:
    course_id = mastery.course_id
    if is_due_now and review_exercise_id is not None:
        return {
            "type": "review",
            "target_id": review_exercise_id,
            "course_id": course_id,
            "title": None,
        }

    lessons = indexes["lessons_by_course"].get(course_id, [])
    if lessons:
        first = lessons[0]
        return {
            "type": "lesson",
            "target_id": first["lesson_id"],
            "course_id": first["course_id"],
            "title": first["title"],
        }

    quizzes = indexes["quizzes_by_course"].get(course_id, [])
    if quizzes:
        first = quizzes[0]
        return {
            "type": "quiz",
            "target_id": first["quiz_id"],
            "course_id": first["course_id"],
            "title": first["title"],
        }

    exercises = indexes["exercises_by_course"].get(course_id, [])
    if exercises:
        exercise = exercises[0]
        return {
            "type": "practice",
            "target_id": exercise["exercise_id"],
            "course_id": course_id,
            "title": exercise["title"],
        }

    return {
        "type": "tutor",
        "target_id": None,
        "course_id": course_id,
        "title": None,
    }


def _backfill_mastery_from_completed_sections(user):
    """Upgrade old flat/string mastery rows into course-keyed rows from completed content."""
    progresses = UserProgress.objects.filter(user=user).prefetch_related(
        "completed_sections", "completed_lessons"
    )
    section_counts_by_course: dict[int, int] = defaultdict(int)
    lesson_counts_by_course: dict[int, int] = defaultdict(int)
    for progress in progresses:
        if not progress.course_id:
            continue
        for section in progress.completed_sections.all():
            section_counts_by_course[progress.course_id] += 1
        lesson_counts_by_course[progress.course_id] += progress.completed_lessons.count()

    for legacy in Mastery.objects.filter(user=user, course__isnull=True, legacy=False):
        course = _resolve_course_for_skill(legacy.skill)
        if not course:
            legacy.legacy = True
            legacy.save(update_fields=["legacy", "last_reviewed"])
            continue
        target = _get_or_create_mastery(user, course.title, course=course)
        if target.id != legacy.id:
            target.proficiency = max(target.proficiency, legacy.proficiency)
            target.due_at = max(target.due_at, legacy.due_at)
            target.save(update_fields=["proficiency", "due_at", "last_reviewed"])
            legacy.legacy = True
            legacy.save(update_fields=["legacy", "last_reviewed"])

    if not section_counts_by_course:
        return

    for course_id, completed in section_counts_by_course.items():
        if completed <= 0:
            continue
        course = Course.objects.filter(id=course_id).first()
        if not course:
            continue
        mastery = _get_or_create_mastery(user, course.title, course=course)
        inferred = min(
            SECTION_MASTERY_CAP,
            SECTION_MASTERY_BASELINE + max(0, completed - 1) * SECTION_MASTERY_BUMP,
        )
        if lesson_counts_by_course.get(course_id, 0) > 0:
            inferred = max(inferred, 40)
        if mastery.proficiency >= inferred:
            continue
        mastery.proficiency = inferred
        mastery.due_at = timezone.now() + timedelta(
            days=_mastery_interval_days(mastery.proficiency)
        )
        mastery.save(update_fields=["proficiency", "due_at", "last_reviewed"])


def _extract_section_skill(section: LessonSection) -> str:
    exercise_data = section.exercise_data if isinstance(section.exercise_data, dict) else {}
    section_category = exercise_data.get("category")
    if section_category:
        return str(section_category)

    lesson_exercise_data = (
        section.lesson.exercise_data if isinstance(section.lesson.exercise_data, dict) else {}
    )
    lesson_category = lesson_exercise_data.get("category")
    if lesson_category:
        return str(lesson_category)

    # Use the path title (e.g. "Basic Finance") — maps directly to exercise categories.
    try:
        path_title = section.lesson.course.path.title
        if path_title:
            return str(path_title).strip()
    except Exception:
        logger.warning(
            "section_skill path lookup failed for section_id=%s", section.id, exc_info=True
        )

    if section.title:
        return str(section.title).strip()
    return str(section.lesson.title).strip() or "General"


SECTION_MASTERY_BASELINE = 20
SECTION_MASTERY_CAP = 60
SECTION_MASTERY_BUMP = 6


def _mastery_interval_days(proficiency: int) -> int:
    band = max(0, min(4, proficiency // 20))
    return [1, 1, 2, 4, 7][band]


def _grant_initial_mastery(
    user,
    skill: str,
    baseline: int = SECTION_MASTERY_BASELINE,
    course: Course | None = None,
):
    """Credit mastery for completing a unique section in a skill.

    - First section in a course bumps proficiency to baseline (20).
    - Each additional unique section adds SECTION_MASTERY_BUMP (+6), up to a
      section-only soft cap (SECTION_MASTERY_CAP = 60). Higher proficiency
      requires exercises (Mastery.bump applies the larger gains).
    - Always refreshes due_at using the existing band-based schedule so
      actively studied skills don't drift into "overdue" while the learner is
      still working through lessons.

    Caller (`_complete_section_for_user`) only invokes this when the section
    is genuinely new for the user, so we don't need to deduplicate here.
    """
    mastery = _get_or_create_mastery(user, skill, course=course)
    baseline = max(1, min(100, int(baseline)))

    if mastery.proficiency < baseline:
        mastery.proficiency = baseline
    elif mastery.proficiency < SECTION_MASTERY_CAP:
        mastery.proficiency = min(SECTION_MASTERY_CAP, mastery.proficiency + SECTION_MASTERY_BUMP)

    mastery.due_at = timezone.now() + timedelta(days=_mastery_interval_days(mastery.proficiency))

    mastery.save(update_fields=["proficiency", "due_at", "last_reviewed"])
    return mastery


def _section_exercise_object_id(section: LessonSection) -> int:
    """
    Resolve a stable exercise object id for section-based exercise completion logs.
    Falls back to section id when no catalog exercise link exists.
    """
    data = section.exercise_data if isinstance(section.exercise_data, dict) else {}
    for key in ("catalog_exercise_id", "exercise_id", "exerciseId", "linkedExerciseId"):
        raw = data.get(key)
        try:
            value = int(raw)
        except (TypeError, ValueError):
            continue
        if value > 0:
            return value
    return int(section.id)


def _maybe_mark_course_complete(user, user_progress, course) -> bool:
    """Set ``is_course_complete`` (section-based) and grant one-time rewards.

    Completion is defined in ``education.progress``: done once every published
    section is complete. Idempotent — returns ``True`` only on the transition
    from incomplete to complete. Shared by the section, lesson, and
    complete-course write paths so the flag never depends on which one ran.
    """
    if user_progress.is_course_complete:
        return False
    total = progress_calc.published_section_totals([course.id]).get(course.id, 0)
    completed = progress_calc.completed_published_section_count(user_progress)
    if not progress_calc.course_is_complete(completed, total):
        return False

    user_progress.is_course_complete = True
    user_progress.course_completed_at = timezone.now()
    user_progress.save(update_fields=["is_course_complete", "course_completed_at"])

    grant_reward(
        user,
        f"course_first_complete:{user.id}:{course.id}",
        points=XP_COURSE_COMPLETE,
        coins=COINS_COURSE_COMPLETE,
        bump_streak="none",
    )

    path_missions = touch_assigned_completions(user, ["complete_path"]).filter(
        status__in=["not_started", "in_progress"]
    )
    for mission_completion in path_missions:
        mission_completion.update_progress()

    path = course.path
    if path:
        courses_in_path = Course.objects.filter(path=path)
        n_courses = courses_in_path.count()
        if n_courses > 0:
            completed_path_courses = UserProgress.objects.filter(
                user=user,
                course__in=courses_in_path,
                is_course_complete=True,
            ).count()
            if completed_path_courses == n_courses:
                grant_reward(
                    user,
                    f"path_first_complete:{user.id}:{path.id}",
                    points=XP_PATH_COMPLETE,
                    coins=COINS_PATH_COMPLETE,
                    bump_streak="none",
                )
    return True


def _complete_section_for_user(user, section: LessonSection, request=None):
    """Shared section completion flow used by both userprogress and lessons endpoints.

    Returns ``(progress, was_new_section, lesson_meta)``. ``lesson_meta`` is ``None``
    unless this section finished its lesson; then it is the same dict
    ``_complete_lesson_for_user`` returns, because the lesson-completion side effects
    (lesson reward, missions, first-lesson bookkeeping, funnel event) ran here too.
    """
    progress, _ = UserProgress.objects.get_or_create(user=user, course=section.lesson.course)
    was_new_section = not progress.completed_sections.filter(pk=section.pk).exists()
    finished_lesson = None
    if was_new_section:
        progress.completed_sections.add(section)
        _grant_initial_mastery(user, section.lesson.course.title, course=section.lesson.course)
        progress.save()
        record_activity(
            user=user,
            activity_type="section",
            object_id=section.id,
            course=section.lesson.course,
        )
        if section.content_type == "exercise" or bool(section.exercise_type):
            record_activity(
                user=user,
                activity_type="exercise",
                object_id=_section_exercise_object_id(section),
                course=section.lesson.course,
            )
        grant_reward(
            user,
            f"section_first_completion:{user.id}:{section.id}",
            points=XP_SECTION_FIRST_COMPLETION,
            coins=COINS_SECTION_FIRST_COMPLETION,
            bump_streak="user_progress",
            user_progress=progress,
        )
        lesson = section.lesson
        lesson_section_ids = list(
            lesson.sections.filter(is_published=True).values_list("id", flat=True)
        )
        if lesson_section_ids:
            completed_in_lesson = progress.completed_sections.filter(
                id__in=lesson_section_ids
            ).count()
            if (
                completed_in_lesson >= len(lesson_section_ids)
                and not progress.completed_lessons.filter(pk=lesson.pk).exists()
            ):
                progress.completed_lessons.add(lesson)
                record_activity(
                    user=user,
                    activity_type="lesson",
                    object_id=lesson.id,
                    course=lesson.course,
                )
                _grant_lesson_completion(user, progress, lesson)
                finished_lesson = lesson
        # Completing the last published section finishes the course — no longer
        # gated on a separate lesson-completion call.
        _maybe_mark_course_complete(user, progress, section.lesson.course)
    lesson_meta = (
        _after_lesson_completed(user, finished_lesson, request) if finished_lesson else None
    )
    return progress, was_new_section, lesson_meta


def _grant_lesson_completion(user, user_progress, lesson: Lesson):
    """Rewards owed once, when a lesson first lands in ``completed_lessons`` by either path."""
    grant_reward(
        user,
        f"lesson_first_completion:{user.id}:{lesson.id}",
        points=XP_LESSON_FIRST_COMPLETION,
        coins=COINS_LESSON_FIRST_COMPLETION,
        bump_streak="user_progress",
        user_progress=user_progress,
    )
    try:
        from authentication.services.referral_rewards import maybe_earn_referral_reward

        maybe_earn_referral_reward(user)
    except Exception:
        logger.warning("referral earn check failed user_id=%s", user.id, exc_info=True)

    lesson_missions = touch_assigned_completions(user, ["complete_lesson"]).filter(
        status__in=["not_started", "in_progress"]
    )
    for mission_completion in lesson_missions:
        mission_completion.update_progress()


def _after_lesson_completed(user, lesson: Lesson, request=None) -> dict:
    """First-lesson bookkeeping and the authoritative ``lesson_completed`` funnel event.

    Runs outside the completion transaction. Returns the first-lesson fields for the
    API response.
    """
    is_first_lesson = _handle_first_lesson_completion(user)
    try:
        record_funnel_event(
            "lesson_completed",
            user=user,
            platform=(resolve_request_platform(request) if request is not None else "server"),
            metadata={
                "lesson_id": lesson.id,
                "course_id": lesson.course_id,
                "source": "server",
            },
        )
    except Exception:
        logger.warning(
            "funnel lesson_completed emit failed user_id=%s lesson_id=%s",
            user.id,
            lesson.id,
            exc_info=True,
        )
    return {
        "is_first_lesson": is_first_lesson,
        "first_lesson_bonus_xp": XP_FIRST_LESSON_EVER_BONUS if is_first_lesson else None,
    }


def _handle_first_lesson_completion(user) -> bool:
    """First-ever-lesson bookkeeping (UX Phase 2, plan §2.6).

    Called right after a lesson lands in ``completed_lessons``. When it is the
    user's FIRST lesson ever: stamps ``profile.first_lesson_at`` (the
    LessonCompletion post_save signal never fires for M2M ``.add()`` — it goes
    through bulk_create — so this is the authoritative call site), grants the
    one-time celebration bonus XP (ledger-idempotent, can never double-grant),
    and refreshes the CIO profile so the Welcome journey sees the activation.

    Returns True when this completion is the user's first ever lesson.
    """
    from education.models import LessonCompletion

    try:
        # `<= 1` rather than `== 1`: two near-simultaneous first completions both
        # observe 2 and neither would grant the bonus. `mark_first_lesson` and
        # `grant_reward` are both idempotent, so the worst case here is doing the
        # work twice, versus silently skipping it. `[:2]` also avoids counting
        # the whole table.
        if len(LessonCompletion.objects.filter(user_progress__user=user)[:2]) > 1:
            return False
    except Exception:
        logger.warning("first-lesson check failed user_id=%s", user.id, exc_info=True)
        return False

    try:
        from authentication.services.profile_analytics import mark_first_lesson

        mark_first_lesson(user)
    except Exception:
        logger.warning("mark_first_lesson failed user_id=%s", user.id, exc_info=True)

    grant_reward(
        user,
        f"first_lesson_ever_bonus:{user.id}",
        points=XP_FIRST_LESSON_EVER_BONUS,
        bump_streak="none",
        evaluate_badges=False,
    )

    try:
        from notifications.tasks import safe_enqueue_sync_user_to_customer_io

        safe_enqueue_sync_user_to_customer_io(user.id)
    except Exception:
        logger.warning("CIO sync after first lesson failed user_id=%s", user.id, exc_info=True)

    return True


def _complete_lesson_for_user(user, lesson: Lesson, request=None):
    """Shared lesson completion flow used by both userprogress and lessons endpoints.

    Pass ``request`` so the authoritative ``lesson_completed`` funnel event is
    attributed to the originating platform (web/ios/android); falls back to
    ``"server"`` when called without a request.

    Returns ``(user_progress, completion_meta)`` where ``completion_meta``
    carries the first-lesson celebration fields for the API response:
    ``{"is_first_lesson": bool, "first_lesson_bonus_xp": int | None}``.
    """
    course = lesson.course
    with transaction.atomic():
        user_progress, _ = UserProgress.objects.select_for_update().get_or_create(
            user=user, course=course
        )
        was_lesson_new = not user_progress.completed_lessons.filter(pk=lesson.pk).exists()

        if was_lesson_new:
            user_progress.completed_lessons.add(lesson)
            record_activity(
                user=user,
                activity_type="lesson",
                object_id=lesson.id,
                course=course,
            )
            lesson_sections = list(lesson.sections.all())
            if lesson_sections:
                user_progress.completed_sections.add(*lesson_sections)
                for section in lesson_sections:
                    _grant_initial_mastery(user, course.title, course=course)
                for section in lesson_sections:
                    record_activity(
                        user=user,
                        activity_type="section",
                        object_id=section.id,
                        course=course,
                    )

            _grant_lesson_completion(user, user_progress, lesson)

            # Per-section economy is normally granted from `complete_section`. When a lesson
            # is completed first (bulk section M2M), those calls never happened — backfill
            # section grants here. Idempotent: sections already rewarded individually skip.
            for section in lesson_sections:
                grant_reward(
                    user,
                    f"section_first_completion:{user.id}:{section.id}",
                    points=XP_SECTION_FIRST_COMPLETION,
                    coins=COINS_SECTION_FIRST_COMPLETION,
                    bump_streak="none",
                    user_progress=user_progress,
                    evaluate_badges=False,
                )

        # Bulk-adding the lesson's sections above may have completed the course;
        # completion is section-based (education.progress), shared with the
        # section and complete-course paths.
        _maybe_mark_course_complete(user, user_progress, course)

    user_progress.refresh_from_db()

    if was_lesson_new:
        completion_meta = _after_lesson_completed(user, lesson, request)
    else:
        completion_meta = {"is_first_lesson": False, "first_lesson_bonus_xp": None}
    return user_progress, completion_meta


def _complete_course_for_user(user, course: Course):
    """Fill skipped sections in the lessons of a course the learner has started.

    Idempotent — already-completed sections are skipped by
    ``_complete_section_for_user``. Used by the flow's Finish action to close
    resume gaps. Lessons with no completed section are left alone: a client
    that reaches "Finish" after one lesson must not complete the whole course.
    """
    progress, _ = UserProgress.objects.get_or_create(user=user, course=course)
    started_lesson_ids = progress.completed_sections.filter(lesson__course=course).values(
        "lesson_id"
    )
    sections = LessonSection.objects.filter(
        lesson__course=course, lesson_id__in=started_lesson_ids, is_published=True
    ).select_related("lesson", "lesson__course")
    for section in sections:
        _complete_section_for_user(user, section)
    progress.refresh_from_db()
    return progress


def _evaluate_numeric(exercise, user_answer):
    """Evaluate numeric answers with tolerance and simple error diagnostics."""
    data = exercise.exercise_data or {}
    tolerance = Decimal(str(data.get("tolerance", "0.01")))
    expected_raw = exercise.correct_answer or data.get("expected_value")
    expected_value = _safe_decimal(expected_raw)
    user_value = _safe_decimal(user_answer)

    if expected_value is None or user_value is None:
        return (
            False,
            "We couldn't understand the number you entered. Try again with a plain number.",
        )

    diff = abs(user_value - expected_value)
    relative_band = abs(expected_value) * tolerance
    absolute_band = tolerance if tolerance > 0 else Decimal("0")
    threshold = max(relative_band, absolute_band)

    if diff <= threshold:
        return True, "Correct - you're inside the expected range."

    # Diagnostics
    diagnostics = []
    period_hint = data.get("period_hint", "annual")
    if period_hint == "annual":
        if expected_value != 0 and abs(user_value - (expected_value / Decimal("12"))) <= threshold:
            diagnostics.append(
                "It looks like you divided an annual figure by 12 - watch the period."
            )
        if abs(user_value - (expected_value * Decimal("12"))) <= threshold:
            diagnostics.append(
                "You treated an annual figure as monthly; align the period with the prompt."
            )

    if expected_value != 0:
        ratio = user_value / expected_value
        if Decimal("0.98") <= ratio <= Decimal("1.02"):
            diagnostics.append(
                "Close! You may have rounded too early. Keep more precision until the end."
            )
        if ratio.quantize(Decimal("0.01")) == Decimal("100.00"):
            diagnostics.append(
                "Looks like you skipped converting % to a decimal. Try dividing the rate by 100."
            )

    if not diagnostics:
        diagnostics.append("Check your compounding and base values, then retry.")

    return False, " ".join(diagnostics)


def _exercise_user_answers_equal(a, b) -> bool:
    """Best-effort equality for debouncing duplicate rapid submits (double-clicks)."""
    if a is None and b is None:
        return True
    if a is None or b is None:
        return False
    try:
        return json.dumps(a, sort_keys=True, default=str) == json.dumps(
            b, sort_keys=True, default=str
        )
    except (TypeError, ValueError):
        return a == b


def _evaluate_budget(exercise, user_answer):
    data = exercise.exercise_data or {}
    target = data.get("target")
    expected = exercise.correct_answer or {}
    if not isinstance(user_answer, dict):
        return False, "Please fill out each category with a number."

    allocations = {k: _safe_decimal(v) for k, v in user_answer.items()}
    if any(v is None for v in allocations.values()):
        return False, "All categories need a valid number."

    total = sum(allocations.values())
    income = _safe_decimal(data.get("income"))
    messages = []
    is_correct = True

    if income is not None and total != income:
        is_correct = False
        messages.append("Your categories should add up to your income.")

    if target and isinstance(target, dict):
        target_key = target.get("category")
        target_min = _safe_decimal(target.get("min"))
        if target_key and target_min is not None:
            allocation = allocations.get(target_key, Decimal("0"))
            if allocation < target_min:
                is_correct = False
                messages.append(f"Aim for at least {target_min} in {target_key} to hit the goal.")

    if expected:
        expected_decimals = {k: _safe_decimal(v) for k, v in expected.items()}
        if allocations != expected_decimals:
            is_correct = False
            messages.append("Your plan differs from the target solution. Adjust and try again.")

    feedback = " ".join(messages) if messages else "Great allocation - you met the constraints."
    return is_correct, feedback


class ExerciseViewSet(viewsets.ModelViewSet):
    """Manage exercises, including filtering by type, category, and difficulty."""

    queryset = Exercise.objects.prefetch_related("translations").only(*EXERCISE_SAFE_FIELDS)
    serializer_class = ExerciseSerializer
    permission_classes = [IsAuthenticated]

    def get_permissions(self):
        # Shared catalog content — only staff may create/edit/delete exercises.
        # Learner actions (categories, submit, hint) stay IsAuthenticated.
        if getattr(self, "action", None) in {"create", "update", "partial_update", "destroy"}:
            return [IsAuthenticated(), IsStaffOrSuperuser()]
        return [IsAuthenticated()]

    def get_queryset(self):
        # Only load safe fields so DBs missing core_exercise.version still work
        queryset = (
            Exercise.objects.all().only(*EXERCISE_SAFE_FIELDS).prefetch_related("translations")
        )
        exercise_type = self.request.query_params.get("type", None)
        category = self.request.query_params.get("category", None)
        difficulty = self.request.query_params.get("difficulty", None)

        if exercise_type:
            queryset = queryset.filter(type=exercise_type)
        if category:
            queryset = queryset.filter(category=category)
        if difficulty:
            queryset = queryset.filter(difficulty=difficulty)

        return apply_learner_exercise_filters(
            queryset,
            self.request.user,
            force_learner=_catalog_request_force_learner(self.request),
        )

    @action(detail=False, methods=["get"])
    def categories(self, request):
        """Get all unique exercise categories."""
        base = apply_learner_exercise_filters(
            Exercise.objects.all().only(*EXERCISE_SAFE_FIELDS),
            request.user,
            force_learner=_catalog_request_force_learner(request),
        )
        categories = base.values_list("category", flat=True).distinct().order_by("category")
        return Response(list(categories))

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        """Submit an answer for an exercise and update mastery/XP."""
        exercise = self.get_object()
        user_answer = request.data.get("user_answer")
        confidence = request.data.get("confidence")
        hints_used = int(request.data.get("hints_used", 0))

        if user_answer is None:
            return Response(
                {"error": "User answer is required"}, status=status.HTTP_400_BAD_REQUEST
            )

        # Get or create user progress and prevent duplicate rapid submissions
        progress, _ = UserExerciseProgress.objects.get_or_create(
            user=request.user, exercise=exercise
        )
        now = timezone.now()
        # Only throttle duplicate payloads within a short window (double-submit spam).
        # A new answer within 1.5s must still be accepted (e.g. user corrected a typo).
        if (
            progress.attempts
            and progress.last_attempt
            and (now - progress.last_attempt).total_seconds() < 1.5
            and _exercise_user_answers_equal(progress.user_answer, user_answer)
        ):
            return Response(
                {"error": "Please wait before submitting again"},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        already_completed = progress.completed
        # Update progress
        progress.attempts += 1
        progress.user_answer = user_answer
        progress.last_attempt = now

        correct_answer = exercise.correct_answer
        is_correct = False
        feedback = None

        if exercise.type == "numeric":
            is_correct, feedback = _evaluate_numeric(exercise, user_answer)
        elif exercise.type == "budget-allocation":
            is_correct, feedback = _evaluate_budget(exercise, user_answer)
        else:
            try:
                correct_json = (
                    json.dumps(correct_answer, sort_keys=True)
                    if correct_answer is not None
                    else None
                )
                user_json = (
                    json.dumps(user_answer, sort_keys=True) if user_answer is not None else None
                )
                is_correct = correct_json == user_json
            except (TypeError, ValueError):
                is_correct = correct_answer == user_answer

        completion_section = None
        if is_correct and not already_completed:
            try:
                completion_section = _resolve_exercise_submit_section(request, exercise)
            except ValueError as exc:
                return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        if is_correct:
            progress.completed = True

        progress.save()

        if is_correct and not already_completed:
            _, ec_created = ExerciseCompletion.objects.get_or_create(
                user=request.user,
                exercise=exercise,
                section=completion_section,
                defaults={
                    "attempts": progress.attempts,
                    "user_answer": user_answer,
                },
            )
            if ec_created:
                record_activity(
                    user=request.user,
                    activity_type="exercise",
                    object_id=exercise.id,
                    course=getattr(getattr(completion_section, "lesson", None), "course", None),
                )
                invalidate_profile_cache(request.user)

        mastery_course = getattr(
            getattr(completion_section, "lesson", None), "course", None
        ) or _resolve_course_for_exercise(exercise)
        mastery = _get_or_create_mastery(
            request.user,
            getattr(mastery_course, "title", None) or _select_skill(exercise),
            course=mastery_course,
        )
        mastery_before = mastery.proficiency
        # "Came from the review queue" mirrors _review_queue_payload's own filter
        # exactly (due_at__lte=now, course__isnull=False, legacy=False) — submit()
        # has no explicit "this came from /review-queue/" flag from the client, so
        # this is the closest defensible signal: this IS the same Mastery row (and
        # the same predicate) that endpoint uses to decide what's due. Must be read
        # before .bump() below, which mutates due_at. Uses a fresh timestamp (not
        # the `now` captured at the top of the request) because a brand-new
        # Mastery's due_at defaults to its own creation time, which can land a
        # hair after the request's earlier `now` and falsely read as "not due".
        review_check_time = timezone.now()
        was_due_for_review = (
            is_correct
            and mastery.course_id is not None
            and not mastery.legacy
            and mastery.due_at <= review_check_time
        )
        mastery.bump(is_correct, confidence, hints_used=hints_used, attempts=progress.attempts)

        if was_due_for_review:
            # Practice-to-earn hearts (server-verified): only counts while the
            # user is actually at 0 hearts, checked and locked inside the service
            # itself. Never let this block the exercise-submit response.
            try:
                from authentication.services.hearts import (
                    record_correct_review_answer_for_hearts,
                )

                record_correct_review_answer_for_hearts(request.user, now=now)
            except Exception:
                logger.exception(
                    "hearts_practice_grant_failed user_id=%s exercise_id=%s",
                    request.user.id,
                    exercise.id,
                )

            # Clearing a due item is the only thing that moves a
            # `clear_review_queue` mission, and nothing used to call it — those
            # missions sat at 0% for the life of the account. `update_progress`
            # recomputes from the live due count, so this runs after .bump().
            try:
                review_missions = touch_assigned_completions(
                    request.user, ["clear_review_queue"]
                ).filter(status__in=["not_started", "in_progress"])
                for mission_completion in review_missions:
                    mission_completion.update_progress()
            except Exception:
                logger.exception(
                    "review_mission_progress_failed user_id=%s exercise_id=%s",
                    request.user.id,
                    exercise.id,
                )

        xp_delta = (
            0
            if already_completed and is_correct
            else _compute_xp_delta(is_correct, progress.attempts, hints_used, confidence)
        )

        if xp_delta > 0:
            capped = min(int(xp_delta), XP_EXERCISE_ATTEMPT_CAP)
            grant_reward(
                request.user,
                f"exercise_xp:{request.user.id}:{exercise.id}:a{progress.attempts}",
                points=capped,
                coins=Decimal("0"),
                bump_streak="none",
            )
            xp_delta = capped

        logger.info(
            "attempt_submitted",
            extra={
                "user_id": request.user.id,
                "exercise_id": exercise.id,
                "exercise_type": exercise.type,
                "correct": is_correct,
                "confidence": confidence,
                "hints_used": hints_used,
                "attempts": progress.attempts,
                "mastery_before": mastery_before,
                "mastery_after": mastery.proficiency,
                "due_at": mastery.due_at,
            },
        )

        # For MC exercises feedback is None at this point; ask GPT for targeted feedback.
        if not is_correct and feedback is None:
            ai_fb = ai_generate_feedback(
                exercise_question=exercise.question or "",
                correct_answer=exercise.correct_answer,
                user_answer=user_answer,
                is_correct=False,
                exercise_type=exercise.type,
                misconception_tags=getattr(exercise, "misconception_tags", None) or [],
                error_patterns=getattr(exercise, "error_patterns", None) or [],
                proficiency=mastery.proficiency,
                language=get_request_language(request),
            )
            if ai_fb:
                feedback = ai_fb

        return Response(
            {
                "correct": is_correct,
                "attempts": progress.attempts,
                "explanation": getattr(exercise, "explanation", None),
                "feedback": feedback
                or (
                    "On point - keep going!"
                    if is_correct
                    else "Not quite. Re-read the prompt and try again."
                ),
                "xp_delta": xp_delta,
                "due_at": mastery.due_at,
                "proficiency": mastery.proficiency,
                "level_band": _mastery_level_band(mastery.proficiency),
                "level_label": _mastery_level_label(mastery.proficiency),
                "skill": _select_skill(exercise),
                "first_unlock": mastery_before == 0 and mastery.proficiency > 0,
            }
        )

    @action(detail=True, methods=["post"])
    def hint(self, request, pk=None):
        """Return a progressively more specific hint for an exercise."""
        exercise = self.get_object()
        attempt_number = int(request.data.get("attempt_number", 1))
        user_answer_so_far = request.data.get("user_answer_so_far")

        hint_text = ai_generate_hint(
            exercise_question=exercise.question or "",
            exercise_type=exercise.type,
            correct_answer=exercise.correct_answer,
            attempt_number=attempt_number,
            user_answer_so_far=user_answer_so_far,
            misconception_tags=getattr(exercise, "misconception_tags", None) or [],
            error_patterns=getattr(exercise, "error_patterns", None) or [],
            language=get_request_language(request),
        )

        if not hint_text:
            # Fallback tiers when GPT is unavailable
            if attempt_number >= 3:
                hint_text = "Re-read the question carefully and check your formula."
            elif attempt_number == 2:
                hint_text = "Think about which concept this exercise is testing."
            else:
                hint_text = "Take another look at the prompt — one detail is key."

        return Response({"hint": hint_text, "attempt_number": attempt_number})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_exercise_progress(request, exercise_id):
    """Retrieve the progress of a specific exercise for the authenticated user."""
    if not learner_can_access_exercise(request.user, exercise_id, force_learner=True):
        return Response({"error": "Exercise not found."}, status=404)
    try:
        exercise = Exercise.objects.only(*EXERCISE_SAFE_FIELDS).get(id=exercise_id)
        progress = UserExerciseProgress.objects.filter(user=request.user, exercise=exercise).first()

        if progress:
            return Response(
                {
                    "completed": progress.completed,
                    "attempts": progress.attempts,
                    "user_answer": progress.user_answer,
                }
            )
        else:
            return Response({"completed": False, "attempts": 0, "user_answer": None})
    except Exercise.DoesNotExist:
        return Response({"error": "Exercise not found."}, status=404)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_exercise_progress_batch(request):
    """
    Retrieve exercise progress for multiple exercise IDs in a single request.
    Query param: ids=1,2,3
    """
    raw_ids = (request.query_params.get("ids") or "").strip()
    if not raw_ids:
        return Response({"progress": {}})

    parsed_ids = []
    for part in raw_ids.split(","):
        token = part.strip()
        if not token:
            continue
        try:
            parsed_ids.append(int(token))
        except (TypeError, ValueError):
            continue

    if not parsed_ids:
        return Response({"progress": {}})

    allowed_ids = list(
        apply_learner_exercise_filters(
            Exercise.objects.only(*EXERCISE_SAFE_FIELDS).filter(id__in=parsed_ids),
            request.user,
            force_learner=True,
        ).values_list("id", flat=True)
    )
    if not allowed_ids:
        return Response({"progress": {}})

    rows = UserExerciseProgress.objects.filter(
        user=request.user, exercise_id__in=allowed_ids
    ).values("exercise_id", "completed", "attempts", "user_answer")

    progress_map = {
        str(row["exercise_id"]): {
            "completed": bool(row["completed"]),
            "attempts": int(row["attempts"] or 0),
            "user_answer": row["user_answer"],
            "status": "completed" if row["completed"] else "attempted",
        }
        for row in rows
    }
    return Response({"progress": progress_map})


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def reset_exercise(request):
    """Reset exercise progress for a user."""
    exercise_id = request.data.get("exercise_id")
    section_id = request.data.get("section_id")

    if not exercise_id and not section_id:
        return Response({"error": "Either exercise_id or section_id is required"}, status=400)

    if exercise_id:
        try:
            ex_id_int = int(exercise_id)
        except (TypeError, ValueError):
            return Response({"error": "Invalid exercise_id"}, status=400)
        if not learner_can_access_exercise(request.user, ex_id_int, force_learner=True):
            return Response({"error": "Exercise not found."}, status=404)

    try:
        if section_id:
            # Exercise has no `section` field — this used to be
            # `Exercise.objects.filter(section=section)`, which raised an
            # uncaught FieldError and 500'd every retry from the lesson flow.
            # A section points at a catalog exercise through its exercise_data.
            section = LessonSection.objects.get(id=section_id)
            linked = _section_catalog_exercise_ids(section)
            if not linked:
                # An in-lesson knowledge check with no catalog exercise behind
                # it is graded client-side and has no server progress row. That
                # is not an error: answer it again and the client reopens it.
                # Section completion is deliberately left alone so retrying a
                # question never walks the learner's progress backwards.
                return Response(
                    {"message": "No stored progress for this section.", "reset": False},
                    status=200,
                )
            exercise_id = next(iter(sorted(linked)))
            if not learner_can_access_exercise(request.user, exercise_id, force_learner=True):
                return Response({"error": "Exercise not found."}, status=404)

        progress = UserExerciseProgress.objects.get(user=request.user, exercise_id=exercise_id)
        progress.attempts = 0
        progress.completed = False
        progress.user_answer = None
        progress.save()
        return Response({"message": "Progress reset successfully.", "reset": True}, status=200)
    except UserExerciseProgress.DoesNotExist:
        # Nothing stored yet (a skipped exercise, or a first visit). The caller
        # only needs to know it is safe to reopen the question.
        return Response({"message": "No progress found to reset.", "reset": False}, status=200)
    except LessonSection.DoesNotExist:
        return Response({"error": "Section not found."}, status=404)


def _localize_course_titles(items, request):
    """Swap each item's ``course_title`` for its translation in the request language."""
    ids = {item["course_id"] for item in items if item.get("course_id")}
    language = get_request_language(request)
    if not ids or language == DEFAULT_LANGUAGE:
        return items
    titles = dict(
        CourseTranslation.objects.filter(course_id__in=ids, language=language)
        .exclude(title="")
        .values_list("course_id", "title")
    )
    return [
        {**item, "course_title": titles.get(item.get("course_id"), item.get("course_title"))}
        for item in items
    ]


def _localize_resume(payload, request):
    """The summary is cached once per user, so its title is translated on the way out."""
    if not payload.get("resume"):
        return payload
    return {**payload, "resume": _localize_course_titles([payload["resume"]], request)[0]}


def _review_queue_payload(request):
    """Build review queue list with one batched exercise query (avoids N+1 per due course)."""
    now = timezone.now()
    due_mastery = list(
        Mastery.objects.filter(
            user=request.user,
            due_at__lte=now,
            course__isnull=False,
            legacy=False,
        )
        .select_related("course", "course__path")
        .order_by("due_at")
    )
    if not due_mastery:
        return []

    course_ids = {m.course_id for m in due_mastery if m.course_id}
    courses = {c.id: c for c in Course.objects.select_related("path").filter(id__in=course_ids)}
    exercises_by_course = {}
    exercise_qs = apply_learner_exercise_filters(
        Exercise.objects.only(*EXERCISE_SAFE_FIELDS),
        request.user,
    ).order_by("category", "difficulty", "id")
    for ex in exercise_qs:
        for course_id, course in courses.items():
            if course_id not in exercises_by_course and _exercise_matches_course(ex, course):
                exercises_by_course[course_id] = ex
                break

    queue = []
    for mastery in due_mastery:
        exercise = exercises_by_course.get(mastery.course_id)
        if not exercise:
            continue
        queue.append(
            {
                "skill": mastery.skill,
                "course_id": mastery.course_id,
                "course_title": mastery.course.title if mastery.course else mastery.skill,
                "exercise_id": exercise.id,
                "question": exercise.question,
                "type": exercise.type,
                "due_at": mastery.due_at,
                "proficiency": mastery.proficiency,
                "level_band": _mastery_level_band(mastery.proficiency),
                "level_label": _mastery_level_label(mastery.proficiency),
            }
        )
    return _localize_course_titles(queue, request)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def review_queue(request):
    """Return a lightweight review queue based on mastery due dates."""
    queue = _review_queue_payload(request)
    logger.info(
        "review_queue",
        extra={
            "user_id": request.user.id,
            "count": len(queue),
        },
    )
    return Response({"due": queue, "count": len(queue)})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def mastery_summary(request):
    """Return enriched mastery data for the dashboard "Areas to Improve" section.

    Each item carries urgency (due / overdue), a 7-day proficiency delta sourced from
    MasterySnapshot, and a server-decided `recommended_action` so the client can render
    one-tap CTAs (Review now / Practice) without re-implementing routing rules.
    """

    now = timezone.now()
    today = timezone.localdate()
    week_ago = today - timedelta(days=7)

    _backfill_mastery_from_completed_sections(request.user)
    masteries = list(
        Mastery.objects.filter(
            user=request.user,
            course__isnull=False,
            legacy=False,
        ).select_related("course", "course__path")
    )

    # One-shot lookup: skill -> due-now exercise (reuse the review-queue contract)
    due_queue = _review_queue_payload(request)
    review_exercise_by_course = {
        row["course_id"]: row["exercise_id"] for row in due_queue if row.get("course_id")
    }

    # One-shot lookup: skill -> oldest proficiency within the 7d window (snapshot).
    # If no snapshot exists within the window, delta_7d stays null.
    snapshots = MasterySnapshot.objects.filter(
        user=request.user, recorded_on__gte=week_ago, course__isnull=False
    ).order_by("course_id", "recorded_on")
    earliest_by_course: dict[int, int] = {}
    for snap in snapshots:
        if snap.course_id and snap.course_id not in earliest_by_course:
            earliest_by_course[snap.course_id] = snap.proficiency

    exercise_stats = _skill_exercise_stats(request.user)
    next_step_indexes = _build_next_step_indexes(request.user, masteries)

    items = []
    for mastery in masteries:
        is_due_now = bool(mastery.due_at and mastery.due_at <= now)
        overdue_days = None
        if is_due_now:
            overdue_days = max(0, (now - mastery.due_at).days)

        baseline = earliest_by_course.get(mastery.course_id)
        delta_7d = mastery.proficiency - baseline if baseline is not None else None

        review_exercise_id = review_exercise_by_course.get(mastery.course_id)
        if is_due_now and review_exercise_id is not None:
            recommended_action = "review"
        else:
            recommended_action = "practice"

        weakness_score = _compute_weakness_score(
            proficiency=mastery.proficiency,
            is_due_now=is_due_now,
            overdue_days=overdue_days,
            delta_7d=delta_7d,
            last_reviewed=mastery.last_reviewed,
            skill=mastery.skill,
            exercise_stats=exercise_stats,
            now=now,
        )

        next_step = _resolve_next_step_for_skill(
            mastery=mastery,
            is_due_now=is_due_now,
            review_exercise_id=review_exercise_id,
            indexes=next_step_indexes,
        )

        items.append(
            {
                "skill": mastery.skill,
                "course_id": mastery.course_id,
                "course_title": mastery.course.title if mastery.course else mastery.skill,
                "proficiency": mastery.proficiency,
                "due_at": mastery.due_at,
                "last_reviewed": mastery.last_reviewed,
                "level_band": _mastery_level_band(mastery.proficiency),
                "level_label": _mastery_level_label(mastery.proficiency),
                "is_due_now": is_due_now,
                "overdue_days": overdue_days,
                "delta_7d": delta_7d,
                "weakness_score": weakness_score,
                "recommended_action": recommended_action,
                "review_exercise_id": review_exercise_id,
                "next_step": next_step,
            }
        )

    items.sort(key=lambda item: (-item["weakness_score"], item["skill"]))

    return Response({"masteries": _localize_course_titles(items, request)})


def _route_for_next_step(next_step: dict, skill: str | None = None) -> str:
    step_type = next_step.get("type")
    target_id = next_step.get("target_id")
    course_id = next_step.get("course_id")
    if step_type in {"review", "practice"}:
        route = "/exercises"
        params = []
        if skill:
            params.append(f"skill={skill}")
        if target_id:
            params.append(f"exerciseId={target_id}")
        if params:
            route = f"{route}?{'&'.join(params)}"
        return route
    if step_type == "lesson" and course_id:
        route = f"/flow/{course_id}"
        if target_id:
            route = f"{route}?lessonId={target_id}"
        return route
    if step_type == "quiz" and course_id:
        return f"/quiz/{course_id}"
    if step_type == "tutor":
        prompt = f"Help me improve {skill}." if skill else "Help me choose what to practice next."
        return f"/chat?preseededMessage={prompt}"
    return "/exercises"


def _latest_tool_open_event(user):
    FunnelEvent = apps.get_model("finance", "FunnelEvent")
    if FunnelEvent is None:
        return None
    return (
        FunnelEvent.objects.filter(
            user=user, status="success", event_type__in=["tool_open", "tool_opened"]
        )
        .order_by("-created_at")
        .first()
    )


def _progress_summary_payload(user):
    allowed_ids = list(_allowed_path_ids(user))
    resume = None
    last_flow = (
        UserProgress.objects.filter(user=user)
        .exclude(flow_current_index=0)
        .select_related("course", "course__path")
        .order_by("-flow_updated_at")
        .first()
    )
    if not last_flow:
        last_flow = (
            UserProgress.objects.filter(user=user)
            .select_related("course", "course__path")
            .order_by("-flow_updated_at")
            .first()
        )
    if last_flow:
        resume = {
            "course_id": last_flow.course_id,
            "course_title": last_flow.course.title,
            "flow_current_index": getattr(last_flow, "flow_current_index", 0) or 0,
            "path_id": last_flow.course.path_id,
        }

    start_here = None
    if allowed_ids:
        first_path = (
            Path.objects.filter(id__in=allowed_ids)
            .order_by("sort_order", "id")
            .values_list("id", flat=True)
            .first()
        )
        if first_path:
            first_course = (
                Course.objects.filter(path_id=first_path)
                .order_by("order", "id")
                .values_list("id", flat=True)
                .first()
            )
            if first_course:
                start_here = {"path_id": first_path, "course_id": first_course}
    return {"resume": resume, "start_here": start_here}


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def whats_next(request):
    """Return the highest-value next action for the dashboard journey card."""
    user = request.user
    _backfill_mastery_from_completed_sections(user)

    due_queue = _review_queue_payload(request)
    if due_queue:
        first = due_queue[0]
        return Response(
            {
                "type": "review",
                "title": f"{len(due_queue)} review{'s' if len(due_queue) != 1 else ''} due",
                "subtitle": f"Keep your {first.get('skill') or 'core'} mastery warm.",
                "action_route": _route_for_next_step(
                    {
                        "type": "review",
                        "target_id": first.get("exercise_id"),
                        "course_id": first.get("course_id"),
                    },
                    first.get("skill"),
                ),
                "analytics_event": "dashboard_whats_next_click",
                "source": "review_queue",
            }
        )

    masteries = list(
        Mastery.objects.filter(user=user, course__isnull=False, legacy=False)
        .select_related("course", "course__path")
        .order_by("proficiency", "skill")
    )
    if masteries:
        indexes = _build_next_step_indexes(user, masteries)
        now = timezone.now()
        mastery_items = []
        for mastery in masteries:
            is_due_now = bool(mastery.due_at and mastery.due_at <= now)
            next_step = _resolve_next_step_for_skill(
                mastery=mastery,
                is_due_now=is_due_now,
                review_exercise_id=None,
                indexes=indexes,
            )
            mastery_items.append((mastery, next_step))

        mastery, next_step = mastery_items[0]
        step_type = next_step.get("type") or "practice"
        titles = {
            "lesson": f"Continue {mastery.course.title}",
            "quiz": f"Take the {mastery.course.title} quiz",
            "practice": f"Practice {mastery.skill}",
            "review": f"Review {mastery.skill}",
            "tutor": f"Ask Garzoni about {mastery.skill}",
        }
        subtitles = {
            "lesson": "Pick up the next lesson in your learning path.",
            "quiz": "Check your understanding before moving on.",
            "practice": "A short exercise session will reinforce this skill.",
            "review": "A quick review will protect your streak.",
            "tutor": "Get a guided explanation from your coach.",
        }
        return Response(
            {
                "type": step_type,
                "title": titles.get(step_type, f"Keep improving {mastery.skill}"),
                "subtitle": subtitles.get(step_type, "Continue your learning journey."),
                "action_route": _route_for_next_step(next_step, mastery.skill),
                "analytics_event": "dashboard_whats_next_click",
                "source": "mastery_summary",
                "skill": mastery.skill,
                "course_id": mastery.course_id,
                "next_step": next_step,
            }
        )

    tool_event = _latest_tool_open_event(user)
    if tool_event:
        metadata = tool_event.metadata or {}
        tool_name = metadata.get("tool_name") or metadata.get("tool_slug") or "that tool"
        return Response(
            {
                "type": "tool_followup",
                "title": f"Learn the idea behind {tool_name}",
                "subtitle": "Turn your tool session into a learning step.",
                "action_route": metadata.get("lesson_route")
                or metadata.get("exercise_route")
                or "/all-topics",
                "analytics_event": "dashboard_whats_next_click",
                "source": "tool_open",
                "tool_slug": metadata.get("tool_slug"),
            }
        )

    progress = _progress_summary_payload(user)
    resume = progress.get("resume")
    if resume:
        return Response(
            {
                "type": "resume",
                "title": f"Continue {resume.get('course_title') or 'your course'}",
                "subtitle": "Pick up where you left off.",
                "action_route": f"/flow/{resume['course_id']}",
                "analytics_event": "dashboard_whats_next_click",
                "source": "progress_summary",
                "course_id": resume["course_id"],
            }
        )

    start_here = progress.get("start_here")
    if start_here:
        return Response(
            {
                "type": "start",
                "title": "Start your first lesson",
                "subtitle": "Build momentum with a short guided course.",
                "action_route": f"/flow/{start_here['course_id']}",
                "analytics_event": "dashboard_whats_next_click",
                "source": "progress_summary",
                "course_id": start_here["course_id"],
            }
        )

    return Response(
        {
            "type": "explore",
            "title": "Choose your next topic",
            "subtitle": "Browse the course library and start learning.",
            "action_route": "/all-topics",
            "analytics_event": "dashboard_whats_next_click",
            "source": "fallback",
        }
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def next_exercise(request):
    """Return the next recommended exercise based on mastery gaps and recent attempt."""
    last_exercise_id = request.data.get("last_exercise_id")
    last_correct = request.data.get("last_correct")

    due_queue = _review_queue_payload(request)
    if due_queue:
        return Response(
            {
                "exercise_id": due_queue[0]["exercise_id"],
                "reason": "review_due",
            }
        )

    completed_ids = set(
        UserExerciseProgress.objects.filter(user=request.user, completed=True).values_list(
            "exercise_id", flat=True
        )
    )

    if last_exercise_id and not last_correct:
        try:
            last_id_int = int(last_exercise_id)
        except (TypeError, ValueError):
            last_id_int = None
        if last_id_int and learner_can_access_exercise(request.user, last_id_int):
            retry = Exercise.objects.only(*EXERCISE_SAFE_FIELDS).filter(id=last_id_int).first()
            if retry:
                return Response({"exercise_id": retry.id, "reason": "remediate"})

    learner_qs = apply_learner_exercise_filters(
        Exercise.objects.only(*EXERCISE_SAFE_FIELDS),
        request.user,
    )
    next_available = learner_qs.exclude(id__in=completed_ids).order_by("difficulty", "id").first()
    if next_available:
        return Response({"exercise_id": next_available.id, "reason": "fresh"})

    fallback = learner_qs.order_by("-created_at").first()
    if fallback:
        return Response({"exercise_id": fallback.id, "reason": "fallback"})

    logger.info("next_exercise_not_found", extra={"user_id": request.user.id})
    return Response({"error": "No exercises available"}, status=404)


class PersonalizedPathView(APIView):
    """Generate and return personalized recommendations with metadata."""

    permission_classes = [IsAuthenticated]

    def _personalized_path_enabled(self, user) -> bool:
        entitlements = get_entitlements_for_user(user)
        feature = (entitlements.get("features") or {}).get("personalized_path") or {}
        return bool(feature.get("enabled", False))

    def get(self, request):
        try:
            user = request.user
            language = get_request_language(request)
            user_profile = UserProfile.objects.get(user=user)
            personalized_path_enabled = self._personalized_path_enabled(user)
            allowed_path_ids = _allowed_path_ids(user)
            force_refresh = str(request.query_params.get("refresh", "")).lower() in {
                "1",
                "true",
                "yes",
            }

            if not self._has_completed_questionnaire(user):
                return Response(
                    {
                        "error": "Please complete onboarding to unlock your personalized path.",
                        "redirect": "/onboarding",
                    },
                    status=400,
                )

            if self._should_regenerate(
                user_profile, user, allowed_path_ids, force_refresh
            ) or self._needs_romanian_reasons(user_profile, language):
                self.generate_recommendations(
                    user_profile=user_profile,
                    user=user,
                    allowed_path_ids=allowed_path_ids,
                    language=language,
                )

            courses = (
                Course.objects.filter(
                    id__in=user_profile.recommended_courses,
                    path_id__in=allowed_path_ids,
                    is_active=True,
                )
                .select_related("path")
                # CourseSerializer nests lessons -> sections, and each row resolves a
                # translation. Without these the view issued 654 queries per request.
                .prefetch_related(
                    "translations",
                    "path__translations",
                    "lessons__translations",
                    "lessons__sections__translations",
                )
                .order_by("path__sort_order", "order", "id")
            )
            serializer = CourseSerializer(courses, many=True, context={"request": request})
            payload_courses = serializer.data

            answers = self._get_onboarding_answers(user)
            mastery_boosts = self._get_low_mastery_boosts(user)
            course_ids = [c.id for c in courses]
            # The payload's path_title is translated; _path_key matches English words.
            path_titles = {c.id: c.path.title if c.path else "" for c in courses}

            # Load PathPlan reasons (AI-generated per course)
            path_plan_reasons: dict[int, str] = {}
            try:
                from education.models import PathPlan

                for pp in PathPlan.objects.filter(user=user, course_id__in=course_ids):
                    path_plan_reasons[pp.course_id] = (
                        pp.reason_ro if language == "ro" else pp.reason
                    )
            except Exception:
                logger.warning(
                    "path_plan_reasons lookup failed for user_id=%s", user.id, exc_info=True
                )
            sections_total_map = progress_calc.published_section_totals(course_ids)
            progress_by_course = {}
            for progress in UserProgress.objects.filter(
                user=user,
                course_id__in=course_ids,
            ).prefetch_related("completed_sections", "completed_lessons"):
                # Section-based, published-only — same source of truth as
                # progress_summary (education.progress).
                cached_lessons = list(progress.completed_lessons.all())
                completed_sections = progress_calc.completed_published_section_count(progress)
                progress_by_course[progress.course_id] = {
                    "completed_sections": completed_sections,
                    "completed_lessons": len(cached_lessons),
                    "completed_lesson_ids": {l.id for l in cached_lessons},
                }

            # Batch-load all lessons for all courses in one query to avoid
            # an N+1 from calling _next_lesson_title() per course.
            lessons_by_course: dict = {}
            for row in (
                Lesson.objects.filter(course_id__in=course_ids)
                .order_by("course_id", "id")
                .values("course_id", "id", "title")
            ):
                lessons_by_course.setdefault(row["course_id"], []).append(row)

            progress_values = []
            for idx, item in enumerate(payload_courses):
                course_id = int(item.get("id") or 0)
                progress_meta = progress_by_course.get(
                    course_id,
                    {
                        "completed_sections": 0,
                        "completed_lessons": 0,
                        "completed_lesson_ids": set(),
                    },
                )
                total_lessons = int(item.get("total_lessons") or 0)
                completed_lessons = int(progress_meta.get("completed_lessons") or 0)
                total_sections = int(sections_total_map.get(course_id, 0))
                completed_sections = int(progress_meta.get("completed_sections") or 0)
                # Section-based percent — matches progress_summary and the in-flow
                # "x / y sections" counter, so the journey ring can't disagree.
                completion_percent = progress_calc.course_percent(
                    completed_sections, total_sections
                )
                if total_sections > 0:
                    progress_values.append(completion_percent)
                path_key = self._path_key(path_titles.get(course_id, ""))
                completed_ids = progress_meta.get("completed_lesson_ids") or set()
                lesson_titles = {row["id"]: row["title"] for row in item.get("lessons") or []}
                next_lesson_title = next(
                    (
                        lesson_titles.get(r["id"]) or r["title"]
                        for r in lessons_by_course.get(course_id, [])
                        if r["id"] not in completed_ids
                    ),
                    None,
                )
                item["completion_percent"] = completion_percent
                item["estimated_minutes"] = max(total_lessons * 4, 8)
                # Use AI-generated reason from PathPlan if available; fallback to static
                ai_reason = path_plan_reasons.get(course_id, "")
                item["reason"] = ai_reason or self._build_course_reason(
                    path_key, answers, mastery_boosts, language
                )
                item["locked"] = False
                item["priority_rank"] = idx + 1
                item["completed_lessons"] = completed_lessons
                item["total_lessons"] = total_lessons
                item["completed_sections"] = completed_sections
                item["total_sections"] = total_sections
                item["next_lesson_title"] = next_lesson_title
                starter_tasks = (
                    [
                        "Complete the first section to unlock momentum.",
                        "Watch or read one concept, then answer one exercise.",
                        "Finish one lesson to mark this course as in progress.",
                    ]
                    if completed_sections == 0
                    else []
                )
                item["starter_tasks"] = (
                    [to_romanian(task) for task in starter_tasks]
                    if language == "ro"
                    else starter_tasks
                )

            generated_at_dt = user_profile.recommendations_generated_at or timezone.now()
            overall_completion = round(
                (sum(progress_values) / len(progress_values)) if progress_values else 0.0, 1
            )
            response_payload = {
                "courses": payload_courses,
                "meta": {
                    "generated_at": generated_at_dt.isoformat(),
                    "onboarding_goals": self._extract_onboarding_goals(answers, language),
                    "refresh_available": generated_at_dt
                    <= timezone.now() - timezone.timedelta(minutes=1),
                    "overall_completion": overall_completion,
                    "preview": False,
                },
                "review_queue": self._skills_to_reinforce(user),
                "message": "Recommended courses based on your goals, progress, and mastery.",
            }

            if not personalized_path_enabled:
                # Free "founding taste": the first tile is fully playable so a
                # starter can actually experience the personalized path; every
                # tile after it is locked, so advancing to tile 2 hits the
                # upgrade paywall (locked tap → /subscriptions on web & mobile).
                preview_courses = response_payload["courses"][:5]
                for idx, item in enumerate(preview_courses):
                    item["locked"] = idx != 0
                response_payload["courses"] = preview_courses
                response_payload["meta"]["preview"] = True
                response_payload["meta"]["free_unlocked_count"] = 1 if preview_courses else 0
                upgrade_prompt = (
                    "Finish your first climb free — unlock the full personalized "
                    "path with Plus or Pro."
                )
                response_payload["upgrade_prompt"] = (
                    to_romanian(upgrade_prompt) if language == "ro" else upgrade_prompt
                )
                response_payload["message"] = (
                    "Your first tile is unlocked. Upgrade to continue the climb."
                )

            response = Response(response_payload, status=200)
            response["Cache-Control"] = "no-store, max-age=0"
            return response
        except Exception as exc:
            logger.critical("Critical error in personalized path: %s", str(exc), exc_info=True)
            return Response(
                {
                    "error": "We're having trouble generating recommendations. Our team has been notified."
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

    def _build_mastery_context(self, user) -> str:
        """Compact mastery summary for GPT path ranking."""
        try:
            top = list(
                Mastery.objects.filter(user=user)
                .order_by("-proficiency")
                .values("skill", "proficiency")[:5]
            )
            weak = list(
                Mastery.objects.filter(user=user)
                .order_by("proficiency")
                .values("skill", "proficiency")[:5]
            )
            parts = []
            if top:
                parts.append(
                    "Strong: " + ", ".join(f"{s['skill']}({s['proficiency']})" for s in top)
                )
            if weak:
                parts.append(
                    "Weak: " + ", ".join(f"{s['skill']}({s['proficiency']})" for s in weak)
                )
            return ". ".join(parts)
        except Exception:
            return ""

    def _input_hash(self, answers: dict, mastery_context: str) -> str:
        import hashlib
        import json

        data = json.dumps({"answers": answers, "mastery": mastery_context}, sort_keys=True)
        return hashlib.md5(data.encode()).hexdigest()[:16]

    # path_input_hash ends with this once PathPlan.reason_ro has been filled in. It stays on
    # from then on, so someone using both languages does not trigger a new AI call per switch.
    _RO_TAG = ":ro"

    def _needs_romanian_reasons(self, user_profile, language):
        return language == "ro" and not (user_profile.path_input_hash or "").endswith(self._RO_TAG)

    def _add_romanian_reasons(self, user_profile, user, answers, mastery_context):
        """Fill in reason_ro for the current plan, leaving its courses and order alone."""
        from education.models import PathPlan

        plans = list(
            PathPlan.objects.filter(
                user=user, course_id__in=user_profile.recommended_courses
            ).select_related("course__path")
        )
        paths = {p.course.path_id: p.course.path for p in plans if p.course.path}
        ranked = generate_path_recommendations(
            answers=answers,
            paths=[
                {"title": p.title or "", "description": p.description or ""} for p in paths.values()
            ],
            mastery_context=mastery_context,
            bilingual=True,
        )
        reasons = {r["title"]: r.get("reason_ro") or "" for r in ranked if r.get("title")}
        for plan in plans:
            plan.reason_ro = reasons.get(plan.course.path.title if plan.course.path else "", "")
        PathPlan.objects.bulk_update(plans, ["reason_ro"])

    def generate_recommendations(self, user_profile, user, allowed_path_ids, language="en"):
        import hashlib
        import json as _json

        answers = self._get_onboarding_answers(user)
        mastery_boosts = self._get_low_mastery_boosts(user)
        mastery_context = self._build_mastery_context(user)
        input_hash = self._input_hash(answers, mastery_context)

        stored_hash = user_profile.path_input_hash or ""
        has_romanian = stored_hash.endswith(self._RO_TAG)
        bilingual = language == "ro" or has_romanian

        # Skip LLM call if inputs unchanged since last generation
        if (
            stored_hash.removesuffix(self._RO_TAG) == input_hash
            and user_profile.recommended_courses
            and user_profile.recommendations_generated_at
        ):
            if bilingual and not has_romanian:
                try:
                    self._add_romanian_reasons(user_profile, user, answers, mastery_context)
                except Exception as exc:
                    logger.warning("path_romanian_reasons_failed user=%s err=%s", user.id, exc)
                # Marked even on failure: the built-in Romanian reason shows meanwhile, and
                # the next change in goals or skills asks again.
                user_profile.path_input_hash = input_hash + self._RO_TAG
                user_profile.save(update_fields=["path_input_hash"])
                return
            logger.debug("path_regen_skipped user=%s hash_unchanged", user.id)
            return

        sorted_paths = None
        gpt_reasons: dict[str, str] = {}
        gpt_reasons_ro: dict[str, str] = {}

        # GPT-based ranking with mastery context
        if answers or mastery_context:
            paths_qs = list(
                Path.objects.filter(id__in=allowed_path_ids).order_by("sort_order", "id")
            )
            path_dicts = [
                {"title": p.title or "", "description": p.description or ""} for p in paths_qs
            ]
            try:
                ranked = generate_path_recommendations(
                    answers=answers,
                    paths=path_dicts,
                    mastery_context=mastery_context,
                    bilingual=bilingual,
                )
            except Exception as exc:
                logger.warning("path_gpt_rank_failed user=%s err=%s", user.id, exc)
                ranked = []
            if ranked:
                title_to_path = {p.title: p for p in paths_qs}
                ordered = [
                    title_to_path[r["title"]] for r in ranked if r.get("title") in title_to_path
                ]
                gpt_reasons = {r["title"]: r.get("reason", "") for r in ranked if r.get("title")}
                gpt_reasons_ro = {
                    r["title"]: r.get("reason_ro") or "" for r in ranked if r.get("title")
                }
                seen = {p.id for p in ordered}
                ordered += [p for p in paths_qs if p.id not in seen]
                sorted_paths = ordered

        # Fallback: keyword weight matching
        if sorted_paths is None:
            weights = (
                self.calculate_onboarding_path_weights(answers) if answers else defaultdict(int)
            )
            for key, boost in mastery_boosts.items():
                weights[key] += boost
            sorted_paths = self.get_sorted_paths(weights, allowed_path_ids)

        recommended_courses = self.get_recommended_courses(sorted_paths, allowed_path_ids)
        user_profile.recommended_courses = [c.id for c in recommended_courses]
        user_profile.recommendations_generated_at = timezone.now()

        update_fields = ["recommended_courses", "recommendations_generated_at"]

        # Store the input hash to enable short-circuit on next call
        if hasattr(user_profile, "path_input_hash"):
            user_profile.path_input_hash = input_hash + (self._RO_TAG if bilingual else "")
            update_fields.append("path_input_hash")

        user_profile.save(update_fields=update_fields)

        # Persist enriched per-course reasons in PathPlan
        try:
            from education.models import PathPlan

            for idx, course in enumerate(recommended_courses):
                path_title = course.path.title if course.path else ""
                reason = gpt_reasons.get(path_title, "") or gpt_reasons.get(course.title, "")
                PathPlan.objects.update_or_create(
                    user=user,
                    course=course,
                    defaults={
                        "rank": idx + 1,
                        "reason": reason,
                        "reason_ro": gpt_reasons_ro.get(path_title, "")
                        or gpt_reasons_ro.get(course.title, ""),
                    },
                )
        except Exception as exc:
            logger.debug("pathplan_save_error: %s", exc)

    def _should_regenerate(self, user_profile, user, allowed_path_ids, force_refresh=False):
        if force_refresh:
            return True
        if not user_profile.recommended_courses or not user_profile.recommendations_generated_at:
            return True
        if user_profile.recommendations_generated_at <= timezone.now() - timezone.timedelta(days=1):
            return True
        if UserProgress.objects.filter(
            user=user,
            course_id__in=user_profile.recommended_courses,
            is_course_complete=True,
        ).exists():
            return True
        return not Course.objects.filter(
            id__in=user_profile.recommended_courses,
            path_id__in=allowed_path_ids,
            is_active=True,
        ).exists()

    def _get_onboarding_answers(self, user):
        progress = QuestionnaireProgress.objects.filter(user=user).first()
        if not progress or not progress.answers:
            return {}
        return progress.answers

    def calculate_onboarding_path_weights(self, answers):
        weights = defaultdict(int)
        # primary_goal is a multi-select on mobile (list, first = primary) and a
        # scalar on web. The primary goal keeps its full weight; additional
        # selected goals get a lighter boost so the path still leads with the
        # user's #1 priority.
        for idx, goal in enumerate(answer_values(answers.get("primary_goal"))):
            if goal in ("budget", "debt", "savings", "invest"):
                weights[goal] += 4 if idx == 0 else 2

        biggest_challenge = primary_answer(answers.get("biggest_challenge"))
        if biggest_challenge == "overspending":
            weights["budget"] += 3
            weights["savings"] += 1
        elif biggest_challenge == "no_plan":
            weights["budget"] += 2
        elif biggest_challenge == "debt":
            weights["debt"] += 3
        elif biggest_challenge == "confidence":
            weights["invest"] += 2
        return weights

    def get_sorted_paths(self, weights, allowed_path_ids):
        keyword_map = {
            "budget": ["budget", "budgeting", "spending", "cash"],
            "debt": ["debt", "credit"],
            "savings": ["savings", "saving", "emergency"],
            "invest": [
                "invest",
                "investing",
                "stocks",
                "portfolio",
                "real estate",
                "crypto",
                "forex",
            ],
        }
        paths = list(Path.objects.filter(id__in=allowed_path_ids).order_by("sort_order", "id"))
        scored = []
        for path in paths:
            title = (path.title or "").lower()
            score = 0
            for key, keywords in keyword_map.items():
                if any(k in title for k in keywords):
                    score += weights.get(key, 0)
            scored.append((path, score))
        scored.sort(key=lambda pair: pair[1], reverse=True)
        return [path for path, _ in scored]

    def get_recommended_courses(self, sorted_paths, allowed_path_ids):
        recommended_courses = []
        try:
            for path in sorted_paths[:3]:
                recommended_courses.extend(
                    Course.objects.filter(path=path, is_active=True).order_by("order", "id")[:2]
                )
            if len(recommended_courses) < 10:
                recommended_courses.extend(
                    Course.objects.filter(is_active=True, path_id__in=allowed_path_ids)
                    .exclude(id__in=[c.id for c in recommended_courses])
                    .order_by("path__sort_order", "order", "id")[: 10 - len(recommended_courses)]
                )
            return recommended_courses[:10]
        except Exception as exc:
            logger.error("Course fetch error: %s", str(exc))
            return list(
                Course.objects.filter(is_active=True, path_id__in=allowed_path_ids).order_by(
                    "path__sort_order", "order", "id"
                )[:10]
            )

    def _path_key(self, value: str):
        title = (value or "").lower()
        if any(k in title for k in ["budget", "cash", "spend"]):
            return "budget"
        if any(k in title for k in ["debt", "credit"]):
            return "debt"
        if any(k in title for k in ["saving", "emergency"]):
            return "savings"
        if any(
            k in title for k in ["invest", "stock", "portfolio", "real estate", "crypto", "forex"]
        ):
            return "invest"
        return "general"

    def _get_low_mastery_boosts(self, user):
        boosts = defaultdict(int)
        for mastery in Mastery.objects.filter(user=user, proficiency__lt=30):
            boosts[self._path_key(mastery.skill)] += 2
        return boosts

    def _extract_onboarding_goals(self, answers, language="en"):
        goal_labels_ro = {
            "budget": "Buget",
            "debt": "Datorii",
            "savings": "Economii",
            "invest": "Investiții",
            "overspending": "Controlul cheltuielilor",
            "no_plan": "Planificare financiară",
            "confidence": "Încredere în investiții",
        }
        goal_labels = {
            "budget": "Budgeting",
            "debt": "Debt",
            "savings": "Savings",
            "invest": "Investing",
            "overspending": "Spending control",
            "no_plan": "Financial planning",
            "confidence": "Investing confidence",
        }
        goals = []
        seen = set()
        for key in ("primary_goal", "biggest_challenge"):
            # Answers may be a list (mobile multi-select) or scalar (web).
            for raw in answer_values(answers.get(key)):
                value = raw.strip().lower()
                if not value:
                    continue
                label = goal_labels.get(value, value.replace("_", " ").title())
                if language == "ro":
                    label = goal_labels_ro.get(value) or goal_label(value, label, language)
                dedupe_key = label.lower()
                if dedupe_key in seen:
                    continue
                seen.add(dedupe_key)
                goals.append(label)
        return goals

    def _build_course_reason(self, path_key, answers, mastery_boosts, language="en"):
        romanian = language == "ro"
        if mastery_boosts.get(path_key, 0) >= 2:
            reason = "Recommended to reinforce one of your weakest skills."
            return to_romanian(reason) if romanian else reason
        primary_goal = str(primary_answer(answers.get("primary_goal")) or "")
        if primary_goal:
            if romanian:
                goals = self._extract_onboarding_goals({"primary_goal": primary_goal}, language)
                return f"Se potrivește cu obiectivul tău: {', '.join(goals)}."
            return f"Matches your onboarding goal: {primary_goal}."
        reason = "Recommended to build a balanced money foundation."
        return to_romanian(reason) if romanian else reason

    def _skills_to_reinforce(self, user):
        items = []
        for mastery in Mastery.objects.filter(
            user=user, due_at__lte=timezone.now(), proficiency__gte=20
        ).order_by("due_at")[:6]:
            items.append(
                {
                    "skill": mastery.skill,
                    "proficiency": mastery.proficiency,
                    "due_at": mastery.due_at.isoformat() if mastery.due_at else None,
                    "level_band": _mastery_level_band(mastery.proficiency),
                    "level_label": _mastery_level_label(mastery.proficiency),
                }
            )
        return items

    def _next_lesson_title(self, course_id, completed_lesson_ids):
        next_lesson = (
            Lesson.objects.filter(course_id=course_id)
            .exclude(id__in=list(completed_lesson_ids))
            .order_by("id")
            .first()
        )
        return next_lesson.title if next_lesson else None

    def _has_completed_questionnaire(self, user):
        progress = QuestionnaireProgress.objects.filter(user=user).first()
        return bool(progress and progress.status == "completed")


class PersonalizedPathRefreshView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        try:
            user = request.user
            path_view = PersonalizedPathView()
            if not path_view._has_completed_questionnaire(user):
                return Response(
                    {
                        "error": "Please complete onboarding to unlock your personalized path.",
                        "redirect": "/onboarding",
                    },
                    status=400,
                )
            user_profile = UserProfile.objects.get(user=request.user)
            allowed_path_ids = _allowed_path_ids(request.user)
            path_view.generate_recommendations(
                user_profile=user_profile,
                user=request.user,
                allowed_path_ids=allowed_path_ids,
                language=get_request_language(request),
            )
            personalized_path_enabled = path_view._personalized_path_enabled(user)
            return Response(
                {
                    "status": "ok",
                    "generated_at": (
                        user_profile.recommendations_generated_at or timezone.now()
                    ).isoformat(),
                    "preview": not personalized_path_enabled,
                },
                status=200,
            )
        except Exception as exc:
            logger.error(
                "personalized_path_refresh_failed user_id=%s err=%s", request.user.id, str(exc)
            )
            return Response({"error": "Unable to refresh recommendations right now."}, status=500)
