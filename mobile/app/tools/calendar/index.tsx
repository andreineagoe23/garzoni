import { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { Stack } from "expo-router";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { useTranslation } from "react-i18next";
import LoadingSpinner from "../../../src/components/ui/LoadingSpinner";
import Chip from "../../../src/components/ui/Chip";
import ErrorState from "../../../src/components/ui/ErrorState";
import WhyThisMattersMobile from "../../../src/components/tools/WhyThisMattersMobile";
import { useTheme, useThemeColors } from "../../../src/theme/ThemeContext";
import { spacing, typography } from "../../../src/theme/tokens";
import {
  buildCalendarHtml,
  CALENDAR_BASE_URL,
  CALENDAR_ORIGINS,
  CALENDAR_PAGE_URL,
  type CalendarImpact,
} from "../../../src/components/tools/calendar/calendarWidget";

const LOAD_TIMEOUT_MS = 15000;

const FILTERS: { value: CalendarImpact; labelKey: string }[] = [
  { value: "high", labelKey: "mobileMarkets.calendar.filter.high" },
  { value: "all", labelKey: "mobileMarkets.calendar.filter.all" },
];

export default function EconomicCalendarScreen() {
  const c = useThemeColors();
  const { resolved } = useTheme();
  const { t, i18n } = useTranslation("common");
  const [impact, setImpact] = useState<CalendarImpact>("high");
  const [status, setStatus] = useState<"loading" | "ready" | "failed">(
    "loading",
  );
  const [attempt, setAttempt] = useState(0);

  const html = useMemo(
    () =>
      buildCalendarHtml({
        theme: resolved,
        background: c.bg,
        linkColor: c.primaryText,
        language: i18n.language,
        impact,
        creditLabel: t("mobileMarkets.calendar.credit"),
      }),
    [resolved, c.bg, c.primaryText, i18n.language, impact, t],
  );

  // The widget has to be rebuilt whenever its settings change.
  useEffect(() => {
    setStatus("loading");
    const timer = setTimeout(
      () => setStatus((s) => (s === "loading" ? "failed" : s)),
      LOAD_TIMEOUT_MS,
    );
    return () => clearTimeout(timer);
  }, [html, attempt]);

  const onMessage = useCallback((event: WebViewMessageEvent) => {
    const message = event.nativeEvent.data;
    if (message === "ready") setStatus("ready");
    if (message === "failed") setStatus("failed");
  }, []);

  return (
    <>
      <Stack.Screen options={{ title: t("tools.entries.calendar.title") }} />
      <View style={[styles.flex, { backgroundColor: c.bg }]}>
        <View style={styles.header}>
          <WhyThisMattersMobile toolSlug="calendar" />
          <View style={styles.filters}>
            {FILTERS.map(({ value, labelKey }) => (
              <Chip
                key={value}
                label={t(labelKey)}
                active={impact === value}
                onPress={() => setImpact(value)}
              />
            ))}
          </View>
        </View>
        {status === "failed" ? (
          <ErrorState
            message={t("mobileMarkets.calendar.loadError")}
            onRetry={() => setAttempt((n) => n + 1)}
            actionLabel={t("legalMobile.openInBrowser")}
            onAction={() => void Linking.openURL(CALENDAR_PAGE_URL)}
          />
        ) : (
          <View style={styles.flex}>
            <WebView
              key={`${attempt}-${resolved}-${i18n.language}-${impact}`}
              originWhitelist={CALENDAR_ORIGINS}
              source={{ html, baseUrl: CALENDAR_BASE_URL }}
              javaScriptEnabled
              domStorageEnabled
              setSupportMultipleWindows={false}
              onMessage={onMessage}
              onError={() => setStatus("failed")}
              style={{ backgroundColor: c.bg }}
            />
            {status === "loading" ? (
              <View style={[styles.loading, { backgroundColor: c.bg }]}>
                <LoadingSpinner size="lg" />
              </View>
            ) : null}
          </View>
        )}
        <Text style={[styles.disclaimer, { color: c.textMuted }]}>
          {t("tools.disclaimer.educationalOnly")}
        </Text>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.md,
  },
  filters: { flexDirection: "row", gap: spacing.sm },
  loading: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  disclaimer: {
    fontSize: typography.xs,
    textAlign: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
});
