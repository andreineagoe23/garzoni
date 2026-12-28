import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import apiClient from "services/httpClient";
import { useAuth } from "contexts/AuthContext";
import { GlassCard } from "components/ui";
import { playFeedbackChime } from "utils/sound";

const MultipleChoiceExercise = ({
  data,
  exerciseId,
  onComplete,
  onAttempt,
  isCompleted,
  disabled = false,
}) => {
  const {
    question,
    options = [],
    correctAnswer,
    explanation,
    learn_more_url,
  } = data || {};
  const { t } = useTranslation();
  const { settings } = useAuth();
  const soundEnabled = settings?.sound_enabled ?? true;
  const [selectedAnswer, setSelectedAnswer] = useState(null);
  const [feedback, setFeedback] = useState("");
  const [feedbackType, setFeedbackType] = useState(null);
  // `isCompleted` is a prop, so Retry could never re-enable the options — the
  // button posted to /exercises/reset/ and left every choice disabled. This is
  // the local override.
  const [reopened, setReopened] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const locked = Boolean(isCompleted) && !reopened;

  // Stable shuffle per attempt, matching mobile. `selectedAnswer` always holds
  // the original index so grading is unaffected.
  const shuffled = useMemo(() => {
    if (!options.length) return { options, originalOf: (i) => i };
    const order = options.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return {
      options: order.map((i) => options[i]),
      originalOf: (shuffledIdx) => order[shuffledIdx],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exerciseId, attempt]);

  useEffect(() => {
    setSelectedAnswer(null);
    setFeedback("");
    setFeedbackType(null);
    setReopened(false);
  }, [exerciseId, isCompleted]);

  const handleSubmit = async () => {
    if (disabled) return;
    if (selectedAnswer === null) return;

    if (selectedAnswer === correctAnswer) {
      setFeedback(t("exercises.mc.correct"));
      setFeedbackType("success");
      playFeedbackChime({
        enabled: Boolean(soundEnabled ?? true),
        correct: true,
      });
      onAttempt?.({ correct: true });
      try {
        await onComplete?.();
      } catch (error) {
        setFeedback(t("exercises.saveError"));
        setFeedbackType("error");
      }
    } else {
      setFeedback(t("exercises.mc.incorrect"));
      setFeedbackType("error");
      playFeedbackChime({
        enabled: Boolean(soundEnabled ?? true),
        correct: false,
      });
      onAttempt?.({ correct: false });
      // Real AI intervention (explain endpoint + rescue modal) on the 2nd
      // consecutive wrong attempt now lives in CourseFlowPage's
      // handleAttempt, driven by the `onAttempt` callback above — this
      // widget only reports correctness, it does not fetch on its own.
    }
  };

  const handleRetry = async () => {
    if (exerciseId) {
      try {
        await apiClient.post("/exercises/reset/", { section_id: exerciseId });
      } catch (error) {
        // An in-lesson check has no stored progress to clear. That must not
        // keep the learner locked out, so reopen either way.
        console.error("Error resetting exercise:", error);
      }
    }
    setSelectedAnswer(null);
    setFeedback("");
    setFeedbackType(null);
    setReopened(true);
    setAttempt((n) => n + 1);
  };

  return (
    <GlassCard padding="lg" className="transition">
      <header className="space-y-2">
        <h3 className="text-lg font-semibold text-content-primary">
          {question}
        </h3>
        <p className="text-sm text-content-muted">
          {t("exercises.mc.chooseBest")}
        </p>
      </header>

      <div className="mt-6 grid gap-3">
        {shuffled.options.map((option, index) => {
          const origIdx = shuffled.originalOf(index);
          const isSelected = selectedAnswer === origIdx;
          return (
            <button
              key={index}
              type="button"
              onClick={() => !locked && !disabled && setSelectedAnswer(origIdx)}
              disabled={locked || disabled}
              className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-left text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-[color:#2a7347]/40 ${
                isSelected
                  ? "border-[color:#2a7347] bg-[color:#2a7347]/10 text-[color:#2a7347] shadow-inner"
                  : "border-[color:var(--color-border-default)] bg-surface-page text-content-primary hover:border-[color:#2a7347]/40"
              } ${
                feedbackType && isSelected
                  ? feedbackType === "success"
                    ? "border-[color:#2a7347]/45 bg-[color:#2a7347]/12 text-[color:#2a7347]"
                    : "border-[color:var(--color-state-error)]/60 bg-[color:var(--color-state-error)]/10 text-[color:var(--color-state-error)]"
                  : ""
              } ${locked || disabled ? "cursor-not-allowed opacity-70" : ""}`}
            >
              <span>{option}</span>
              {isSelected && (
                <span className="text-xs uppercase tracking-wide text-[color:#2a7347]">
                  {t("exercises.scenario.selected")}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        {locked ? (
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center justify-center rounded-full border border-[color:#2a7347] px-5 py-2 text-sm font-semibold text-[color:#2a7347] transition hover:bg-[color:#2a7347] hover:text-white focus:outline-none focus:ring-2 focus:ring-[color:#2a7347]/40"
          >
            {t("exercises.actions.retryExercise")}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSubmit}
            disabled={selectedAnswer === null || disabled}
            className={`inline-flex items-center justify-center rounded-full px-5 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-[color:#2a7347]/40 ${
              selectedAnswer === null || disabled
                ? "cursor-not-allowed bg-[color:var(--color-border-default)] text-content-muted"
                : "bg-[color:var(--color-brand-primary)] text-white shadow-lg shadow-[color:#2a7347]/30 hover:shadow-xl hover:shadow-[color:#2a7347]/40"
            }`}
          >
            {t("exercises.actions.submit")}
          </button>
        )}
      </div>

      {locked && explanation && (
        <p className="mt-4 text-sm text-content-muted" aria-live="polite">
          {explanation}
        </p>
      )}

      {feedback && (
        <div
          className={`mt-4 rounded-2xl border px-4 py-3 text-sm ${
            feedbackType === "success"
              ? "border-[color:#2a7347]/35 bg-[color:#2a7347]/10 text-[color:#2a7347]"
              : "border-[color:var(--color-state-error)]/40 bg-[color:var(--color-state-error)]/10 text-[color:var(--color-state-error)]"
          }`}
          aria-live="polite"
        >
          {feedback}
          {feedbackType === "error" && explanation && (
            <p className="mt-2 text-xs text-content-muted">{explanation}</p>
          )}

          {feedbackType === "error" && learn_more_url && (
            <div className="mt-2">
              <a
                href={learn_more_url}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-[color:#2a7347] underline"
              >
                {t("exercises.explanation.learnMoreLink")}
              </a>
            </div>
          )}
        </div>
      )}
    </GlassCard>
  );
};

export default MultipleChoiceExercise;
