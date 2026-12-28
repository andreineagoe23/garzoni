import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";
import { useThemeColors } from "../../../theme/ThemeContext";
import { spacing, typography, radius, shadows } from "../../../theme/tokens";
import { formatCurrency } from "../../../types/savings-calculator";
import type { SavingsResult } from "../../../types/savings-calculator";

type Props = { result: SavingsResult; goalAmount: number };

export function ResultSummary({ result, goalAmount }: Props) {
  const c = useThemeColors();
  const { t } = useTranslation("common");
  const goalMet = goalAmount > 0 && result.futureValue >= goalAmount;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: c.surface, borderColor: c.border },
        shadows.md,
      ]}
    >
      {/* Primary stat */}
      <View style={styles.primaryStat}>
        <Text style={[styles.primaryLabel, { color: c.textMuted }]}>
          {t("mobileTools.savings.futureValue")}
        </Text>
        <Text style={[styles.primaryValue, { color: c.primaryText }]}>
          {formatCurrency(result.futureValue)}
        </Text>
        {goalAmount > 0 && (
          <View
            style={[
              styles.goalBadge,
              { backgroundColor: goalMet ? c.successBg : c.errorBg },
            ]}
          >
            <Text
              style={[
                styles.goalBadgeText,
                { color: goalMet ? c.success : c.error },
              ]}
            >
              {goalMet
                ? t("mobileTools.savings.goalReached")
                : t("mobileTools.savings.shortOfGoal", {
                    amount: formatCurrency(goalAmount - result.futureValue),
                  })}
            </Text>
          </View>
        )}
      </View>

      {/* Stats row */}
      <View style={[styles.statsRow, { borderTopColor: c.border }]}>
        <StatItem
          label={t("mobileTools.savings.totalContributed")}
          value={formatCurrency(result.totalContributed)}
          color={c.text}
          muted={c.textMuted}
        />
        <StatItem
          label={t("mobileTools.savings.interestEarned")}
          value={formatCurrency(result.interestEarned)}
          color={c.success}
          muted={c.textMuted}
        />
        {result.monthsToGoal != null && (
          <StatItem
            label={t("mobileTools.savings.monthsToGoal")}
            value={t("mobileTools.units.months", {
              count: result.monthsToGoal,
            })}
            color={c.primaryText}
            muted={c.textMuted}
          />
        )}
      </View>
    </View>
  );
}

function StatItem({
  label,
  value,
  color,
  muted,
}: {
  label: string;
  value: string;
  color: string;
  muted: string;
}) {
  return (
    <View style={styles.statItem}>
      <Text style={[styles.statLabel, { color: muted }]}>{label}</Text>
      <Text style={[styles.statValue, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.lg,
  },
  primaryStat: { alignItems: "center", gap: spacing.sm },
  primaryLabel: {
    fontSize: typography.sm,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  primaryValue: {
    fontSize: typography.hero,
    fontWeight: "800",
    letterSpacing: -1,
  },
  goalBadge: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  goalBadgeText: { fontSize: typography.xs, fontWeight: "700" },
  statsRow: {
    flexDirection: "row",
    justifyContent: "space-around",
    borderTopWidth: 1,
    paddingTop: spacing.lg,
  },
  statItem: { alignItems: "center", gap: spacing.xs },
  statLabel: {
    fontSize: typography.xs,
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  statValue: { fontSize: typography.sm, fontWeight: "700" },
});
