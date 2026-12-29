export type CalendarImpact = "high" | "all";

export const CALENDAR_BASE_URL = "https://s3.tradingview.com";
export const CALENDAR_PAGE_URL =
  "https://www.tradingview.com/economic-calendar/";
// Anything outside this list (an event's own page, for example) opens in the
// phone's browser, so the widget's frame host has to be on it.
export const CALENDAR_ORIGINS = [
  CALENDAR_BASE_URL,
  "https://www.tradingview-widget.com",
];

type Options = {
  theme: "light" | "dark";
  background: string;
  linkColor: string;
  language: string;
  impact: CalendarImpact;
  creditLabel: string;
};

/** Same widget and settings as the website's `EconomicCalendar.tsx`. */
export function buildCalendarHtml({
  theme,
  background,
  linkColor,
  language,
  impact,
  creditLabel,
}: Options): string {
  const config = {
    width: "100%",
    height: "100%",
    locale: language?.startsWith("ro") ? "ro" : "en",
    colorTheme: theme,
    isTransparent: false,
    importanceFilter: impact === "all" ? "-1,0,1" : "1",
    currencyFilter: "USD,EUR,GBP,JPY,CAD,AUD",
  };
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html,body { margin:0; padding:0; height:100%; background:${background}; }
  .tradingview-widget-container { position:fixed; inset:0; }
  .tradingview-widget-container__widget { width:100%; height:calc(100% - 22px); }
  .tradingview-widget-copyright { text-align:center; font:11px -apple-system,Roboto,sans-serif; line-height:22px; }
  .tradingview-widget-copyright a { text-decoration:none; }
</style>
<script>
  function report(state) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(state);
  }
  new MutationObserver(function (_, observer) {
    var frame = document.querySelector("iframe");
    if (!frame) return;
    observer.disconnect();
    frame.addEventListener("load", function () { report("ready"); });
  }).observe(document.documentElement, { childList: true, subtree: true });
</script>
</head>
<body>
  <div class="tradingview-widget-container">
    <div class="tradingview-widget-container__widget"></div>
    <div class="tradingview-widget-copyright">
      <a href="${CALENDAR_PAGE_URL}" rel="noopener noreferrer nofollow"><span style="color:${linkColor}">${creditLabel}</span></a>
    </div>
    <script type="text/javascript" src="${CALENDAR_BASE_URL}/external-embedding/embed-widget-events.js" onerror="report('failed')" async>
      ${JSON.stringify(config)}
    </script>
  </div>
</body>
</html>`;
}
