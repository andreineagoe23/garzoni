/**
 * The public money knowledge quiz (/quiz/money-knowledge and its /ro twin):
 * question order, answer key and the free lesson behind each topic. The copy is
 * in packages/core/src/locales/{en,ro}/quiz.json, keyed by question id.
 */
import { localizedPath, type PublicLang } from "components/seo/publicLocale";

export const OPTION_KEYS = ["a", "b", "c", "d"] as const;
export type OptionKey = (typeof OPTION_KEYS)[number];

/**
 * `lesson` is a public /learn/<slug>. `lessonRo` replaces it on /ro when that lesson is
 * English only (HIDDEN_PUBLIC_SLUGS in backend public_lessons.py).
 */
export const MONEY_QUIZ_QUESTIONS = [
  {
    id: "netGross",
    correct: "b",
    lesson: "how-to-read-your-payslip",
    lessonRo: "tracking-income-and-expenses",
  },
  { id: "compound", correct: "c", lesson: "how-compound-interest-works" },
  {
    id: "inflation",
    correct: "a",
    lesson: "short-term-vs-long-term-goals",
    lessonRo: "understanding-high-yield-savings-accounts",
  },
  {
    id: "emergencyFund",
    correct: "b",
    lesson: "why-you-need-an-emergency-fund",
  },
  { id: "diversification", correct: "d", lesson: "introduction-to-investing" },
  { id: "aprAer", correct: "a", lesson: "how-interest-works-apr-vs-aer" },
  { id: "fixedVariable", correct: "c", lesson: "fixed-vs-variable-expenses" },
  { id: "debtOrder", correct: "a", lesson: "understanding-your-debt" },
  { id: "riskReturn", correct: "d", lesson: "introduction-to-investing" },
  {
    id: "opportunityCost",
    correct: "b",
    lesson: "delayed-gratification-in-personal-finance",
  },
] as const satisfies ReadonlyArray<{
  id: string;
  correct: OptionKey;
  lesson: string;
  lessonRo?: string;
}>;

export type MoneyQuizQuestion = (typeof MONEY_QUIZ_QUESTIONS)[number];

export function quizLessonPath(q: MoneyQuizQuestion, lang: PublicLang): string {
  const slug = lang === "ro" && "lessonRo" in q ? q.lessonRo : q.lesson;
  return localizedPath(`/learn/${slug}`, lang);
}

/** Answers in question order; an unanswered question counts as missed. */
export function scoreMoneyQuiz(answers: readonly OptionKey[]): {
  score: number;
  missed: MoneyQuizQuestion[];
} {
  const missed = MONEY_QUIZ_QUESTIONS.filter(
    (q, i) => answers[i] !== q.correct
  );
  return { score: MONEY_QUIZ_QUESTIONS.length - missed.length, missed };
}

export type ScoreBand = "low" | "mid" | "high" | "full";

export function scoreBand(score: number): ScoreBand {
  if (score >= MONEY_QUIZ_QUESTIONS.length) return "full";
  if (score >= 7) return "high";
  if (score >= 4) return "mid";
  return "low";
}
