import { describe, expect, it } from "vitest";
import { normalizeDecimalInput, parseDecimalInput } from "./decimalInput";

describe("parseDecimalInput", () => {
  it.each([
    ["3,5", 3.5],
    ["3.5", 3.5],
    ["0,25", 0.25],
    ["0,125", 0.125],
    ["1500,50", 1500.5],
    ["1,500", 1500],
    ["12,000", 12000],
    ["1,500.50", 1500.5],
    ["1.500,50", 1500.5],
    ["1,234,567", 1234567],
    ["-50", -50],
    ["\u2212100", -100],
    ["£420", 420],
    ["5,", 5],
  ])("reads %s as %d", (raw, expected) => {
    expect(parseDecimalInput(raw)).toBe(expected);
  });

  it("is NaN when nothing numeric was typed", () => {
    expect(parseDecimalInput("")).toBeNaN();
    expect(parseDecimalInput(",")).toBeNaN();
    expect(parseDecimalInput("-")).toBeNaN();
  });

  it("keeps a trailing separator so typing can continue", () => {
    expect(normalizeDecimalInput("3,")).toBe("3.");
  });
});
