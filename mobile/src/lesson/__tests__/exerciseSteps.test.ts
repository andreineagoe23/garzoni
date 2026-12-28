import { hasExplanation, isReminderAskStep } from "../exerciseSteps";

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
