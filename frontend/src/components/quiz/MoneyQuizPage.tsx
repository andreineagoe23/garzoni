import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import classNames from "classnames";
import { recordFunnelEvent } from "services/analyticsService";
import SeoHead from "components/seo/SeoHead";
import Breadcrumbs from "components/common/Breadcrumbs";
import PageContainer from "components/common/PageContainer";
import { GlassButton, GlassCard } from "components/ui";
import { GarzoniIcon } from "components/ui/garzoniIcons";
import { SITE_URL, usePublicLocale } from "components/seo/publicLocale";
import {
  CalculatorCta,
  Section,
  calculatorAlternates,
  linkClass,
} from "components/calculators/CalculatorParts";
import {
  MONEY_QUIZ_QUESTIONS,
  OPTION_KEYS,
  type OptionKey,
  quizLessonPath,
  scoreBand,
  scoreMoneyQuiz,
} from "./moneyQuiz";

/**
 * Public money knowledge quiz at /quiz/money-knowledge and its /ro twin. No
 * login and no backend state: answers live in this component. The prerendered
 * snapshot is the intro stage.
 */
const PATH = "/quiz/money-knowledge";
const PLACEMENT = "quiz_money_knowledge";
const TOTAL = MONEY_QUIZ_QUESTIONS.length;

// First-touch attribution reads these, so signups from shared scores show up.
const SHARE_PARAMS = new URLSearchParams({
  utm_source: "garzoni_web",
  utm_medium: "share",
  utm_campaign: PLACEMENT,
});

type Stage = "intro" | "question" | "results";
type ShareStatus = "idle" | "copied" | "failed";

function track(event: string, metadata: Record<string, unknown>) {
  Promise.resolve(recordFunnelEvent(event, { metadata })).catch(() => {});
}

export default function MoneyQuizPage() {
  const { lang, t, to, url, shareImage } = usePublicLocale();
  const [stage, setStage] = useState<Stage>("intro");
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<OptionKey[]>([]);
  const [shareStatus, setShareStatus] = useState<ShareStatus>("idle");
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Each screen replaces the last one, so take the reader to its heading.
  useEffect(() => {
    if (stage === "intro") return;
    const heading = headingRef.current;
    heading?.focus({ preventScroll: true });
    // On a phone the button just pressed sits a screen below the new heading.
    // Instant: the site's smooth scrolling gets cancelled by the content swap.
    heading?.scrollIntoView?.({ block: "nearest", behavior: "instant" });
  }, [stage, index]);

  const question = MONEY_QUIZ_QUESTIONS[index];
  const qKey = `moneyQuiz.questions.${question.id}`;
  const selected = answers[index];
  const answered = selected !== undefined;
  const isCorrect = selected === question.correct;
  const { score, missed } = scoreMoneyQuiz(answers);
  const shareUrl = `${url(PATH)}?${SHARE_PARAMS}`;

  const start = () => {
    setAnswers([]);
    setIndex(0);
    setShareStatus("idle");
    setStage("question");
    track("money_quiz_started", { lang });
  };

  const answer = (option: OptionKey) => {
    if (!answered) setAnswers((prev) => [...prev, option]);
  };

  const next = () => {
    if (index < TOTAL - 1) {
      setIndex(index + 1);
      return;
    }
    setStage("results");
    track("money_quiz_completed", {
      lang,
      score,
      missed: missed.map((q) => q.id),
    });
  };

  const share = async () => {
    const text = t("moneyQuiz.share.text", { score, total: TOTAL });
    if (navigator.share) {
      try {
        await navigator.share({
          title: t("moneyQuiz.title"),
          text,
          url: shareUrl,
        });
        track("money_quiz_shared", { lang, score, method: "native" });
        return;
      } catch (error) {
        // Closing the share sheet is a choice, not a failure to work around.
        if ((error as Error)?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text} ${shareUrl}`);
      setShareStatus("copied");
      track("money_quiz_shared", { lang, score, method: "copy" });
    } catch {
      setShareStatus("failed");
    }
  };

  const canonical = url(PATH);
  const faqItems = [1, 2, 3].map((n) => ({
    question: t(`moneyQuiz.faq.q${n}`),
    answer: t(`moneyQuiz.faq.a${n}`),
  }));

  return (
    <PageContainer maxWidth="4xl">
      <SeoHead
        title={t("moneyQuiz.seoTitle")}
        description={t("moneyQuiz.seoDescription")}
        canonical={canonical}
        image={shareImage(PATH)}
        imageAlt={`${t("shareImage.kicker.quiz")}: ${t("moneyQuiz.title")}`}
        locale={lang}
        alternates={calculatorAlternates(PATH)}
        breadcrumbs={[
          { name: t("moneyQuiz.breadcrumbs.home"), url: `${SITE_URL}/` },
          { name: t("moneyQuiz.title"), url: canonical },
        ]}
        faqItems={faqItems}
      />

      <Breadcrumbs
        items={[
          { label: t("moneyQuiz.breadcrumbs.home"), to: "/" },
          { label: t("moneyQuiz.breadcrumbs.quiz") },
        ]}
      />

      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold text-content-primary">
          {t("moneyQuiz.title")}
        </h1>
        {stage === "intro" ? (
          <p className="text-lg leading-relaxed text-content-primary">
            {t("moneyQuiz.intro")}
          </p>
        ) : null}
      </header>

      <GlassCard padding="lg" hover={false}>
        {stage === "intro" ? (
          <div className="flex flex-col items-start gap-4">
            <h2 className="text-xl font-semibold text-content-primary">
              {t("moneyQuiz.start.heading")}
            </h2>
            <p className="text-content-primary">{t("moneyQuiz.start.body")}</p>
            <GlassButton variant="active" size="xl" onClick={start}>
              {t("moneyQuiz.start.button")}
            </GlassButton>
            <p className="text-xs text-content-muted">
              {t("moneyQuiz.disclaimer")}
            </p>
          </div>
        ) : null}

        {stage === "question" ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <p
                id="money-quiz-progress"
                className="text-sm text-content-muted"
              >
                {t("moneyQuiz.progress", { current: index + 1, total: TOTAL })}
              </p>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-surface-elevated"
                aria-hidden="true"
              >
                <div
                  className="h-full bg-brand-primary"
                  style={{ width: `${((index + 1) / TOTAL) * 100}%` }}
                />
              </div>
            </div>

            <h2
              ref={headingRef}
              tabIndex={-1}
              aria-describedby="money-quiz-progress"
              className="scroll-mt-24 text-xl font-semibold text-content-primary focus:outline-none"
            >
              {t(`${qKey}.prompt`)}
            </h2>

            <div
              role="group"
              aria-label={t("moneyQuiz.optionsLabel")}
              className="flex flex-col gap-3"
            >
              {OPTION_KEYS.map((option) => {
                const right = answered && option === question.correct;
                const wrong = answered && option === selected && !right;
                return (
                  // aria-disabled, not disabled: a disabled button drops
                  // keyboard focus back to the top of the page.
                  <button
                    key={option}
                    type="button"
                    onClick={() => answer(option)}
                    aria-disabled={answered}
                    aria-pressed={option === selected}
                    className={classNames(
                      "flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-3 text-left text-content-primary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                      right && "border-state-success",
                      wrong && "border-state-error",
                      !right && !wrong && "border-border",
                      answered ? "cursor-default" : "hover:border-brand-primary"
                    )}
                  >
                    <span>{t(`${qKey}.options.${option}`)}</span>
                    {right || wrong ? (
                      <span
                        className={classNames(
                          "inline-flex items-center gap-1 text-sm font-semibold",
                          right ? "text-state-success" : "text-state-error"
                        )}
                      >
                        <GarzoniIcon
                          name={right ? "check" : "xmark"}
                          size={14}
                        />
                        {t(
                          right
                            ? "moneyQuiz.feedback.correctTag"
                            : "moneyQuiz.feedback.yourTag"
                        )}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            <div aria-live="polite" className="flex flex-col gap-2">
              {answered ? (
                <>
                  <p className="font-semibold text-content-primary">
                    {isCorrect
                      ? t("moneyQuiz.feedback.correct")
                      : t("moneyQuiz.feedback.incorrect", {
                          answer: t(`${qKey}.options.${question.correct}`),
                        })}
                  </p>
                  <p className="leading-relaxed text-content-primary">
                    {t(`${qKey}.explanation`)}
                  </p>
                </>
              ) : null}
            </div>

            {answered ? (
              <GlassButton
                variant="active"
                size="xl"
                className="self-start"
                onClick={next}
              >
                {index < TOTAL - 1
                  ? t("moneyQuiz.next")
                  : t("moneyQuiz.finish")}
              </GlassButton>
            ) : null}
          </div>
        ) : null}

        {stage === "results" ? (
          <div className="flex flex-col gap-4">
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="scroll-mt-24 text-2xl font-bold text-content-primary focus:outline-none"
            >
              {t("moneyQuiz.results.heading", { score, total: TOTAL })}
            </h2>
            <p className="text-content-primary">
              {t(`moneyQuiz.results.band.${scoreBand(score)}`)}
            </p>
            <div className="flex flex-wrap gap-3">
              <GlassButton variant="active" size="xl" onClick={share}>
                {t("moneyQuiz.share.button")}
              </GlassButton>
              <GlassButton variant="ghost" size="xl" onClick={start}>
                {t("moneyQuiz.results.retry")}
              </GlassButton>
            </div>
            <div aria-live="polite" className="text-sm text-content-primary">
              {shareStatus === "copied" ? (
                <p>{t("moneyQuiz.share.copied")}</p>
              ) : null}
              {shareStatus === "failed" ? (
                <p>
                  {t("moneyQuiz.share.failed")}{" "}
                  <span className="break-all">{shareUrl}</span>
                </p>
              ) : null}
            </div>
            <p className="text-xs text-content-muted">
              {t("moneyQuiz.disclaimer")}
            </p>
          </div>
        ) : null}
      </GlassCard>

      {stage === "results" ? (
        <>
          {missed.length > 0 ? (
            <Section heading={t("moneyQuiz.results.missedHeading")}>
              <p>{t("moneyQuiz.results.missedIntro")}</p>
              <ul className="flex flex-col gap-3">
                {missed.map((q) => {
                  const topic = t(`moneyQuiz.questions.${q.id}.topic`);
                  return (
                    <li key={q.id} className="flex flex-col">
                      <span className="font-semibold">{topic}</span>
                      <Link
                        to={quizLessonPath(q, lang)}
                        aria-label={`${t("moneyQuiz.results.missedLink")}: ${topic}`}
                        className={linkClass}
                      >
                        {t("moneyQuiz.results.missedLink")}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Section>
          ) : (
            <p className="text-content-primary">
              {t("moneyQuiz.results.noneMissed")}{" "}
              <Link to={to("/learn")} className={linkClass}>
                {t("moneyQuiz.results.browse")}
              </Link>
            </p>
          )}
          <CalculatorCta
            heading={t("moneyQuiz.cta.heading")}
            body={t("moneyQuiz.cta.body")}
            button={t("moneyQuiz.cta.button")}
            appStore={t("moneyQuiz.cta.appStore")}
            googlePlay={t("moneyQuiz.cta.googlePlay")}
            placement={PLACEMENT}
          />
        </>
      ) : null}

      {stage === "intro" ? (
        <>
          <Section heading={t("moneyQuiz.covers.heading")}>
            <p>{t("moneyQuiz.covers.body")}</p>
            <ul className="flex list-disc flex-col gap-2 pl-6">
              {MONEY_QUIZ_QUESTIONS.map((q) => (
                <li key={q.id}>
                  <Link to={quizLessonPath(q, lang)} className={linkClass}>
                    {t(`moneyQuiz.questions.${q.id}.topic`)}
                  </Link>
                </li>
              ))}
            </ul>
          </Section>

          <Section heading={t("moneyQuiz.faqHeading")}>
            {faqItems.map((item) => (
              <div key={item.question} className="flex flex-col gap-1">
                <h3 className="font-semibold">{item.question}</h3>
                <p>{item.answer}</p>
              </div>
            ))}
          </Section>
        </>
      ) : null}
    </PageContainer>
  );
}
