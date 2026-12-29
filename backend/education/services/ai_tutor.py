"""
AI Tutor service — OpenAI SDK, exercise feedback/hints, path recommendations,
checkpoint question generation.

All public functions degrade gracefully (return None / []) on failure.
"""

from __future__ import annotations

import json
import logging
from typing import Any, Dict, Generator, List, Optional

from django.conf import settings

from support.prompts.tutor import (
    FEEDBACK_SYSTEM,
    HINT_SYSTEM,
    PATH_SYSTEM,
    PATH_SYSTEM_BILINGUAL,
    QUIZ_SYSTEM,
    PRACTICE_QUESTION_SYSTEM,
    answer_language,
)

logger = logging.getLogger(__name__)

# OpenAI HTTP timeouts (seconds) — single place; no Railway env vars required.
_SYNC_BLOCKING_TIMEOUT_SEC = 3.0  # feedback, hints — request/response, must fail fast
_SYNC_BACKGROUND_TIMEOUT_SEC = 15.0  # nudge — Celery batch, no user waiting
_SYNC_HEAVY_TIMEOUT_SEC = 180.0  # path ranking, coach brief, checkpoints, exercise explain
_STREAM_TIMEOUT_SEC = 90.0
_SYNC_MAX_RETRIES = 0


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


def _get_client():
    from openai import OpenAI

    return OpenAI(api_key=settings.OPENAI_API_KEY)


def _sync_openai_client():
    """Non-streaming calls: no SDK retries (avoids stacked timeouts on slow completions)."""
    from openai import OpenAI

    return OpenAI(api_key=settings.OPENAI_API_KEY, max_retries=_SYNC_MAX_RETRIES)


def _default_model() -> str:
    # Was `OPENAI_ALLOWED_MODELS_CSV[0]`, which made the whitelist double as the
    # default — reordering the allowed list silently changed which model every
    # learner got. The default is its own setting now.
    return getattr(settings, "OPENAI_MODEL_ASSISTANT", "gpt-4.1-mini")


def _resolve_model(model: Optional[str]) -> str:
    """
    Honour a caller-supplied model only if it is on the whitelist.

    OPENAI_ALLOWED_MODELS_CSV is documented as payload validation, but nothing
    ever checked it — it was only read for `allowed[0]` as the default. Nothing
    passes a model today; this keeps that true if something starts to.
    """
    default = _default_model()
    # The configured default is always allowed. Deployments still carry a stale
    # OPENAI_ALLOWED_MODELS_CSV from the gpt-4o era, and callers that pass
    # `_default_model()` explicitly must not trip the guard against it.
    if not model or model == default:
        return default
    allowed = getattr(settings, "OPENAI_ALLOWED_MODELS_CSV", None) or []
    if allowed and model not in allowed:
        logger.warning(
            "[ai_tutor] model %r not in OPENAI_ALLOWED_MODELS_CSV — using %s", model, default
        )
        return default
    return model


def _post(
    messages: List[Dict],
    model: Optional[str] = None,
    temperature: float = 0.4,
    max_tokens: int = 512,
    *,
    timeout: Optional[float] = None,
) -> Optional[str]:
    """Single-turn synchronous call via SDK. Returns content string or None.

    Default ``timeout`` is short (feedback/hints). Pass ``timeout=_SYNC_HEAVY_TIMEOUT_SEC`` for
    path ranking, coach brief, checkpoints, exercise explain.
    """
    if not getattr(settings, "OPENAI_API_KEY", ""):
        logger.error("[ai_tutor] OPENAI_API_KEY not configured")
        return None
    effective_timeout = float(timeout) if timeout is not None else _SYNC_BLOCKING_TIMEOUT_SEC
    try:
        client = _sync_openai_client()
        resp = client.chat.completions.create(
            model=_resolve_model(model),
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            timeout=effective_timeout,
        )
        return (resp.choices[0].message.content or "").strip() or None
    except Exception as exc:
        logger.warning("[ai_tutor] API error: %s", exc)
        return None


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


def generate_feedback(
    *,
    exercise_question: str,
    correct_answer: Any,
    user_answer: Any,
    is_correct: bool,
    exercise_type: str,
    misconception_tags: Optional[List] = None,
    error_patterns: Optional[List] = None,
    proficiency: int = 50,
    language: str = "en",
) -> Optional[str]:
    if is_correct:
        return None

    tags = ", ".join(str(t) for t in (misconception_tags or [])) or "none"
    patterns = ", ".join(str(p) for p in (error_patterns or [])) or "none"
    prompt = (
        f"Exercise type: {exercise_type}\n"
        f"Question: {exercise_question}\n"
        f"Correct answer: {correct_answer}\n"
        f"Student answered: {user_answer}\n"
        f"Known misconception tags: {tags}\n"
        f"Known error patterns: {patterns}\n"
        f"Student proficiency: {proficiency}/100\n\n"
        "Give targeted feedback to help the student understand what went wrong."
    )
    return _post(
        [
            {"role": "system", "content": FEEDBACK_SYSTEM + answer_language(language)},
            {"role": "user", "content": prompt},
        ],
        temperature=0.3,
        max_tokens=150,
    )


def generate_hint(
    *,
    exercise_question: str,
    exercise_type: str,
    correct_answer: Any,
    attempt_number: int,
    user_answer_so_far: Any = None,
    misconception_tags: Optional[List] = None,
    error_patterns: Optional[List] = None,
    language: str = "en",
) -> Optional[str]:
    tags = ", ".join(str(t) for t in (misconception_tags or [])) or "none"
    patterns = ", ".join(str(p) for p in (error_patterns or [])) or "none"
    prompt = (
        f"Exercise type: {exercise_type}\n"
        f"Question: {exercise_question}\n"
        f"Attempt number: {attempt_number}\n"
        f"Student's current answer: {user_answer_so_far}\n"
        f"Known misconception tags: {tags}\n"
        f"Known error patterns: {patterns}\n\n"
        "Give the appropriate level of hint for this attempt."
    )
    return _post(
        [
            {"role": "system", "content": HINT_SYSTEM + answer_language(language)},
            {"role": "user", "content": prompt},
        ],
        temperature=0.4,
        max_tokens=120,
    )


def chat_stream(
    *,
    message: str,
    lesson_title: str,
    exercise_question: str,
    correct_answer: Any,
    proficiency: int,
    conversation_history: List[Dict],
) -> Generator[str, None, None]:
    """Stream SSE token chunks for the conversational tutor."""
    if not getattr(settings, "OPENAI_API_KEY", ""):
        yield "I'm not available right now. Please try again later."
        return

    from support.prompts.tutor import TUTOR_SYSTEM

    system = (
        TUTOR_SYSTEM
        + f"\n\nStudent context: studying '{lesson_title}' at proficiency {proficiency}/100."
        + f"\nCurrent exercise: {exercise_question or 'no specific exercise'}"
        + "\nAnswer context (DO NOT reveal directly): "
        + str(correct_answer or "n/a")
    )

    messages: List[Dict] = [{"role": "system", "content": system}]
    for turn in (conversation_history or [])[-10:]:
        role = turn.get("role")
        content = turn.get("content")
        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": str(content)})
    messages.append({"role": "user", "content": message})

    try:
        client = _get_client()
        stream = client.chat.completions.create(
            model=_default_model(),
            messages=messages,
            temperature=0.6,
            max_tokens=300,
            stream=True,
            timeout=_STREAM_TIMEOUT_SEC,
        )
        for chunk in stream:
            token = (chunk.choices[0].delta.content or "") if chunk.choices else ""
            if token:
                yield token
    except Exception as exc:
        logger.error("[ai_tutor] stream error: %s", exc)
        yield "I had trouble responding. Please try again."


def generate_path_recommendations(
    *,
    answers: Dict[str, Any],
    paths: List[Dict[str, str]],
    mastery_context: Optional[str] = None,
    bilingual: bool = False,
) -> List[Dict[str, str]]:
    """
    Rank learning paths given onboarding answers and optional mastery context.
    Returns [{title, reason}, ...] or [] on failure; ``bilingual`` adds reason_ro.
    """
    if not answers or not paths:
        return []

    path_list = "\n".join(f"- {p['title']}: {p.get('description', '').strip()}" for p in paths)
    answers_text = json.dumps(answers, indent=2)
    extra = f"\nStudent mastery summary: {mastery_context}" if mastery_context else ""

    prompt = (
        f"Student onboarding answers:\n{answers_text}{extra}\n\n"
        f"Available learning paths:\n{path_list}\n\n"
        "Rank the paths from most to least relevant for this student."
    )
    raw = _post(
        [
            {"role": "system", "content": PATH_SYSTEM_BILINGUAL if bilingual else PATH_SYSTEM},
            {"role": "user", "content": prompt},
        ],
        temperature=0.2,
        max_tokens=1600 if bilingual else 600,
        timeout=_SYNC_HEAVY_TIMEOUT_SEC,
    )
    if not raw:
        return []
    try:
        result = json.loads(raw)
        if isinstance(result, list):
            return result
    except json.JSONDecodeError:
        logger.warning("[ai_tutor] path recommendation JSON parse failed: %.200s", raw)
    return []


def generate_checkpoint_questions(
    *,
    section_content: str,
    lesson_title: str,
    n: int = 3,
) -> List[Dict[str, Any]]:
    if not (section_content or "").strip():
        return []

    system = QUIZ_SYSTEM.format(n=n)
    prompt = (
        f"Lesson title: {lesson_title}\n\n"
        f"Content:\n{section_content[:3000]}\n\n"
        f"Generate {n} comprehension questions."
    )
    raw = _post(
        [
            {"role": "system", "content": system},
            {"role": "user", "content": prompt},
        ],
        temperature=0.5,
        max_tokens=900,
        timeout=_SYNC_HEAVY_TIMEOUT_SEC,
    )
    if not raw:
        return []
    try:
        result = json.loads(raw)
        if isinstance(result, list):
            return result
    except json.JSONDecodeError:
        logger.warning("[ai_tutor] checkpoint question JSON parse failed: %.200s", raw)
    return []


def generate_exercise_explanation(
    *,
    exercise_question: str,
    exercise_type: str,
    correct_answer: Any,
    user_answer: Any,
    skill: Optional[str] = None,
    proficiency: int = 50,
    language: str = "en",
) -> Optional[Dict[str, Any]]:
    """
    Generate a Socratic explanation for a wrong answer plus one follow-up practice question.
    Returns {"explanation": str, "practice_question": dict | None} or None on failure.
    """
    from support.prompts.tutor import EXERCISE_EXPLAIN_SYSTEM

    prompt = (
        f"Exercise type: {exercise_type}\n"
        f"Question: {exercise_question}\n"
        f"Correct answer: {correct_answer}\n"
        f"Student answered: {user_answer}\n"
        f"Skill: {skill or 'general finance'}\n"
        f"Student proficiency: {proficiency}/100\n\n"
        "Explain what went wrong using the Socratic method. End with one follow-up question."
    )
    explanation = _post(
        [
            {"role": "system", "content": EXERCISE_EXPLAIN_SYSTEM + answer_language(language)},
            {"role": "user", "content": prompt},
        ],
        temperature=0.4,
        max_tokens=300,
        timeout=_SYNC_HEAVY_TIMEOUT_SEC,
    )
    if not explanation:
        return None

    # Generate a follow-up practice question on the same skill
    practice = None
    if skill:
        difficulty = max(1, min(5, int(proficiency / 20)))
        system = PRACTICE_QUESTION_SYSTEM.format(
            skill=skill, difficulty=difficulty
        ) + answer_language(language)
        raw = _post(
            [
                {"role": "system", "content": system},
                {"role": "user", "content": f"Generate a practice question about {skill}."},
            ],
            temperature=0.6,
            max_tokens=400,
            timeout=_SYNC_HEAVY_TIMEOUT_SEC,
        )
        if raw:
            try:
                practice = json.loads(raw)
            except json.JSONDecodeError:
                practice = {"question": raw, "type": "open"}

    return {"explanation": explanation, "practice_question": practice}


def generate_coach_brief(*, user, language: str = "en") -> Optional[str]:
    """Generate a weekly coaching brief for a user."""
    from support.prompts.tutor import COACH_BRIEF_SYSTEM
    from education.models import Mastery, UserProgress
    from django.utils import timezone

    try:
        week_ago = timezone.now() - timezone.timedelta(days=7)

        # Gather stats
        completed_this_week = UserProgress.objects.filter(
            user=user,
            course_completed_at__gte=week_ago,
        ).count()

        weak_skills = list(
            Mastery.objects.filter(user=user)
            .order_by("proficiency")
            .values("skill", "proficiency")[:3]
        )
        streak = getattr(getattr(user, "profile", None), "streak", 0)

        profile = getattr(user, "profile", None)
        recommended = getattr(profile, "recommended_courses", []) if profile else []

        data = {
            "courses_completed_this_week": completed_this_week,
            "streak_days": streak,
            "weak_skills": weak_skills,
            "recommended_course_ids": recommended[:3],
        }

        try:
            from onboarding.answers import primary_answer
            from onboarding.models import QuestionnaireProgress

            q = QuestionnaireProgress.objects.filter(user=user).first()
            if q and q.answers:
                # May be a list (mobile multi-select); first element = primary.
                data["primary_goal"] = primary_answer(q.answers.get("primary_goal"))
        except Exception:
            # Best-effort context enrichment — coach brief still works without it.
            logger.debug("coach_brief primary_goal lookup failed", exc_info=True)

        return _post(
            [
                {"role": "system", "content": COACH_BRIEF_SYSTEM + answer_language(language)},
                {"role": "user", "content": json.dumps(data, indent=2)},
            ],
            temperature=0.7,
            max_tokens=350,
            timeout=_SYNC_HEAVY_TIMEOUT_SEC,
        )
    except Exception as exc:
        logger.error("[ai_tutor] coach_brief error: %s", exc)
        return None


def generate_push_nudge(*, user) -> Optional[str]:
    """Generate a personalised push notification message for a user."""
    from support.prompts.tutor import NUDGE_SYSTEM
    from education.models import Mastery, UserProgress
    from django.utils import timezone

    try:
        weak = Mastery.objects.filter(user=user).order_by("proficiency").first()
        streak = getattr(getattr(user, "profile", None), "streak", 0)
        plan = None
        try:
            from authentication.entitlements import get_user_plan

            plan = get_user_plan(user)
        except Exception:
            # Best-effort personalization — nudge still generates without plan context.
            logger.debug("push_nudge plan lookup failed", exc_info=True)

        context = {
            "streak": streak,
            "weakest_skill": weak.skill if weak else None,
            "weakest_skill_proficiency": weak.proficiency if weak else None,
            "plan": plan,
        }
        return _post(
            [
                {"role": "system", "content": NUDGE_SYSTEM},
                {"role": "user", "content": json.dumps(context)},
            ],
            temperature=0.8,
            max_tokens=40,
            timeout=_SYNC_BACKGROUND_TIMEOUT_SEC,
        )
    except Exception as exc:
        logger.error("[ai_tutor] nudge error: %s", exc)
        return None
