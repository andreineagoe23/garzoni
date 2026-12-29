/**
 * Garzoni brand tokens — mirrors `brand/kit/tokens.css` (single source of truth).
 *
 * Single brand font everywhere: Inter (matches web `--brand-font-primary`).
 * Loaded via `expo-font` in `app/_layout.tsx` (see `@expo-google-fonts/inter`).
 * NOTE: React Native ignores `fontWeight` for custom fonts — use the explicit
 * weighted tokens below (`fontMedium`/`fontBold`/`fontDisplay`) to change weight.
 * Mono font: `JetBrainsMono_400Regular` — numerics/stats/prices only.
 */
const fontPrimary = "Inter_400Regular";

export const brand = {
  green: "#1d5330",
  greenRgb: "29, 83, 48",
  greenBright: "#2a7347",
  /** Green for text and icons on dark surfaces; `green` is 2:1 there, this is 6:1+. */
  greenText: "#4caf74",
  greenSoft: "rgba(29, 83, 48, 0.18)", // dark mode badge tint
  greenSoftLight: "rgba(29, 83, 48, 0.10)", // light mode badge tint

  gold: "#ffd700",
  goldRgb: "255, 215, 0",
  /** Gold for text and icons on light surfaces; `gold` is 1.4:1 there, this is 4.5:1+. */
  goldText: "#7d5d08",
  goldWarm: "#e6c87a",
  goldWarmRgb: "230, 200, 122",

  bgDark: "#0b0f14",
  bgDarkRgb: "11, 15, 20",
  bgDeep: "#070a0e",
  bgCard: "#111827",
  borderGlass: "rgba(255,255,255,0.12)",

  text: "#e5e7eb",
  textMuted: "rgba(229,231,235,0.72)",

  fontPrimary,
  fontMedium: "Inter_500Medium",
  fontBold: "Inter_700Bold",
  /** Display — headings / editorial. Inter SemiBold (Inter needs weight to read as a heading). */
  fontDisplay: "Inter_600SemiBold",
  fontDisplayItalic: "Inter_400Regular_Italic",
  /** Mono — stats, prices, percentages, code. Loaded via expo-font in app/_layout.tsx. */
  fontMono: "JetBrainsMono_400Regular",

  fontWeightRegular: "400" as const,
  fontWeightMedium: "500" as const,
  fontWeightBold: "700" as const,
} as const;

export type Brand = typeof brand;
