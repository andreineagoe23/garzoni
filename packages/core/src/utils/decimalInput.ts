/**
 * Normalise typed money/percent input to a plain "1234.56" string.
 *
 * Decimal keypads follow the device region, so a Romanian phone types "3,5".
 * Stripping the comma turned 3,5 % into 35 %. When both separators appear, the
 * last one is the decimal mark. A lone separator repeated, or a comma followed
 * by exactly three digits ("1,500"), is grouping.
 */
export function normalizeDecimalInput(raw: string): string {
  const trimmed = raw.trim();
  const sign = /^[-\u2212]/.test(trimmed) ? "-" : "";
  const value = trimmed.replace(/[^0-9.,]/g, "");
  const lastComma = value.lastIndexOf(",");
  const lastDot = value.lastIndexOf(".");
  const commas = value.split(",").length - 1;
  const dots = value.split(".").length - 1;

  let decimalAt = -1;
  if (commas > 0 && dots > 0) {
    decimalAt = Math.max(lastComma, lastDot);
  } else if (dots === 1) {
    decimalAt = lastDot;
  } else if (commas === 1 && !/^[1-9]\d{0,2},\d{3}$/.test(value)) {
    decimalAt = lastComma;
  }

  if (decimalAt < 0) return sign + value.replace(/[.,]/g, "");
  const whole = value.slice(0, decimalAt).replace(/[.,]/g, "");
  const fraction = value.slice(decimalAt + 1).replace(/[.,]/g, "");
  return `${sign}${whole}.${fraction}`;
}

/** Number for typed input, or NaN when nothing numeric was typed. */
export function parseDecimalInput(raw: string): number {
  const normalized = normalizeDecimalInput(raw);
  return /\d/.test(normalized) ? Number(normalized) : NaN;
}
