/** Structural subset of FlowItem, so the rules stay testable without the hook. */
type StepLike = {
  kind: "section" | "lesson-text";
  lessonId: number;
  isCompleted?: boolean;
  section?: {
    content_type?: string;
    exercise_type?: string;
    exercise_data?: Record<string, unknown>;
  };
};

/** Which of a lesson's exercises earns the reminder ask. */
const REMINDER_ASK_EXERCISE = 2;

function isExercise(item: StepLike | null | undefined): boolean {
  const s = item?.section;
  return Boolean(s && (s.content_type === "exercise" || s.exercise_type));
}

/**
 * True on the lesson's second exercise. Growth audit 2026-11: the ask used to
 * wait for the lesson end, which 1 of 11 recent starters reached; about half got
 * this far.
 */
export function isReminderAskStep(
  items: readonly StepLike[],
  index: number,
): boolean {
  const item = items[index];
  if (!isExercise(item)) return false;
  const nth = items
    .slice(0, index + 1)
    .filter((i) => i.lessonId === item.lessonId && isExercise(i)).length;
  return nth === REMINDER_ASK_EXERCISE;
}

/** A correct answer with something to explain waits for Continue. */
export function hasExplanation(item: StepLike | null | undefined): boolean {
  const text = item?.section?.exercise_data?.explanation;
  return typeof text === "string" && text.trim().length > 0;
}

/** Whether `index` closes its lesson. */
export function isLessonEnd(
  items: readonly StepLike[],
  index: number,
): boolean {
  return items[index + 1]?.lessonId !== items[index]?.lessonId;
}

/**
 * Questions still unanswered when the learner reaches `endIndex`: the lesson's
 * own, or the whole course's when that step is the course's last.
 */
export function openQuestions(
  items: readonly StepLike[],
  endIndex: number,
): number[] {
  const courseEnd = endIndex >= items.length - 1;
  const lessonId = items[endIndex]?.lessonId;
  return items.flatMap((item, i) =>
    i <= endIndex &&
    isExercise(item) &&
    !item.isCompleted &&
    (courseEnd || item.lessonId === lessonId)
      ? [i]
      : [],
  );
}
