import {
  hasExplanation,
  isLessonEnd,
  isReminderAskStep,
  openQuestions,
} from "../exerciseSteps";

const text = (lessonId: number) => ({
  kind: "section" as const,
  lessonId,
  section: { content_type: "text" },
});
const exercise = (lessonId: number, explanation?: string) => ({
  kind: "section" as const,
  lessonId,
  section: { content_type: "exercise", exercise_data: { explanation } },
});

describe("isReminderAskStep", () => {
  // The short lesson 1: text, question, text, number, question, text.
  const items = [
    text(1),
    exercise(1),
    text(1),
    exercise(1),
    exercise(1),
    text(1),
    exercise(2),
    exercise(2),
  ];

  it("picks only each lesson's second exercise", () => {
    const asks = items.map((_, i) => isReminderAskStep(items, i));
    expect(asks.flatMap((ask, i) => (ask ? [i] : []))).toEqual([3, 7]);
  });

  it("is false outside the list", () => {
    expect(isReminderAskStep(items, 99)).toBe(false);
    expect(isReminderAskStep([], 0)).toBe(false);
  });
});

describe("hasExplanation", () => {
  it("needs real text", () => {
    expect(hasExplanation(exercise(1, "Because."))).toBe(true);
    expect(hasExplanation(exercise(1, "  "))).toBe(false);
    expect(hasExplanation(exercise(1))).toBe(false);
    expect(hasExplanation(text(1))).toBe(false);
    expect(hasExplanation(null)).toBe(false);
  });
});

describe("openQuestions", () => {
  const done = (lessonId: number) => ({
    ...exercise(lessonId),
    isCompleted: true,
  });
  const items = [text(1), exercise(1), done(1), text(2), exercise(2), text(2)];

  it("finds where lessons end", () => {
    expect(items.map((_, i) => isLessonEnd(items, i))).toEqual([
      false,
      false,
      true,
      false,
      false,
      true,
    ]);
  });

  it("covers one lesson mid-course and every lesson at the course end", () => {
    expect(openQuestions(items, 2)).toEqual([1]);
    expect(openQuestions(items, 5)).toEqual([1, 4]);
  });

  it("ignores unread text and answered questions", () => {
    expect(openQuestions([text(1), done(1), text(1)], 2)).toEqual([]);
  });
});
