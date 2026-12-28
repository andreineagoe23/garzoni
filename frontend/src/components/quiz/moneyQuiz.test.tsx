import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import en from "@garzoni/core/locales/en";
import ro from "@garzoni/core/locales/ro";
import i18n from "../../test-utils/i18n-for-tests";
import MoneyQuizPage from "./MoneyQuizPage";
import {
  MONEY_QUIZ_QUESTIONS,
  OPTION_KEYS,
  type OptionKey,
  scoreBand,
  scoreMoneyQuiz,
  quizLessonPath,
} from "./moneyQuiz";

const mockRecordFunnelEvent = vi.hoisted(() =>
  vi.fn((..._args: unknown[]) => Promise.resolve())
);
vi.mock("services/analyticsService", () => ({
  recordFunnelEvent: mockRecordFunnelEvent,
}));

const KEY = MONEY_QUIZ_QUESTIONS.map((q): OptionKey => q.correct);
const wrongFor = (correct: OptionKey): OptionKey =>
  correct === "a" ? "b" : "a";

describe("scoreMoneyQuiz", () => {
  it("counts right answers and returns the missed questions in order", () => {
    expect(scoreMoneyQuiz(KEY)).toEqual({ score: 10, missed: [] });

    const answers = KEY.map((c, i) => (i === 2 || i === 7 ? wrongFor(c) : c));
    const result = scoreMoneyQuiz(answers);
    expect(result.score).toBe(8);
    expect(result.missed.map((q) => q.id)).toEqual(["inflation", "debtOrder"]);
  });

  it("treats unanswered questions as missed", () => {
    expect(scoreMoneyQuiz([]).score).toBe(0);
    expect(scoreMoneyQuiz([]).missed).toHaveLength(10);
  });

  it("maps every score to a result line", () => {
    expect([0, 3, 4, 6, 7, 9, 10].map(scoreBand)).toEqual([
      "low",
      "low",
      "mid",
      "mid",
      "high",
      "high",
      "full",
    ]);
  });

  it("uses every answer slot, at most three times", () => {
    for (const slot of OPTION_KEYS) {
      const uses = KEY.filter((k) => k === slot).length;
      expect(uses).toBeGreaterThan(0);
      expect(uses).toBeLessThanOrEqual(3);
    }
  });
});

describe("quiz lesson links", () => {
  it("swaps in a lesson that exists on /ro when the English one does not", () => {
    const [payslip, compound] = MONEY_QUIZ_QUESTIONS;
    expect(quizLessonPath(payslip, "en")).toBe(
      "/learn/how-to-read-your-payslip"
    );
    expect(quizLessonPath(payslip, "ro")).toBe(
      "/ro/learn/tracking-income-and-expenses"
    );
    expect(quizLessonPath(compound, "ro")).toBe(
      "/ro/learn/how-compound-interest-works"
    );
  });
});

describe.each([
  ["en", en.moneyQuiz.questions],
  ["ro", ro.moneyQuiz.questions],
])("quiz copy in %s", (_lang, questions) => {
  it("has a full entry for exactly the questions in the quiz", () => {
    expect(Object.keys(questions)).toEqual(
      MONEY_QUIZ_QUESTIONS.map((q) => q.id)
    );
    for (const { id } of MONEY_QUIZ_QUESTIONS) {
      const copy = questions[id];
      const options = OPTION_KEYS.map((k) => copy.options[k]);
      expect(new Set(options).size).toBe(4);
      expect(options.every(Boolean)).toBe(true);
      expect(copy.topic && copy.prompt && copy.explanation).toBeTruthy();
    }
  });

  it("carries no currency symbols", () => {
    expect(JSON.stringify(questions)).not.toMatch(/[£$€]|\b(lei|RON|GBP)\b/);
  });
});

describe("MoneyQuizPage", () => {
  const copy = en.moneyQuiz;

  const renderAt = (path = "/quiz/money-knowledge") =>
    render(
      <HelmetProvider>
        <I18nextProvider i18n={i18n}>
          <MemoryRouter initialEntries={[path]}>
            <MoneyQuizPage />
          </MemoryRouter>
        </I18nextProvider>
      </HelmetProvider>
    );

  const click = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));

  /** Runs the whole quiz, missing the questions with these ids. */
  const play = (missIds: string[], questions = copy.questions) => {
    MONEY_QUIZ_QUESTIONS.forEach((q, i) => {
      const pick = missIds.includes(q.id) ? wrongFor(q.correct) : q.correct;
      click(questions[q.id].options[pick]);
      click(i < 9 ? copy.next : copy.finish);
    });
  };

  beforeEach(() => {
    mockRecordFunnelEvent.mockClear();
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, "share");
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("focuses each question, gives feedback and locks the first answer", () => {
    renderAt();
    click(copy.start.button);
    const q = copy.questions.netGross;
    expect(screen.getByRole("heading", { name: q.prompt })).toHaveFocus();
    expect(screen.queryByRole("button", { name: copy.next })).toBeNull();

    click(q.options.a);
    expect(
      screen.getByText(`Not quite. The answer is: ${q.options.b}.`)
    ).toBeInTheDocument();
    expect(screen.getByText(q.explanation)).toBeInTheDocument();
    expect(screen.getByText(copy.feedback.yourTag)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Correct answer/ }));
    expect(screen.queryByText(copy.feedback.correct)).toBeNull();

    click(copy.next);
    expect(
      screen.getByRole("heading", { name: copy.questions.compound.prompt })
    ).toHaveFocus();
    expect(screen.getByText("Question 2 of 10")).toBeInTheDocument();
  });

  it("shows the score and links each missed topic to its lesson", () => {
    renderAt();
    click(copy.start.button);
    play(["inflation", "riskReturn"]);

    expect(
      screen.getByRole("heading", { name: "You scored 8 out of 10" })
    ).toHaveFocus();
    const links = screen.getAllByRole("link", { name: /Read the free lesson/ });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/learn/short-term-vs-long-term-goals",
      "/learn/introduction-to-investing",
    ]);
    expect(mockRecordFunnelEvent.mock.calls).toEqual([
      ["money_quiz_started", { metadata: { lang: "en" } }],
      [
        "money_quiz_completed",
        {
          metadata: {
            lang: "en",
            score: 8,
            missed: ["inflation", "riskReturn"],
          },
        },
      ],
    ]);
  });

  it("keeps Romanian readers on /ro lessons", () => {
    // The test i18n instance is English-only, so /ro falls back to English copy.
    renderAt("/ro/quiz/money-knowledge");
    expect(
      screen.getByRole("link", { name: copy.questions.compound.topic })
    ).toHaveAttribute("href", "/ro/learn/how-compound-interest-works");
  });

  it("copies the score and link when the browser has no share sheet", async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    renderAt();
    click(copy.start.button);
    play([]);
    click(copy.share.button);

    expect(await screen.findByText(copy.share.copied)).toBeInTheDocument();
    const text = writeText.mock.calls[0][0];
    expect(text).toContain("I scored 10 out of 10");
    expect(text).toContain("https://www.garzoni.app/quiz/money-knowledge?utm_");
  });

  it("does not copy when the reader closes the share sheet", async () => {
    const share = vi.fn(() =>
      Promise.reject(Object.assign(new Error("closed"), { name: "AbortError" }))
    );
    const writeText = vi.fn();
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: share,
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    renderAt();
    click(copy.start.button);
    play([]);
    click(copy.share.button);

    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(writeText).not.toHaveBeenCalled();
  });
});
