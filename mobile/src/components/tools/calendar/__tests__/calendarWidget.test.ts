import {
  buildCalendarHtml,
  CALENDAR_ORIGINS,
  type CalendarImpact,
} from "../calendarWidget";

function widgetConfig(language: string, impact: CalendarImpact) {
  const html = buildCalendarHtml({
    theme: "dark",
    background: "#000",
    linkColor: "#fff",
    language,
    impact,
    creditLabel: "TradingView",
  });
  const match = html.match(
    /embed-widget-events\.js"[^>]*>([\s\S]*?)<\/script>/,
  );
  return JSON.parse(match![1]);
}

describe("economic calendar widget", () => {
  it("shows only high-impact events until all are asked for", () => {
    expect(widgetConfig("en", "high").importanceFilter).toBe("1");
    expect(widgetConfig("en", "all").importanceFilter).toBe("-1,0,1");
  });

  it("follows the app language and theme", () => {
    expect(widgetConfig("ro-RO", "high").locale).toBe("ro");
    expect(widgetConfig("en-GB", "high").locale).toBe("en");
    expect(widgetConfig("en", "high").colorTheme).toBe("dark");
  });

  it("lets the widget's own frame load inside the app", () => {
    expect(CALENDAR_ORIGINS).toContain("https://www.tradingview-widget.com");
  });
});
