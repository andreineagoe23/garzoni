import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";
import { useThemeColors } from "../../../theme/ThemeContext";
import { spacing, typography, radius } from "../../../theme/tokens";
import { IMPACT_COLORS } from "../../../types/economic-calendar";
import type { ImpactLevel } from "../../../types/economic-calendar";

type Props = { impact: ImpactLevel };

const LABEL_KEYS: Record<ImpactLevel, string> = {
  high: "mobileMarkets.calendar.badge.high",
  medium: "mobileMarkets.calendar.badge.medium",
  low: "mobileMarkets.calendar.badge.low",
};

export function ImpactBadge({ impact }: Props) {
  const c = useThemeColors();
  const { t } = useTranslation("common");
  const color = IMPACT_COLORS[impact];
  const bg = color + "20";

  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text
        style={[
          styles.label,
          { color: impact === "medium" ? c.accentText : color },
        ]}
      >
        {t(LABEL_KEYS[impact])}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  label: {
    fontSize: typography.xs,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
});
