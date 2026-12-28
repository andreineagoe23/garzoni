import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import NumericExercise from "./NumericExercise";
import "../../i18n";

vi.mock("contexts/AuthContext", () => ({
  useAuth: () => ({ settings: { sound_enabled: false } }),
}));

const data = {
  question: "How much is left?",
  expected_value: 150,
  explanation: "2,000 − 1,200 − 650 = 150.",
};

const answer = async (text: string) => {
  const onAttempt = vi.fn();
  const onComplete = vi.fn();
  render(
    <NumericExercise
      data={data}
      exerciseId={1}
      onAttempt={onAttempt}
      onComplete={onComplete}
    />
  );
  await userEvent.type(screen.getByRole("textbox"), `${text}{enter}`);
  return { onAttempt, onComplete };
};

describe("NumericExercise", () => {
  it("completes on the right number", async () => {
    const { onAttempt, onComplete } = await answer("150");
    expect(onAttempt).toHaveBeenCalledWith({ correct: true });
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("does not complete on a wrong number", async () => {
    const { onAttempt, onComplete } = await answer("350");
    expect(onAttempt).toHaveBeenCalledWith({ correct: false });
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("ignores text that is not a number", async () => {
    const { onAttempt } = await answer("abc");
    expect(onAttempt).not.toHaveBeenCalled();
  });

  it("shows the explanation once completed", () => {
    render(<NumericExercise data={data} exerciseId={1} isCompleted />);
    expect(screen.getByText(data.explanation)).toBeInTheDocument();
  });
});
