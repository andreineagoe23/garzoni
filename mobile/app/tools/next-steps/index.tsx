import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { useTranslation } from "react-i18next";
import { router, Stack, type Href } from "expo-router";
import * as Haptics from "expo-haptics";
import ConfettiCannon from "react-native-confetti-cannon";
import { apiClient } from "@garzoni/core";
import { useThemeColors } from "../../../src/theme/ThemeContext";
import { layout, radius, spacing, typography } from "../../../src/theme/tokens";
import { useScreenGutter } from "../../../src/utils/platform";
import { DEMO_STEPS } from "../../../src/types/next-steps";
import type {
  NextStep,
  NextStepsResponse,
} from "../../../src/types/next-steps";
import { SwipeCard } from "../../../src/components/tools/next-steps/SwipeCard";
import { ProgressBar } from "../../../src/components/tools/next-steps/ProgressBar";
import { EmptyState } from "../../../src/components/tools/next-steps/EmptyState";
import { logDevError } from "../../../src/lib/logDevError";
import WhyThisMattersMobile from "../../../src/components/tools/WhyThisMattersMobile";

export default function NextStepsScreen() {
  const c = useThemeColors();
  const { t } = useTranslation("common");
  const gutter = useScreenGutter();
  const { width } = useWindowDimensions();
  const [steps, setSteps] = useState<NextStep[]>([]);
  const [completedToday, setCompletedToday] = useState(0);
  const [dailyLimit, setDailyLimit] = useState(3);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const fadeAnim = useRef(new Animated.Value(1)).current;

  const fetchSteps = useCallback(async () => {
    try {
      const res = await (apiClient as any).get("/next-steps/");
      const data: NextStepsResponse = res.data;
      setSteps(data.steps ?? []);
      setCompletedToday(data.completed_today ?? 0);
      setDailyLimit(data.limit ?? 3);
    } catch (e) {
      logDevError("tools/next-steps/fetch", e);
      // Fallback to local demo steps
      setSteps(
        DEMO_STEPS.map(({ titleKey, descriptionKey, ...step }) => ({
          ...step,
          title: t(titleKey),
          description: t(descriptionKey),
        })),
      );
      setCompletedToday(0);
      setDailyLimit(3);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    void fetchSteps();
  }, [fetchSteps]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void fetchSteps();
  }, [fetchSteps]);

  // Remounts the card per swipe: it animates itself off screen, and with one step
  // left a skip brings back the same id.
  const [cardTurn, setCardTurn] = useState(0);
  const [burst, setBurst] = useState(0);

  const animateCardOut = useCallback(
    (cb: () => void) => {
      Animated.sequence([
        Animated.timing(fadeAnim, {
          toValue: 0,
          duration: 150,
          useNativeDriver: true,
        }),
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
      setTimeout(cb, 150);
    },
    [fadeAnim],
  );

  const handleComplete = useCallback(async () => {
    if (steps.length === 0) return;
    const step = steps[0];

    try {
      await (apiClient as any).post(`/next-steps/${step.id}/complete/`);
    } catch (e) {
      logDevError("tools/next-steps/complete", e);
      // continue regardless
    }

    animateCardOut(() => {
      setSteps((prev) => prev.slice(1));
      setCardTurn((n) => n + 1);
      setCompletedToday((n) => n + 1);
    });

    setBurst((n) => n + 1);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, [steps, animateCardOut]);

  const handleSkip = useCallback(() => {
    if (steps.length === 0) return;
    animateCardOut(() => {
      setSteps((prev) => [...prev.slice(1), prev[0]]);
      setCardTurn((n) => n + 1);
    });
  }, [steps, animateCardOut]);

  const isDone = steps.length === 0 || completedToday >= dailyLimit;

  return (
    <>
      <Stack.Screen options={{ title: t("mobileTools.titles.nextSteps") }} />
      <ScrollView
        style={[styles.root, { backgroundColor: c.bg }]}
        contentContainerStyle={[
          styles.content,
          { paddingHorizontal: layout.screenPaddingX + gutter },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={c.primary}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <WhyThisMattersMobile toolSlug="next-steps" />
        <View style={styles.headerSection}>
          <Text style={[styles.heroTitle, { color: c.text }]}>
            {t("mobileTools.titles.nextSteps")}
          </Text>
          <Text style={[styles.heroSubtitle, { color: c.textMuted }]}>
            {t("mobileTools.nextSteps.subtitle")}
          </Text>
        </View>

        <ProgressBar completed={completedToday} total={dailyLimit} />

        {loading ? (
          <View
            style={[
              styles.loadingCard,
              { backgroundColor: c.surface, borderColor: c.border },
            ]}
          >
            <Text style={[styles.loadingText, { color: c.textMuted }]}>
              {t("mobileTools.nextSteps.loading")}
            </Text>
          </View>
        ) : isDone ? (
          <EmptyState />
        ) : (
          <Animated.View style={{ opacity: fadeAnim }}>
            <SwipeCard
              key={`${steps[0].id}-${cardTurn}`}
              step={steps[0]}
              onComplete={() => {
                void handleComplete();
              }}
              onSkip={handleSkip}
              onOpen={
                steps[0].route
                  ? () => router.push(steps[0].route as Href)
                  : undefined
              }
            />
          </Animated.View>
        )}

        {/* Remaining count */}
        {!isDone && steps.length > 1 && (
          <Text style={[styles.remaining, { color: c.textFaint }]}>
            {t("mobileTools.nextSteps.queued", { count: steps.length - 1 })}
          </Text>
        )}
      </ScrollView>

      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 9999,
        }}
      >
        {/* Mounted per burst: idle pieces peek in at the bottom edge. */}
        {burst > 0 ? (
          <ConfettiCannon
            key={burst}
            count={60}
            origin={{ x: width / 2, y: 0 }}
            fadeOut
            colors={["#ffd700", "#2a6041", "#ffffff", "#f59e0b"]}
          />
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: {
    padding: spacing.xl,
    gap: spacing.lg,
    paddingBottom: spacing.xxxxl,
  },
  headerSection: { gap: spacing.xs },
  heroTitle: {
    fontSize: typography.xxl,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  heroSubtitle: { fontSize: typography.sm, lineHeight: 20 },
  loadingCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.xxxxl,
    alignItems: "center",
  },
  loadingText: { fontSize: typography.sm },
  remaining: { textAlign: "center", fontSize: typography.xs },
});
