import { initGarzoniI18n, pluralSuffix } from "../../../packages/core/src/i18n";

describe("pluralSuffix", () => {
  it("matches Intl.PluralRules in both languages", () => {
    for (const language of ["en", "ro"]) {
      const rules = new Intl.PluralRules(language);
      for (const n of [0, 1, 2, 5, 19, 20, 21, 100, 101, 119, 120, 1.5]) {
        expect([language, n, pluralSuffix(language, n)]).toEqual([
          language,
          n,
          `_${rules.select(n)}`,
        ]);
      }
    }
  });

  it("is what t() uses", () => {
    const i18n = initGarzoniI18n();
    const days = (lng: string, count: number) =>
      i18n.t("wagers.open.days", { lng, count });
    expect([1, 3].map((n) => days("en", n))).toEqual(["1 day", "3 days"]);
    expect([1, 3, 30].map((n) => days("ro", n))).toEqual([
      "1 zi",
      "3 zile",
      "30 de zile",
    ]);
  });
});
