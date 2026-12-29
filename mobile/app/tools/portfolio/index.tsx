import React, {
  type ComponentProps,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Animated,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import {
  apiClient,
  requestAiTutorResponse,
  fetchEntitlements,
  queryKeys,
  staleTimes,
} from "@garzoni/core";
import { leavePlusTool } from "../../../src/components/tools/leavePlusTool";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useTheme, useThemeColors } from "../../../src/theme/ThemeContext";
import {
  spacing,
  typography,
  radius,
  shadows,
} from "../../../src/theme/tokens";
import { useScreenGutter } from "../../../src/utils/platform";
import {
  formatCurrency,
  formatPercent,
  PIE_COLORS,
  inferCoingeckoIdFromSymbol,
} from "../../../src/types/portfolio";
import type {
  PortfolioEntry,
  PortfolioSummary,
  PortfolioInsight,
  InsightCard,
} from "../../../src/types/portfolio";
import { PortfolioSkeleton } from "../../../src/components/tools/portfolio/PortfolioSkeleton";
import { SummaryHeader } from "../../../src/components/tools/portfolio/SummaryHeader";
import { PortfolioPieChart } from "../../../src/components/tools/portfolio/PieChart";
import { HoldingCard } from "../../../src/components/tools/portfolio/HoldingCard";
import { InsightCard as InsightCardComponent } from "../../../src/components/tools/portfolio/InsightCard";
import { AddEntrySheet } from "../../../src/components/tools/portfolio/AddEntrySheet";
import { AiExplanationSheet } from "../../../src/components/tools/portfolio/AiExplanationSheet";
import { logDevError } from "../../../src/lib/logDevError";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Stack, useRouter } from "expo-router";
import { href } from "../../../src/navigation/href";
import { useInvalidatePortfolioTools } from "../../../src/hooks/usePortfolioToolsSync";
import WhyThisMattersMobile from "../../../src/components/tools/WhyThisMattersMobile";

type PortfolioDashboardPayload = {
  entries: PortfolioEntry[];
  balance: number | null;
  quotesUpdatedAt: number | null;
};

// ─── Allocation bar component ────────────────────────────────────────────────

function AllocationBar({
  label,
  value,
  total,
  color,
}: {
  label: string;
  value: number;
  total: number;
  color: string;
}) {
  const c = useThemeColors();
  const pct = total > 0 ? (value / total) * 100 : 0;
  const widthAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(widthAnim, {
      toValue: pct / 100,
      duration: 600,
      useNativeDriver: false,
    }).start();
  }, [pct, widthAnim]);

  return (
    <View style={barStyles.wrapper}>
      <View style={barStyles.labelRow}>
        <View style={[barStyles.dot, { backgroundColor: color }]} />
        <Text style={[barStyles.label, { color: c.text }]}>{label}</Text>
        <Text style={[barStyles.pct, { color: c.textMuted }]}>
          {pct.toFixed(1)}%
        </Text>
      </View>
      <View style={[barStyles.track, { backgroundColor: c.surfaceOffset }]}>
        <Animated.View
          style={[
            barStyles.fill,
            {
              backgroundColor: color,
              width: widthAnim.interpolate({
                inputRange: [0, 1],
                outputRange: ["0%", "100%"],
              }),
            },
          ]}
        />
      </View>
      <Text style={[barStyles.value, { color: c.textMuted }]}>
        {formatCurrency(value)}
      </Text>
    </View>
  );
}

const barStyles = StyleSheet.create({
  wrapper: { gap: 4 },
  labelRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  dot: { width: 8, height: 8, borderRadius: 4 },
  label: { flex: 1, fontSize: typography.sm, fontWeight: "600" },
  pct: { fontSize: typography.sm },
  track: { height: 8, borderRadius: 4, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 4 },
  value: { fontSize: typography.xs },
});

// ─── Empty states ─────────────────────────────────────────────────────────────

function RealEmptyState({
  onTryStock,
  onTryCrypto,
}: {
  onTryStock: () => void;
  onTryCrypto: () => void;
}) {
  const c = useThemeColors();
  const { t } = useTranslation("common");
  return (
    <View
      style={[
        emptyStyles.card,
        { backgroundColor: c.surface, borderColor: c.border },
        shadows.md,
      ]}
    >
      <Text style={emptyStyles.emoji}>📊</Text>
      <Text style={[emptyStyles.title, { color: c.text }]}>
        {t("mobilePortfolio.empty.title")}
      </Text>
      <Text style={[emptyStyles.sub, { color: c.textMuted }]}>
        {t("mobilePortfolio.empty.body")}
      </Text>
      <View style={emptyStyles.demoRow}>
        <Pressable
          onPress={onTryStock}
          style={({ pressed }) => [
            emptyStyles.demoBtn,
            { borderColor: c.border, opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <Text style={[emptyStyles.demoBtnText, { color: c.text }]}>
            {t("mobilePortfolio.empty.tryStock")}
          </Text>
        </Pressable>
        <Pressable
          onPress={onTryCrypto}
          style={({ pressed }) => [
            emptyStyles.demoBtn,
            { borderColor: c.border, opacity: pressed ? 0.7 : 1 },
          ]}
        >
          <Text style={[emptyStyles.demoBtnText, { color: c.text }]}>
            {t("mobilePortfolio.empty.tryCrypto")}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function VirtualEmptyState({
  onExploreMarket,
}: {
  onExploreMarket: () => void;
}) {
  const c = useThemeColors();
  const { t } = useTranslation("common");
  return (
    <View
      style={[
        emptyStyles.card,
        { backgroundColor: c.surface, borderColor: c.border },
        shadows.md,
      ]}
    >
      <Text style={emptyStyles.emoji}>🎯</Text>
      <View
        style={[emptyStyles.missionBadge, { backgroundColor: c.accentMuted }]}
      >
        <Text style={[emptyStyles.missionBadgeText, { color: c.accentText }]}>
          {t("mobilePortfolio.virtualEmpty.badge")}
        </Text>
      </View>
      <Text style={[emptyStyles.title, { color: c.text }]}>
        {t("mobilePortfolio.virtualEmpty.title")}
      </Text>
      <Text style={[emptyStyles.sub, { color: c.textMuted }]}>
        {t("mobilePortfolio.virtualEmpty.body")}
      </Text>
      <View
        style={[
          emptyStyles.rewardRow,
          { backgroundColor: c.surfaceOffset, borderColor: c.border },
        ]}
      >
        <Text style={emptyStyles.rewardEmoji}>⚡</Text>
        <Text style={[emptyStyles.rewardText, { color: c.text }]}>500 XP</Text>
        <Text style={[emptyStyles.rewardSep, { color: c.textFaint }]}>·</Text>
        <Text style={emptyStyles.rewardEmoji}>🥉</Text>
        <Text style={[emptyStyles.rewardText, { color: c.text }]}>
          {t("mobilePortfolio.virtualEmpty.rewardBadge")}
        </Text>
      </View>
      <Pressable
        onPress={onExploreMarket}
        style={({ pressed }) => [
          emptyStyles.ctaBtn,
          { backgroundColor: c.primary, opacity: pressed ? 0.85 : 1 },
        ]}
      >
        <Text style={[emptyStyles.ctaBtnText, { color: c.textOnPrimary }]}>
          {t("mobilePortfolio.virtualEmpty.cta")}
        </Text>
      </Pressable>
    </View>
  );
}

const emptyStyles = StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.xxl,
    alignItems: "center",
    gap: spacing.md,
  },
  emoji: { fontSize: 48 },
  title: { fontSize: typography.xl, fontWeight: "700", textAlign: "center" },
  sub: {
    fontSize: typography.sm,
    textAlign: "center",
    lineHeight: 20,
  },
  demoRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  demoBtn: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  demoBtnText: { fontSize: typography.xs, fontWeight: "700" },
  missionBadge: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  missionBadgeText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  rewardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  rewardEmoji: { fontSize: 14 },
  rewardText: { fontSize: typography.sm, fontWeight: "700" },
  rewardSep: { fontSize: typography.sm, marginHorizontal: spacing.xs },
  ctaBtn: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.xxl,
    paddingVertical: spacing.md,
    marginTop: spacing.xs,
  },
  ctaBtnText: { fontSize: typography.sm, fontWeight: "700" },
});

// ─── Risk badge — built inside component (theme-aware) ───────────────────────

function useStatusConfigs() {
  const { resolved } = useTheme();
  const dark = resolved === "dark";
  return {
    risk: {
      low: {
        labelKey: "mobilePortfolio.risk.low",
        bg: dark ? "rgba(74,222,128,0.14)" : "rgba(46,125,50,0.12)",
        text: dark ? "#4ade80" : "#2e7d32",
      },
      moderate: {
        labelKey: "mobilePortfolio.risk.moderate",
        bg: dark ? "rgba(251,191,36,0.14)" : "rgba(245,158,11,0.12)",
        text: dark ? "#fbbf24" : "#b45309",
      },
      high: {
        labelKey: "mobilePortfolio.risk.high",
        bg: dark ? "rgba(248,113,113,0.14)" : "rgba(211,47,47,0.12)",
        text: dark ? "#f87171" : "#d32f2f",
      },
    },
    alignment: {
      good_fit: {
        labelKey: "mobilePortfolio.goodFit",
        bg: dark ? "rgba(74,222,128,0.14)" : "rgba(46,125,50,0.12)",
        text: dark ? "#4ade80" : "#2e7d32",
      },
      risky: {
        labelKey: "tools.portfolio.risky",
        bg: dark ? "rgba(251,191,36,0.14)" : "rgba(245,158,11,0.12)",
        text: dark ? "#fbbf24" : "#b45309",
      },
      misaligned: {
        labelKey: "tools.portfolio.misaligned",
        bg: dark ? "rgba(248,113,113,0.14)" : "rgba(211,47,47,0.12)",
        text: dark ? "#f87171" : "#d32f2f",
      },
    },
  };
}

// ─── Main screen ──────────────────────────────────────────────────────────────

/** CoinGecko ids for crypto holdings — aligns batch quotes with Market Explorer. */
function buildPortfolioCryptoMapParam(
  entries: PortfolioEntry[],
): string | undefined {
  const parts: string[] = [];
  for (const e of entries) {
    if (e.asset_type !== "crypto") continue;
    const sym = e.symbol.trim().toUpperCase();
    const id = inferCoingeckoIdFromSymbol(e.symbol);
    if (sym && id) parts.push(`${sym}:${id}`);
  }
  return parts.length ? parts.join(",") : undefined;
}

async function fetchMarketQuotesMapRemote(
  quoteEntries: PortfolioEntry[],
  signal?: AbortSignal,
): Promise<Record<string, number>> {
  const unique = [
    ...new Set(quoteEntries.map((e) => e.symbol.trim()).filter(Boolean)),
  ];
  const cryptoMap = buildPortfolioCryptoMapParam(quoteEntries);
  const out: Record<string, number> = {};
  const chunkSize = 20;
  for (let i = 0; i < unique.length; i += chunkSize) {
    const slice = unique.slice(i, i + chunkSize);
    try {
      const res = await (apiClient as any).get("/market/quotes/", {
        params: {
          tickers: slice.map((s) => s.toUpperCase()).join(","),
          ...(cryptoMap ? { crypto_map: cryptoMap } : {}),
        },
        signal,
      });
      for (const q of res.data ?? []) {
        const key = String(q.ticker ?? "").toUpperCase();
        const price = Number(q.price);
        if (key && Number.isFinite(price) && price > 0) {
          out[key] = price;
        }
      }
    } catch (e) {
      logDevError("tools/portfolio/market-quotes", e);
    }
  }
  return out;
}

function applyQuotesToEntries(
  fetched: PortfolioEntry[],
  quoteMap: Record<string, number>,
): PortfolioEntry[] {
  return fetched.map((entry) => {
    const basis = entry.purchase_price * entry.quantity;
    const sym = entry.symbol.trim().toUpperCase();
    const quotable =
      entry.asset_type === "stock" ||
      entry.asset_type === "etf" ||
      entry.asset_type === "crypto";
    const live = quotable ? quoteMap[sym] : undefined;

    if (live != null && live > 0) {
      const currentValue = live * entry.quantity;
      const gainLoss = currentValue - basis;
      const gainLossPercentage = basis > 0 ? (gainLoss / basis) * 100 : 0;
      return {
        ...entry,
        current_price: live,
        current_value: currentValue,
        gain_loss: gainLoss,
        gain_loss_percentage: gainLossPercentage,
      };
    }

    const serverVal =
      typeof entry.current_value === "number" && entry.current_value > 0
        ? entry.current_value
        : undefined;
    const fallbackValue = serverVal ?? basis;
    const gainLoss = fallbackValue - basis;
    return {
      ...entry,
      current_value: fallbackValue,
      gain_loss: gainLoss,
      gain_loss_percentage: basis > 0 ? (gainLoss / basis) * 100 : 0,
    };
  });
}

function formatPortfolioStartDate(
  entries: PortfolioEntry[],
  locale: string,
): string | null {
  const purchaseDates = entries
    .map((e) => e.purchase_date?.trim())
    .filter((value): value is string => Boolean(value))
    .sort();
  const earliest = purchaseDates[0];
  if (!earliest) return null;
  const parsed = new Date(`${earliest}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return earliest;
  return new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(parsed);
}

export default function PortfolioScreen() {
  const c = useThemeColors();
  const { t, i18n } = useTranslation("common");
  const gutter = useScreenGutter();
  const router = useRouter();
  const invalidatePortfolioTools = useInvalidatePortfolioTools();
  const { risk: RISK_CONFIG, alignment: ALIGNMENT_CONFIG } = useStatusConfigs();

  const entQuery = useQuery({
    queryKey: queryKeys.entitlements(),
    queryFn: () => fetchEntitlements().then((r) => r.data),
    staleTime: staleTimes.entitlements,
  });
  const hasPlus = ["plus", "pro"].includes(entQuery.data?.plan ?? "");

  useEffect(() => {
    if (entQuery.isFetched && !hasPlus) {
      leavePlusTool(entQuery.isSuccess);
    }
  }, [entQuery.isFetched, entQuery.isSuccess, hasPlus]);

  const portfolioQuery = useQuery<PortfolioDashboardPayload, Error>({
    queryKey: queryKeys.portfolioDashboard(),
    queryFn: async ({ signal }) => {
      const res = await (apiClient as any).get("/portfolio/", { signal });
      const fetched = (res.data || []) as PortfolioEntry[];

      const quoteEntries = fetched.filter(
        (e) =>
          e.asset_type === "stock" ||
          e.asset_type === "etf" ||
          e.asset_type === "crypto",
      );
      const quoteMap = await fetchMarketQuotesMapRemote(quoteEntries, signal);
      const entries = applyQuotesToEntries(fetched, quoteMap);
      const quotesUpdatedAt = quoteEntries.length > 0 ? Date.now() : null;

      let balance: number | null = null;
      try {
        const savingsRes = await (apiClient as any).get("/savings-account/", {
          signal,
        });
        balance = Number(savingsRes.data?.balance ?? 0);
      } catch {
        balance = null;
      }

      return { entries, balance, quotesUpdatedAt };
    },
    enabled: entQuery.isFetched && hasPlus,
    staleTime: staleTimes.portfolioDashboard,
    refetchInterval: 5 * 60 * 1000,
  });

  const entries = useMemo(
    () => portfolioQuery.data?.entries ?? [],
    [portfolioQuery.data?.entries],
  );
  const virtualBalance =
    portfolioQuery.data?.balance !== undefined
      ? portfolioQuery.data.balance
      : null;
  const loading = portfolioQuery.isPending;
  const refreshing = portfolioQuery.isRefetching;
  const error = portfolioQuery.isError ? t("mobilePortfolio.loadError") : null;

  // Mode toggle
  const [mode, setMode] = useState<"real" | "virtual">("real");

  // Sheet visibility
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [aiSheetOpen, setAiSheetOpen] = useState(false);

  // First trade celebration (XP banner only — confetti removed to avoid tab-bar clipping)
  const [xpBanner, setXpBanner] = useState<number | null>(null);

  const handleFirstTrade = useCallback((xpGained: number) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setXpBanner(xpGained);
    setTimeout(() => setXpBanner(null), 4000);
  }, []);

  // AI state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiText, setAiText] = useState("");

  // "Try AAPL" / "Try Bitcoin": example holding the add sheet opens with.
  const [demoEntry, setDemoEntry] =
    useState<ComponentProps<typeof AddEntrySheet>["prefill"]>(null);

  const handleRefresh = useCallback(() => {
    void portfolioQuery.refetch();
  }, [portfolioQuery]);

  const handleDelete = useCallback(
    (id: string | number) => {
      void (async () => {
        try {
          await (apiClient as any).delete(`/portfolio/${id}/`);
          await invalidatePortfolioTools();
        } catch (e) {
          logDevError("tools/portfolio/delete", e);
          Alert.alert(t("shared.error"), t("mobilePortfolio.deleteError"));
        }
      })();
    },
    [invalidatePortfolioTools, t],
  );

  // ── Demo prefill ─────────────────────────────────────────────────────────

  const handleDemoStock = useCallback(() => {
    setDemoEntry({
      asset_type: "stock",
      symbol: "AAPL",
      quantity: "10",
      purchase_price: "185",
    });
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setAddSheetOpen(true);
  }, []);

  const handleDemoCrypto = useCallback(() => {
    setDemoEntry({
      asset_type: "crypto",
      symbol: "bitcoin",
      quantity: "0.25",
      purchase_price: "34000",
    });
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setAddSheetOpen(true);
  }, []);

  // ── Insight engine ───────────────────────────────────────────────────────

  const filteredEntries = useMemo(
    () =>
      mode === "virtual"
        ? entries.filter((e) => e.is_paper_trade)
        : entries.filter((e) => !e.is_paper_trade),
    [entries, mode],
  );

  const filteredSummary = useMemo<PortfolioSummary | null>(() => {
    if (filteredEntries.length === 0) return null;
    const total_value = filteredEntries.reduce(
      (s, e) => s + (e.current_value ?? 0),
      0,
    );
    const total_gain_loss = filteredEntries.reduce(
      (s, e) => s + (e.gain_loss ?? 0),
      0,
    );
    const allocation = filteredEntries.reduce<Record<string, number>>(
      (acc, e) => {
        acc[e.asset_type] = (acc[e.asset_type] ?? 0) + (e.current_value ?? 0);
        return acc;
      },
      {},
    );
    return { total_value, total_gain_loss, allocation };
  }, [filteredEntries]);

  const totalGainLossPercentage = useMemo(() => {
    if (!filteredSummary || filteredSummary.total_value === 0) return 0;
    const totalCost = filteredEntries.reduce(
      (s, e) => s + (e.purchase_price * e.quantity || 0),
      0,
    );
    if (totalCost === 0) return 0;
    return (filteredSummary.total_gain_loss / totalCost) * 100;
  }, [filteredSummary, filteredEntries]);

  const totalCostBasis = useMemo(
    () =>
      filteredEntries.reduce(
        (s, e) => s + (e.purchase_price * e.quantity || 0),
        0,
      ),
    [filteredEntries],
  );

  const performanceStartLabel = useMemo(
    () => formatPortfolioStartDate(filteredEntries, i18n.language),
    [filteredEntries, i18n.language],
  );

  const insight = useMemo((): PortfolioInsight | null => {
    if (!filteredSummary || filteredEntries.length === 0) return null;
    const total = filteredSummary.total_value || 0;
    const totalCost = filteredEntries.reduce(
      (s, e) => s + (e.purchase_price * e.quantity || 0),
      0,
    );
    const cryptoValue = filteredSummary.allocation?.crypto ?? 0;
    const stockValue = filteredSummary.allocation?.stock ?? 0;
    const cryptoPct = total > 0 ? (cryptoValue / total) * 100 : 0;

    let riskLevel: "low" | "moderate" | "high" = "low";
    const problems: string[] = [];
    const bullets: string[] = [];

    const maxSinglePct = Math.max(
      ...filteredEntries.map((e) => ((e.current_value ?? 0) / total) * 100),
      0,
    );

    if (filteredEntries.length === 1) {
      problems.push(t("mobilePortfolio.problems.single"));
      riskLevel = "high";
    } else if (maxSinglePct >= 60) {
      problems.push(
        t("mobilePortfolio.problems.highConcentration", {
          pct: Math.round(maxSinglePct),
        }),
      );
      riskLevel = "high";
    } else if (maxSinglePct >= 40) {
      problems.push(
        t("mobilePortfolio.problems.concentration", {
          pct: Math.round(maxSinglePct),
        }),
      );
      riskLevel = "moderate";
    }

    if (cryptoPct >= 50 && total > 0) {
      problems.push(t("mobilePortfolio.problems.crypto"));
      if (riskLevel === "low") riskLevel = "moderate";
    }

    if (totalCost > 0 && totalGainLossPercentage < -10) {
      bullets.push(t("mobilePortfolio.bullets.down"));
    }
    if (
      filteredEntries.length >= 2 &&
      Object.keys(filteredSummary.allocation || {}).length >= 2
    ) {
      bullets.push(
        t("mobilePortfolio.bullets.assetClasses", {
          count: Object.keys(filteredSummary.allocation).length,
        }),
      );
    }
    if (total > 0 && stockValue > 0) {
      bullets.push(
        t("mobilePortfolio.bullets.stocks", {
          pct: Math.round((stockValue / total) * 100),
        }),
      );
    }
    if (total > 0 && cryptoValue > 0) {
      bullets.push(
        t("mobilePortfolio.bullets.crypto", {
          pct: Math.round((cryptoValue / total) * 100),
        }),
      );
    }
    bullets.push(
      t(
        totalGainLossPercentage >= 0
          ? "mobilePortfolio.bullets.totalGain"
          : "mobilePortfolio.bullets.totalLoss",
        {
          value: formatCurrency(total),
          pct: formatPercent(Math.abs(totalGainLossPercentage), 1),
        },
      ),
    );

    let goalAlignment: "good_fit" | "risky" | "misaligned" =
      riskLevel === "high"
        ? "misaligned"
        : riskLevel === "moderate"
          ? "risky"
          : "good_fit";

    const insightCards: InsightCard[] = [];

    if (maxSinglePct >= 40) {
      insightCards.push({
        id: "concentration",
        title: t("mobilePortfolio.insights.concentration.title"),
        meaning: t("mobilePortfolio.insights.concentration.meaning", {
          pct: Math.round(maxSinglePct),
        }),
        why: t("mobilePortfolio.insights.concentration.why"),
        nextSteps: [
          t("mobilePortfolio.insights.concentration.step1"),
          t("mobilePortfolio.insights.concentration.step2"),
        ],
        confidence: "high",
      });
    }

    if (filteredEntries.length < 3) {
      insightCards.push({
        id: "diversification",
        title: t("mobilePortfolio.insights.diversification.title"),
        meaning: t("mobilePortfolio.insights.diversification.meaning", {
          count: filteredEntries.length,
        }),
        why: t("mobilePortfolio.insights.diversification.why"),
        nextSteps: [
          t("mobilePortfolio.insights.diversification.step1"),
          t("mobilePortfolio.insights.diversification.step2"),
        ],
        confidence: "medium",
      });
    }

    if (cryptoPct >= 30 && total > 0) {
      insightCards.push({
        id: "volatility",
        title: t("mobilePortfolio.insights.volatility.title"),
        meaning: t("mobilePortfolio.insights.volatility.meaning", {
          pct: Math.round(cryptoPct),
        }),
        why: t("mobilePortfolio.insights.volatility.why"),
        nextSteps: [
          t("mobilePortfolio.insights.volatility.step1"),
          t("mobilePortfolio.insights.volatility.step2"),
        ],
        confidence: "high",
      });
    }

    if (totalGainLossPercentage < -10) {
      insightCards.push({
        id: "drawdown",
        title: t("mobilePortfolio.insights.drawdown.title"),
        meaning: t("mobilePortfolio.insights.drawdown.meaning"),
        why: t("mobilePortfolio.insights.drawdown.why"),
        nextSteps: [
          t("mobilePortfolio.insights.drawdown.step1"),
          t("mobilePortfolio.insights.drawdown.step2"),
        ],
        confidence: "medium",
      });
    }

    if (insightCards.length === 0) {
      insightCards.push({
        id: "healthy",
        title: t("mobilePortfolio.insights.healthy.title"),
        meaning: t("mobilePortfolio.insights.healthy.meaning"),
        why: t("mobilePortfolio.insights.healthy.why"),
        nextSteps: [
          t("mobilePortfolio.insights.healthy.step1"),
          t("mobilePortfolio.insights.healthy.step2"),
        ],
        confidence: "medium",
      });
    }

    let nextAction: { type: "learn" | "adjust" | "explore"; label: string };
    if (riskLevel === "high" || filteredEntries.length === 1) {
      nextAction = {
        type: "learn",
        label: t("mobilePortfolio.nextAction.learn"),
      };
    } else if (riskLevel === "moderate" || maxSinglePct >= 40) {
      nextAction = {
        type: "adjust",
        label: t("mobilePortfolio.nextAction.adjust"),
      };
    } else {
      nextAction = {
        type: "explore",
        label: t("mobilePortfolio.nextAction.explore"),
      };
    }

    return {
      riskLevel,
      biggestProblem: problems[0] ?? null,
      goalAlignment,
      summaryBullets: bullets.slice(0, 5),
      nextAction,
      insightCards: insightCards.slice(0, 5),
      confidence: "medium",
    };
  }, [filteredSummary, filteredEntries, totalGainLossPercentage, t]);

  // ── AI explanation ────────────────────────────────────────────────────────

  const handleAiExplain = useCallback(async () => {
    if (!filteredSummary || filteredEntries.length === 0) return;

    const topHoldings = filteredEntries
      .slice()
      .sort((a, b) => (b.current_value || 0) - (a.current_value || 0))
      .slice(0, 3)
      .map(
        (e) =>
          `${e.symbol.toUpperCase()} (${e.asset_type}): ${formatCurrency(e.current_value || 0)}`,
      )
      .join(", ");

    const allocationSummary = Object.entries(filteredSummary.allocation || {})
      .map(([type, val]) => {
        const pct =
          filteredSummary.total_value > 0
            ? (Number(val) / filteredSummary.total_value) * 100
            : 0;
        return `${type}: ${pct.toFixed(1)}%`;
      })
      .join(", ");

    const prompt = [
      "You are a practical personal finance coach.",
      "Explain this learner's portfolio results in simple language.",
      `Total portfolio value: ${formatCurrency(filteredSummary.total_value || 0)}`,
      `Total gain/loss: ${formatCurrency(filteredSummary.total_gain_loss || 0)}`,
      `Total gain/loss percentage: ${totalGainLossPercentage.toFixed(1)}%`,
      `Allocation mix: ${allocationSummary || "N/A"}`,
      `Top holdings: ${topHoldings || "N/A"}`,
      "Return 3 short bullets:",
      "- What this means now",
      "- Biggest risk to watch",
      "- One practical next step",
      "Keep it under 120 words.",
    ].join("\n");

    setAiLoading(true);
    setAiError(null);
    setAiText("");
    setAiSheetOpen(true);

    try {
      const response = await requestAiTutorResponse(prompt);
      if (!response) throw new Error("Empty response");
      setAiText(response);
    } catch (e) {
      logDevError("tools/portfolio/ai-tutor", e);
      setAiError(t("mobilePortfolio.ai.error"));
    } finally {
      setAiLoading(false);
    }
  }, [filteredEntries, filteredSummary, totalGainLossPercentage, t]);

  // ── Share / Export ────────────────────────────────────────────────────────

  const handleShare = useCallback(async () => {
    if (!filteredSummary || filteredEntries.length === 0) return;
    const lines = [
      `📊 ${t("mobilePortfolio.share.heading")}`,
      t("mobilePortfolio.share.totalValue", {
        value: formatCurrency(filteredSummary.total_value),
      }),
      t("mobilePortfolio.share.totalGainLoss", {
        value: `${filteredSummary.total_gain_loss >= 0 ? "+" : ""}${formatCurrency(filteredSummary.total_gain_loss)}`,
        pct: formatPercent(totalGainLossPercentage, 1),
      }),
      "",
      t("mobilePortfolio.share.holdings"),
      ...filteredEntries.map(
        (e) =>
          `• ${e.symbol.toUpperCase()} (${t(`mobilePortfolio.assetType.${e.asset_type}`, { defaultValue: e.asset_type }).toLowerCase()}) — ${e.quantity} × ${formatCurrency(e.purchase_price)}${e.current_value ? ` → ${formatCurrency(e.current_value)}` : ""}`,
      ),
    ];
    await Share.share({
      message: lines.join("\n"),
      title: t("mobilePortfolio.share.title"),
    });
  }, [filteredSummary, filteredEntries, totalGainLossPercentage, t]);

  // ── Render ────────────────────────────────────────────────────────────────

  const allocationEntries = useMemo(
    () => Object.entries(filteredSummary?.allocation ?? {}),
    [filteredSummary],
  );

  const riskCfg = insight ? RISK_CONFIG[insight.riskLevel] : null;
  const alignCfg = insight ? ALIGNMENT_CONFIG[insight.goalAlignment] : null;

  if (loading) {
    return (
      <>
        <Stack.Screen
          options={{
            title: t("tools.entries.portfolio.title"),
            headerStyle: { backgroundColor: c.bg },
            headerTintColor: c.text,
            headerTitleStyle: {
              color: c.text,
              fontSize: 17,
              fontWeight: "600",
            },
            headerShadowVisible: false,
          }}
        />
        <PortfolioSkeleton />
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={
          {
            title: t("tools.entries.portfolio.title"),
            headerStyle: { backgroundColor: c.bg },
            headerTintColor: c.text,
            headerTitleStyle: {
              color: c.text,
              fontSize: 17,
              fontWeight: "600",
            },
            headerShadowVisible: false,
            headerRightContainerStyle: Platform.select({
              ios: {
                paddingRight: spacing.sm,
                justifyContent: "center",
                alignItems: "flex-end",
              },
              default: {
                paddingRight: spacing.xl,
                justifyContent: "center",
                alignItems: "flex-end",
              },
            }),
            headerRight: () => (
              <Pressable
                onPress={() => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setAddSheetOpen(true);
                }}
                accessibilityLabel={t("mobilePortfolio.add.a11y")}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={({ pressed }) => ({
                  padding: 4,
                  justifyContent: "center",
                  alignItems: "center",
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <View
                  style={
                    Platform.OS === "ios"
                      ? { transform: [{ translateX: 1.5 }] }
                      : undefined
                  }
                >
                  <Ionicons name="add" size={22} color={c.text} />
                </View>
              </Pressable>
            ),
          } as React.ComponentProps<typeof Stack.Screen>["options"] & {
            headerRightContainerStyle?: object;
          }
        }
      />

      <FlatList
        data={filteredEntries}
        keyExtractor={(item) =>
          String(item.id ?? `${item.symbol}-${item.quantity}`)
        }
        contentContainerStyle={[
          styles.list,
          { backgroundColor: c.bg, paddingHorizontal: spacing.lg + gutter },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={c.primary}
            colors={[c.primary]}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <WhyThisMattersMobile toolSlug="portfolio" />
            {/* Error banner */}
            {error && (
              <View
                style={[
                  styles.errorBanner,
                  { backgroundColor: c.errorBg, borderColor: c.error },
                ]}
              >
                <Text style={[styles.errorText, { color: c.error }]}>
                  {error}
                </Text>
              </View>
            )}

            {/* Real / Virtual toggle */}
            <View style={styles.modeToggle}>
              {(["real", "virtual"] as const).map((m) => (
                <Pressable
                  key={m}
                  onPress={() => setMode(m)}
                  style={[
                    styles.modeBtn,
                    mode === m && { backgroundColor: c.primary },
                    mode !== m && { borderColor: c.border, borderWidth: 1 },
                  ]}
                >
                  <Text
                    style={[
                      styles.modeBtnText,
                      { color: mode === m ? "#fff" : c.textMuted },
                    ]}
                  >
                    {t(`mobilePortfolio.mode.${m}`)}
                  </Text>
                </Pressable>
              ))}
            </View>
            {mode === "virtual" && virtualBalance !== null && (
              <Text style={[styles.balanceText, { color: c.textMuted }]}>
                {t("mobilePortfolio.virtualCash")}{" "}
                <Text style={{ color: c.text, fontWeight: "700" }}>
                  {formatCurrency(virtualBalance)}
                </Text>
              </Text>
            )}

            {/* Summary header */}
            {filteredSummary && filteredEntries.length > 0 && (
              <SummaryHeader
                summary={filteredSummary}
                totalGainLossPercentage={totalGainLossPercentage}
                holdingsCount={filteredEntries.length}
                totalCostBasis={totalCostBasis}
                periodLabel={performanceStartLabel}
                quotesUpdatedAt={portfolioQuery.data?.quotesUpdatedAt}
              />
            )}

            {/* Empty state */}
            {filteredEntries.length === 0 && mode === "virtual" && (
              <VirtualEmptyState
                onExploreMarket={() =>
                  router.push(href("/(tabs)/tools/market-explorer"))
                }
              />
            )}
            {filteredEntries.length === 0 && mode === "real" && (
              <RealEmptyState
                onTryStock={handleDemoStock}
                onTryCrypto={handleDemoCrypto}
              />
            )}

            {/* Pie + allocation bars */}
            {filteredSummary &&
              filteredEntries.length > 0 &&
              allocationEntries.length > 0 && (
                <View
                  style={[
                    styles.card,
                    { backgroundColor: c.surface, borderColor: c.border },
                    shadows.sm,
                  ]}
                >
                  <Text style={[styles.sectionTitle, { color: c.text }]}>
                    {t("mobilePortfolio.assetAllocation")}
                  </Text>
                  {filteredSummary && (
                    <PortfolioPieChart summary={filteredSummary} size={220} />
                  )}
                  <View
                    style={[styles.divider, { backgroundColor: c.border }]}
                  />
                  <View style={styles.barsSection}>
                    {allocationEntries.map(([type, value], i) => (
                      <AllocationBar
                        key={type}
                        label={t(`mobilePortfolio.allocationType.${type}`, {
                          defaultValue:
                            type.charAt(0).toUpperCase() +
                            type.slice(1).replace("_", " "),
                        })}
                        value={Number(value)}
                        total={filteredSummary?.total_value ?? 0}
                        color={PIE_COLORS[i % PIE_COLORS.length]}
                      />
                    ))}
                  </View>
                </View>
              )}

            {/* Insight panel */}
            {insight && (
              <View
                style={[
                  styles.card,
                  {
                    backgroundColor: c.surface,
                    borderWidth: 2,
                    borderColor: c.primary + "33",
                  },
                  shadows.sm,
                ]}
              >
                <Text style={[styles.sectionTitle, { color: c.text }]}>
                  {t("mobilePortfolio.insight.title")}
                </Text>

                {/* Badges row */}
                <View style={styles.badgeRow}>
                  {riskCfg && (
                    <View
                      style={[styles.badge, { backgroundColor: riskCfg.bg }]}
                    >
                      <Text style={[styles.badgeText, { color: riskCfg.text }]}>
                        {t(riskCfg.labelKey)}
                      </Text>
                    </View>
                  )}
                  {alignCfg && (
                    <View
                      style={[styles.badge, { backgroundColor: alignCfg.bg }]}
                    >
                      <Text
                        style={[styles.badgeText, { color: alignCfg.text }]}
                      >
                        {t(alignCfg.labelKey)}
                      </Text>
                    </View>
                  )}
                  <View
                    style={[styles.badge, { backgroundColor: c.surfaceOffset }]}
                  >
                    <Text style={[styles.badgeText, { color: c.textMuted }]}>
                      {t(`mobilePortfolio.confidence.${insight.confidence}`)}
                    </Text>
                  </View>
                </View>

                {/* Risk & problem summary */}
                <View style={styles.insightGrid}>
                  <View style={styles.insightCell}>
                    <Text style={[styles.insightLabel, { color: c.textMuted }]}>
                      {t("mobilePortfolio.insight.isRisky")}
                    </Text>
                    <Text style={[styles.insightValue, { color: c.text }]}>
                      {insight.riskLevel === "low"
                        ? t("mobilePortfolio.insight.riskLow")
                        : insight.riskLevel === "moderate"
                          ? t("mobilePortfolio.insight.riskModerate")
                          : t("mobilePortfolio.insight.riskHigh")}
                    </Text>
                  </View>
                  <View style={styles.insightCell}>
                    <Text style={[styles.insightLabel, { color: c.textMuted }]}>
                      {t("mobilePortfolio.insight.biggestIssue")}
                    </Text>
                    <Text style={[styles.insightValue, { color: c.text }]}>
                      {insight.biggestProblem ??
                        t("mobilePortfolio.insight.nothingMajor")}
                    </Text>
                  </View>
                </View>

                {/* Summary bullets */}
                <Text style={[styles.insightLabel, { color: c.textMuted }]}>
                  {t("tools.portfolio.inPlainEnglish")}
                </Text>
                <View style={styles.bulletList}>
                  {insight.summaryBullets.map((b, i) => (
                    <View key={i} style={styles.bulletRow}>
                      <View
                        style={[
                          styles.bulletDot,
                          { backgroundColor: c.primary },
                        ]}
                      />
                      <Text style={[styles.bulletText, { color: c.text }]}>
                        {b}
                      </Text>
                    </View>
                  ))}
                </View>

                {/* Insight cards — horizontal scroll */}
                <Text
                  style={[
                    styles.insightLabel,
                    { color: c.textMuted, marginTop: spacing.sm },
                  ]}
                >
                  {t("mobilePortfolio.insight.actOn")}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.insightCardsRow}
                >
                  {insight.insightCards.map((card) => (
                    <InsightCardComponent key={card.id} card={card} />
                  ))}
                </ScrollView>

                {/* Action buttons */}
                <View style={styles.actionRow}>
                  <Pressable
                    onPress={() => {
                      void handleAiExplain();
                    }}
                    style={({ pressed }) => [
                      styles.aiBtn,
                      { borderColor: c.border, opacity: pressed ? 0.7 : 1 },
                    ]}
                  >
                    <Text style={[styles.aiBtnText, { color: c.text }]}>
                      {t("mobilePortfolio.ai.cta")}
                    </Text>
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.ctaBtn,
                      {
                        backgroundColor: c.primary,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.ctaBtnText, { color: c.textOnPrimary }]}
                    >
                      {insight.nextAction.label}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}

            {/* Holdings header */}
            {filteredEntries.length > 0 && (
              <View style={styles.holdingsHeader}>
                <Text style={[styles.sectionTitle, { color: c.text }]}>
                  {t("mobilePortfolio.holdings")}
                </Text>
                <View style={styles.holdingsActions}>
                  <Text style={[styles.holdingsCount, { color: c.textMuted }]}>
                    {t("mobilePortfolio.entries", {
                      count: filteredEntries.length,
                    })}
                  </Text>
                  <Pressable
                    onPress={() => {
                      void handleShare();
                    }}
                    style={({ pressed }) => [
                      styles.shareBtn,
                      { opacity: pressed ? 0.6 : 1 },
                    ]}
                    accessibilityLabel={t("mobilePortfolio.share.a11y")}
                  >
                    <Text
                      style={[styles.shareBtnText, { color: c.primaryText }]}
                    >
                      {t("mobilePortfolio.share.button")}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.holdingItem}>
            <HoldingCard entry={item} onDelete={handleDelete} />
          </View>
        )}
        ListEmptyComponent={null}
        ListFooterComponent={<View style={{ height: 100 }} />}
      />

      {/* Sheets */}
      <AddEntrySheet
        visible={addSheetOpen}
        onClose={() => {
          setAddSheetOpen(false);
          setDemoEntry(null);
        }}
        prefill={demoEntry}
        onAdded={() => void invalidatePortfolioTools()}
        isPaperTrade={mode === "virtual"}
        onFirstTrade={handleFirstTrade}
      />
      <AiExplanationSheet
        visible={aiSheetOpen}
        onClose={() => setAiSheetOpen(false)}
        loading={aiLoading}
        error={aiError}
        text={aiText}
      />

      {/* XP earned banner */}
      {xpBanner != null && (
        <View
          pointerEvents="none"
          style={[
            xpBannerStyles.banner,
            { backgroundColor: c.surface, borderColor: c.border },
            shadows.lg,
          ]}
        >
          <Text style={xpBannerStyles.emoji}>⚡</Text>
          <Text style={[xpBannerStyles.text, { color: c.text }]}>
            {t("mobilePortfolio.firstInvestorBanner", { xp: xpBanner })}
          </Text>
          <Text style={xpBannerStyles.badge}>🥉</Text>
        </View>
      )}
    </>
  );
}

const xpBannerStyles = StyleSheet.create({
  banner: {
    position: "absolute",
    bottom: 100,
    left: spacing.xl,
    right: spacing.xl,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  emoji: { fontSize: 20 },
  text: { flex: 1, fontSize: typography.sm, fontWeight: "700" },
  badge: { fontSize: 20 },
});

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  list: {
    padding: spacing.lg,
    gap: spacing.md,
    flexGrow: 1,
  },
  header: { gap: spacing.md, marginBottom: spacing.md },

  modeToggle: {
    flexDirection: "row",
    justifyContent: "center",
    gap: spacing.sm,
  },
  modeBtn: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  modeBtnText: { fontSize: typography.sm, fontWeight: "600" },
  balanceText: { textAlign: "center", fontSize: typography.sm },

  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md,
  },
  sectionTitle: {
    fontSize: typography.md,
    fontWeight: "700",
  },
  divider: { height: 1 },
  barsSection: { gap: spacing.md },

  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  badge: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: typography.xs,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },

  insightGrid: {
    flexDirection: "row",
    gap: spacing.md,
  },
  insightCell: { flex: 1, gap: spacing.xs },
  insightLabel: {
    fontSize: typography.xs,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  insightValue: {
    fontSize: typography.sm,
    lineHeight: 18,
  },

  bulletList: { gap: spacing.xs },
  bulletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  bulletDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    marginTop: 5,
    flexShrink: 0,
  },
  bulletText: { flex: 1, fontSize: typography.sm, lineHeight: 18 },

  insightCardsRow: {
    gap: spacing.md,
    paddingRight: spacing.lg,
  },

  actionRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  aiBtn: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  aiBtnText: {
    fontSize: typography.xs,
    fontWeight: "600",
  },
  ctaBtn: {
    borderRadius: radius.full,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  ctaBtnText: {
    fontSize: typography.sm,
    fontWeight: "700",
  },

  holdingsHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: spacing.xs,
  },
  holdingsActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  holdingsCount: { fontSize: typography.xs },
  shareBtn: { padding: spacing.xs },
  shareBtnText: { fontSize: typography.sm, fontWeight: "600" },

  holdingItem: { marginBottom: spacing.sm },

  errorBanner: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  errorText: { fontSize: typography.sm },
});
