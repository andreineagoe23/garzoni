import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "contexts/AuthContext";
import { GlassButton, GlassCard } from "components/ui";
import { playFeedbackChime } from "utils/sound";

type Props = {
  data?: {
    question?: string;
    prompt?: string;
    placeholder?: string;
    unit?: string;
    expected_value?: number | string;
    tolerance?: number | string;
    explanation?: string;
  };
  exerciseId?: string | number;
  isCompleted?: boolean;
  disabled?: boolean;
  onAttempt?: (payload: { correct: boolean }) => void;
  onComplete?: () => Promise<void> | void;
};

/** In-lesson "type the number" check; the web twin of mobile's NumericInput. */
const NumericExercise = ({
  data = {},
  exerciseId,
  isCompleted = false,
  disabled = false,
  onAttempt,
  onComplete,
}: Props) => {
  const { t } = useTranslation();
  const { settings } = useAuth();
  const [value, setValue] = useState("");
  const [wrong, setWrong] = useState(false);

  useEffect(() => {
    setValue("");
    setWrong(false);
  }, [exerciseId]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const answer = Number(value.replace(/[\s,]/g, ""));
    if (disabled || isCompleted || !value.trim() || !Number.isFinite(answer)) {
      return;
    }
    const correct =
      Math.abs(answer - Number(data.expected_value)) <=
      Math.abs(Number(data.tolerance ?? 0));
    playFeedbackChime({
      enabled: Boolean(settings?.sound_enabled ?? true),
      correct,
    });
    setWrong(!correct);
    onAttempt?.({ correct });
    if (correct) await onComplete?.();
  };

  return (
    <GlassCard padding="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        <h3
          id={`numeric-question-${exerciseId}`}
          className="text-lg font-semibold text-content-primary"
        >
          {data.question}
        </h3>
        {data.prompt && (
          <p className="text-sm text-content-muted">{data.prompt}</p>
        )}
        <div className="flex items-center gap-3">
          <input
            type="text"
            inputMode="decimal"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setWrong(false);
            }}
            disabled={isCompleted || disabled}
            aria-labelledby={`numeric-question-${exerciseId}`}
            aria-invalid={wrong}
            placeholder={
              data.placeholder || t("exercises.inputs.numberPlaceholder")
            }
            className="w-full rounded-xl border border-[color:var(--color-border-default)] bg-surface-card px-3 py-3 text-base text-content-primary focus:outline-none focus:ring-2 focus:ring-[color:var(--color-brand-primary)]/40"
          />
          {data.unit && (
            <span className="text-sm font-semibold text-content-muted">
              {data.unit}
            </span>
          )}
        </div>
        {!isCompleted && (
          <GlassButton
            type="submit"
            variant="active"
            disabled={disabled || !value.trim()}
          >
            {t("exercises.actions.submit")}
          </GlassButton>
        )}
        <div aria-live="polite" className="text-sm">
          {isCompleted && (
            <p className="text-content-primary">{t("exercises.mc.correct")}</p>
          )}
          {isCompleted && data.explanation && (
            <p className="mt-2 text-content-muted">{data.explanation}</p>
          )}
          {wrong && (
            <p className="text-[color:var(--color-state-error)]">
              {t("exercises.mc.incorrect")}
            </p>
          )}
        </div>
      </form>
    </GlassCard>
  );
};

export default NumericExercise;
