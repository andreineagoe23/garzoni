import React, { useCallback, useEffect, useState } from "react";
import {
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Stack } from "expo-router";
import { useTranslation } from "react-i18next";
import { apiClient } from "@garzoni/core";
import { useThemeColors } from "../../../src/theme/ThemeContext";
import { spacing, typography } from "../../../src/theme/tokens";
import { useScreenGutter } from "../../../src/utils/platform";
import {
  groupEventsByDate,
  formatEventDate,
} from "../../../src/types/economic-calendar";
import type {
  CalendarEvent,
  FilterOption,
} from "../../../src/types/economic-calendar";
import { EventCard } from "../../../src/components/tools/calendar/EventCard";
import { logDevError } from "../../../src/lib/logDevError";
import { FilterChips } from "../../../src/components/tools/calendar/FilterChips";
import { CalendarSkeleton } from "../../../src/components/tools/calendar/CalendarSkeleton";
import WhyThisMattersMobile from "../../../src/components/tools/WhyThisMattersMobile";

export default function EconomicCalendarScreen() {
  const c = useThemeColors();
  const { t, i18n } = useTranslation("common");
  const gutter = useScreenGutter();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [filter, setFilter] = useState<FilterOption>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const fetchEvents = useCallback(async () => {
    try {
      const res = await (apiClient as any).get("/economic-calendar/");
      const data: CalendarEvent[] = res.data ?? [];
      setEvents(data);
      setError(null);
    } catch (e) {
      logDevError("tools/calendar", e);
      setError("mobileMarkets.calendar.loadError");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchEvents();
  }, [fetchEvents]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void fetchEvents();
  }, [fetchEvents]);

  const filtered =
    filter === "all" ? events : events.filter((e) => e.impact === filter);
  const sections = groupEventsByDate(filtered);

  if (loading) return <CalendarSkeleton />;

  return (
    <>
      <Stack.Screen options={{ title: t("tools.entries.calendar.title") }} />
      <SectionList
        style={[styles.root, { backgroundColor: c.bg }]}
        sections={sections}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={styles.eventWrapper}>
            <EventCard event={item} />
          </View>
        )}
        renderSectionHeader={({ section: { date } }) => (
          <View style={[styles.sectionHeader, { backgroundColor: c.bg }]}>
            <Text style={[styles.sectionDate, { color: c.textMuted }]}>
              {formatEventDate(date, i18n.language)}
            </Text>
          </View>
        )}
        ListHeaderComponent={
          <View>
            <WhyThisMattersMobile toolSlug="calendar" />
            <FilterChips active={filter} onChange={setFilter} />
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            {error ? (
              <>
                <Text style={[styles.emptyIcon]}>📅</Text>
                <Text style={[styles.emptyTitle, { color: c.text }]}>
                  {t("mobileMarkets.calendar.notLoaded")}
                </Text>
                <Text style={[styles.emptyBody, { color: c.textMuted }]}>
                  {t(error)}
                </Text>
              </>
            ) : (
              <>
                <Text style={styles.emptyIcon}>✅</Text>
                <Text style={[styles.emptyTitle, { color: c.text }]}>
                  {t("mobileMarkets.calendar.emptyTitle")}
                </Text>
                <Text style={[styles.emptyBody, { color: c.textMuted }]}>
                  {t(`mobileMarkets.calendar.empty.${filter}`)}
                </Text>
              </>
            )}
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={c.primary}
          />
        }
        contentContainerStyle={[
          styles.listContent,
          { paddingHorizontal: gutter },
        ]}
        stickySectionHeadersEnabled
        showsVerticalScrollIndicator={false}
      />
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listContent: { paddingBottom: spacing.xxxxl },
  sectionHeader: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
  },
  sectionDate: {
    fontSize: typography.xs,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  eventWrapper: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.sm,
  },
  empty: {
    padding: spacing.xxxxl,
    alignItems: "center",
    gap: spacing.md,
  },
  emptyIcon: { fontSize: 40 },
  emptyTitle: { fontSize: typography.lg, fontWeight: "700" },
  emptyBody: { fontSize: typography.sm, textAlign: "center", lineHeight: 20 },
});
