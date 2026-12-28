import React, { useEffect, useRef, useState } from "react";
import { View, Text, Animated, StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";
import { useThemeColors } from "../../../theme/ThemeContext";
import { spacing, typography, radius, shadows } from "../../../theme/tokens";
import { formatCurrency, formatPercent } from "../../../types/portfolio";
import type { PortfolioSummary } from "../../../types/portfolio";

type Props = {
  summary: PortfolioSummary;
  totalGainLossPercentage: number;
  holdingsCount: number;
  totalCostBasis: number;
  periodLabel?: string | null;
  quotesUpdatedAt?: number | null;
};

function usePriceAge(updatedAt: number | null | undefined): string | null {
  const { t } = useTranslation("common");
  const [label, setLabel] = useState<string | null>(null);
  useEffect(() => {
    if (!updatedAt) {
      setLabel(null);
      return;
    }
    const update = () => {
      const mins = Math.floor((Date.now() - updatedAt) / 60_000);
      setLabel(
        mins <= 0
          ? t("mobilePortfolio.summary.justNow")
          : t("mobilePortfolio.summary.minsAgo", { mins }),
      );
    };
    update();
    const id = setInterval(update, 30_000);
    return () => clearInterval(id);
  }, [updatedAt, t]);
  return label;
}

export function SummaryHeader({
  summary,
  totalGainLossPercentage,
  holdingsCount,
  totalCostBasis,
  periodLabel,
  quotesUpdatedAt,
}: Props) {
  const c = useThemeColors();
  const { t } = useTranslation("common");
  const isGain = (summary.total_gain_loss ?? 0) >= 0;
  const gainColor = isGain ? c.success : c.error;
  const priceAge = usePriceAge(quotesUpdatedAt);

  // Animated bar for gain/loss indicator
  const barAnim = useRef(new Animated.Value(0)).current;
  const clampedPct = Math.min(Math.abs(totalGainLossPercentage), 100);

  useEffect(() => {
    Animated.timing(barAnim, {
      toValue: clampedPct / 100,
      duration: 700,
      useNativeDriver: false,
    }).start();
  }, [clampedPct, barAnim]);

  return (
    <View style={styles.row}>
      {/* Total Value */}
      <View
        style={[
          styles.card,
          { backgroundColor: c.surface, borderColor: c.border },
          shadows.md,
        ]}
      >
        <View style={styles.labelRow}>
          <Text style={[styles.label, { color: c.textMuted }]}>
            {t("mobilePortfolio.summary.value")}
          </Text>
          {priceAge != null && (
            <View style={styles.livePill}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>
                {t("mobilePortfolio.summary.live")}
              </Text>
            </View>
          )}
        </View>
        <Text
          style={[styles.bigValue, { color: c.text }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {formatCurrency(summary.total_value || 0)}
        </Text>
        <Text style={[styles.sub, { color: c.textFaint }]}>
          {priceAge != null
            ? t("mobilePortfolio.summary.updated", { age: priceAge })
            : t("mobilePortfolio.summary.currentMarketValue")}
        </Text>
      </View>

      {/* Gain / Loss */}
      <View
        style={[
          styles.card,
          { backgroundColor: c.surface, borderColor: c.border },
          shadows.md,
        ]}
      >
        <Text style={[styles.label, { color: c.textMuted }]}>
          {t("mobilePortfolio.summary.gainLoss")}
        </Text>
        <Text
          style={[styles.bigValue, { color: gainColor }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {isGain ? "+" : "−"}
          {formatCurrency(Math.abs(summary.total_gain_loss || 0))}
        </Text>
        <Text style={[styles.sub, { color: gainColor }]}>
          {formatPercent(totalGainLossPercentage)}
        </Text>
        <Text style={[styles.sub, { color: c.textFaint }]}>
          {t("mobilePortfolio.summary.vsCost", {
            value: formatCurrency(totalCostBasis),
          })}
        </Text>
        {periodLabel ? (
          <Text style={[styles.sub, { color: c.textFaint }]}>
            {t("mobilePortfolio.summary.since", { date: periodLabel })}
          </Text>
        ) : null}
        {/* Animated bar */}
        <View style={[styles.barTrack, { backgroundColor: c.surfaceOffset }]}>
          <Animated.View
            style={[
              styles.barFill,
              {
                backgroundColor: gainColor,
                width: barAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: ["0%", "100%"],
                }),
              },
            ]}
          />
        </View>
      </View>

      {/* Holdings count */}
      <View
        style={[
          styles.card,
          { backgroundColor: c.surface, borderColor: c.border },
          shadows.md,
        ]}
      >
        <Text style={[styles.label, { color: c.textMuted }]}>
          {t("mobilePortfolio.holdings")}
        </Text>
        <Text style={[styles.bigValue, { color: c.text }]}>
          {holdingsCount}
        </Text>
        <Text style={[styles.sub, { color: c.textFaint }]}>
          {t("mobilePortfolio.investments", { count: holdingsCount })}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  card: {
    flex: 1,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.xs,
  },
  labelRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.xs,
  },
  label: {
    fontSize: typography.xs,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "rgba(34,197,94,0.15)",
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  liveDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: "#22c55e",
  },
  liveText: {
    fontSize: 8,
    fontWeight: "800",
    color: "#22c55e",
    letterSpacing: 0.6,
  },
  bigValue: {
    fontSize: typography.lg,
    fontWeight: "700",
    marginTop: spacing.xs,
  },
  sub: {
    fontSize: typography.xs,
  },
  barTrack: {
    height: 3,
    borderRadius: 2,
    overflow: "hidden",
    marginTop: spacing.xs,
  },
  barFill: {
    height: "100%",
    borderRadius: 2,
  },
});
