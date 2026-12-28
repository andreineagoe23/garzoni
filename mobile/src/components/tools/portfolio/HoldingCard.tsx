import React, { useCallback } from "react";
import { View, Text, Pressable, Alert, StyleSheet } from "react-native";
import * as Haptics from "expo-haptics";
import { useTranslation } from "react-i18next";
import { useThemeColors } from "../../../theme/ThemeContext";
import { spacing, typography, radius, shadows } from "../../../theme/tokens";
import {
  formatCurrency,
  formatPercent,
  ASSET_TYPE_LABEL_KEYS,
} from "../../../types/portfolio";
import type { PortfolioEntry } from "../../../types/portfolio";

type Props = {
  entry: PortfolioEntry;
  onDelete: (id: string | number) => void;
};

function formatBoughtDate(locale: string, raw?: string): string | null {
  if (!raw) return null;
  const date = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(date.getTime())) return raw;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

function getHeldDays(raw?: string): number | null {
  if (!raw) return null;
  const bought = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(bought.getTime())) return null;
  const now = new Date();
  const diffMs = now.getTime() - bought.getTime();
  if (diffMs < 0) return 0;
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

export function HoldingCard({ entry, onDelete }: Props) {
  const c = useThemeColors();
  const { t, i18n } = useTranslation("common");
  const isGain = (entry.gain_loss ?? 0) >= 0;
  const gainColor = isGain ? c.success : c.error;
  const gainBg = isGain ? c.successBg : c.errorBg;
  const heldDays = getHeldDays(entry.purchase_date);
  const boughtDateLabel = formatBoughtDate(i18n.language, entry.purchase_date);

  const handleLongPress = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      entry.symbol.toUpperCase(),
      t("mobilePortfolio.card.menuPrompt"),
      [
        {
          text: t("shared.delete"),
          style: "destructive",
          onPress: () => {
            void Haptics.notificationAsync(
              Haptics.NotificationFeedbackType.Warning,
            );
            Alert.alert(
              t("mobilePortfolio.card.deleteTitle"),
              t("mobilePortfolio.card.deleteBody", {
                symbol: entry.symbol.toUpperCase(),
              }),
              [
                { text: t("common.cancel"), style: "cancel" },
                {
                  text: t("shared.delete"),
                  style: "destructive",
                  onPress: () => {
                    if (entry.id != null) onDelete(entry.id);
                  },
                },
              ],
            );
          },
        },
        { text: t("common.cancel"), style: "cancel" },
      ],
    );
  }, [entry, onDelete, t]);

  return (
    <Pressable
      onLongPress={handleLongPress}
      delayLongPress={400}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: c.surface,
          borderColor: c.border,
          opacity: pressed ? 0.88 : 1,
        },
        shadows.sm,
      ]}
      accessibilityRole="button"
      accessibilityLabel={t("mobilePortfolio.card.a11y", {
        symbol: entry.symbol.toUpperCase(),
      })}
    >
      {/* Top row */}
      <View style={styles.topRow}>
        <View style={styles.leftGroup}>
          <View style={[styles.badge, { backgroundColor: c.surfaceOffset }]}>
            <Text style={[styles.badgeText, { color: c.textMuted }]}>
              {ASSET_TYPE_LABEL_KEYS[entry.asset_type]
                ? t(ASSET_TYPE_LABEL_KEYS[entry.asset_type])
                : entry.asset_type}
            </Text>
          </View>
          <Text style={[styles.symbol, { color: c.text }]}>
            {entry.symbol.toUpperCase()}
          </Text>
        </View>

        <View style={styles.rightGroup}>
          {entry.current_value != null ? (
            <>
              <Text style={[styles.currentValue, { color: c.text }]}>
                {formatCurrency(entry.current_value)}
              </Text>
              <View style={[styles.gainBadge, { backgroundColor: gainBg }]}>
                <Text style={[styles.gainText, { color: gainColor }]}>
                  {isGain ? "▲" : "▼"}{" "}
                  {formatPercent(entry.gain_loss_percentage ?? 0, 1)}
                </Text>
              </View>
            </>
          ) : (
            <Text style={[styles.noPrice, { color: c.textFaint }]}>
              {t("mobilePortfolio.card.noLivePrice")}
            </Text>
          )}
        </View>
      </View>

      {/* Bottom row */}
      <View style={[styles.bottomRow, { borderTopColor: c.border }]}>
        <MetaItem
          label={t("mobilePortfolio.card.qty")}
          value={String(entry.quantity)}
          color={c.textMuted}
        />
        <MetaItem
          label={t("mobilePortfolio.card.buyPrice")}
          value={formatCurrency(entry.purchase_price)}
          color={c.textMuted}
        />
        {entry.current_price != null && entry.current_price > 0 && (
          <MetaItem
            label={t("mobilePortfolio.card.now")}
            value={formatCurrency(entry.current_price)}
            color={c.textMuted}
          />
        )}
        {entry.gain_loss != null && (
          <MetaItem
            label={t("mobilePortfolio.card.pnl")}
            value={`${(entry.gain_loss ?? 0) >= 0 ? "+" : "−"}${formatCurrency(Math.abs(entry.gain_loss ?? 0))}`}
            color={gainColor}
          />
        )}
        {boughtDateLabel && (
          <MetaItem
            label={t("mobilePortfolio.card.bought")}
            value={boughtDateLabel}
            color={c.textMuted}
          />
        )}
        {heldDays != null && (
          <MetaItem
            label={t("mobilePortfolio.card.held")}
            value={t("mobilePortfolio.card.heldDays", { count: heldDays })}
            color={c.textMuted}
          />
        )}
      </View>
    </Pressable>
  );
}

function MetaItem({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color: string;
}) {
  const c = useThemeColors();
  return (
    <View style={styles.metaItem}>
      <Text style={[styles.metaLabel, { color: c.textFaint }]}>{label}</Text>
      <Text style={[styles.metaValue, { color }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: "hidden",
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    padding: spacing.lg,
  },
  leftGroup: {
    gap: spacing.xs,
  },
  badge: {
    alignSelf: "flex-start",
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: typography.xs,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  symbol: {
    fontSize: typography.md,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  rightGroup: {
    alignItems: "flex-end",
    gap: spacing.xs,
  },
  currentValue: {
    fontSize: typography.md,
    fontWeight: "700",
  },
  gainBadge: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  gainText: {
    fontSize: typography.xs,
    fontWeight: "600",
  },
  noPrice: {
    fontSize: typography.xs,
    fontStyle: "italic",
  },
  bottomRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
    borderTopWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  metaItem: {
    gap: 2,
  },
  metaLabel: {
    fontSize: typography.xs,
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  metaValue: {
    fontSize: typography.sm,
    fontWeight: "600",
  },
});
