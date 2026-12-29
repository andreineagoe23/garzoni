import { useCallback, useState } from "react";
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router, Stack } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import Toast from "react-native-toast-message";
import { useTranslation } from "react-i18next";
import {
  fetchBadges,
  fetchProfile,
  fetchRewardsDonate,
  fetchRewardsShop,
  fetchUserBadges,
  purchaseReward,
  queryKeys,
  staleTimes,
} from "@garzoni/core";
import RewardCard, {
  type RewardItem,
} from "../src/components/rewards/RewardCard";
import BadgeGrid from "../src/components/rewards/BadgeGrid";
import XPProgressCard from "../src/components/rewards/XPProgressCard";
import ConfirmRedeemSheet from "../src/components/rewards/ConfirmRedeemSheet";
import { useThemeColors } from "../src/theme/ThemeContext";
import { spacing, typography } from "../src/theme/tokens";
import { safeImpactAsync } from "../src/utils/safeHaptics";
import { useScreenGutter } from "../src/utils/platform";

export default function RewardsScreen() {
  const { t } = useTranslation("common");
  const c = useThemeColors();
  const gutter = useScreenGutter();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"shop" | "donate">("shop");
  const [confirmItem, setConfirmItem] = useState<RewardItem | null>(null);

  const profileQuery = useQuery({
    queryKey: queryKeys.profile(),
    queryFn: () => fetchProfile().then((r) => r.data),
    staleTime: staleTimes.profile,
  });

  const badgesCatalogQuery = useQuery({
    queryKey: queryKeys.badgesCatalog(),
    queryFn: () => fetchBadges().then((r) => r.data),
    staleTime: staleTimes.progressSummary,
  });

  const userBadgesQuery = useQuery({
    queryKey: queryKeys.userBadges(),
    queryFn: () => fetchUserBadges().then((r) => r.data),
    staleTime: staleTimes.progressSummary,
  });

  const shopQuery = useQuery({
    queryKey: queryKeys.rewardsShop(),
    queryFn: () => fetchRewardsShop().then((r) => r.data as RewardItem[]),
    staleTime: staleTimes.progressSummary,
  });

  const donateQuery = useQuery({
    queryKey: queryKeys.rewardsDonate(),
    queryFn: () => fetchRewardsDonate().then((r) => r.data as RewardItem[]),
    staleTime: staleTimes.progressSummary,
  });

  const purchaseMutation = useMutation({
    mutationFn: (rewardId: number | string) => purchaseReward(rewardId),
    onSuccess: () => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile() });
      setConfirmItem(null);
      Toast.show({
        type: "success",
        text1:
          tab === "donate"
            ? t("mobileUi.rewards.donationSent")
            : t("mobileUi.rewards.redeemed"),
        text2: t("mobileUi.rewards.balanceUpdated"),
      });
    },
    onError: (err: unknown) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || t("shared.somethingWentWrong");
      Toast.show({
        type: "error",
        text1: t("mobileUi.rewards.failed"),
        text2: msg,
      });
    },
  });

  const balance = Number(profileQuery.data?.earned_money ?? 0) || 0;
  const points = Number(profileQuery.data?.points ?? 0) || 0;
  const data =
    tab === "shop" ? (shopQuery.data ?? []) : (donateQuery.data ?? []);
  const tabLoading =
    tab === "shop" ? shopQuery.isPending : donateQuery.isPending;

  const onRefresh = useCallback(() => {
    void profileQuery.refetch();
    void shopQuery.refetch();
    void donateQuery.refetch();
    void badgesCatalogQuery.refetch();
    void userBadgesQuery.refetch();
  }, [
    profileQuery,
    shopQuery,
    donateQuery,
    badgesCatalogQuery,
    userBadgesQuery,
  ]);

  const refreshing =
    shopQuery.isFetching ||
    donateQuery.isFetching ||
    profileQuery.isFetching ||
    badgesCatalogQuery.isFetching ||
    userBadgesQuery.isFetching;

  const listHeader = (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={[styles.balance, { color: c.text }]}>
        {t("mobileUi.rewards.coinBalance")}{" "}
        <Text style={{ color: c.accentText, fontWeight: "800" }}>
          {balance}
        </Text>
      </Text>
      <XPProgressCard points={points} />
      <View style={{ marginTop: spacing.md }}>
        {/* The card owns its own heading + unlocked count now. */}
        <BadgeGrid
          catalog={badgesCatalogQuery.data ?? []}
          earned={userBadgesQuery.data ?? []}
        />
      </View>
      <Pressable
        onPress={() => router.push("/leaderboard")}
        style={[
          styles.lbLink,
          { borderColor: c.primary, backgroundColor: `${c.primary}12` },
        ]}
      >
        <Text
          style={{
            color: c.primaryText,
            fontWeight: "800",
            fontSize: typography.sm,
          }}
        >
          {t("mobileUi.rewards.viewLeaderboard")}
        </Text>
      </Pressable>
      <View style={styles.tabs}>
        {(["shop", "donate"] as const).map((tabId) => (
          <Pressable
            key={tabId}
            onPress={() => {
              void safeImpactAsync(Haptics.ImpactFeedbackStyle.Light);
              setTab(tabId);
            }}
            style={{
              flex: 1,
              paddingVertical: spacing.md,
              borderBottomWidth: 2,
              borderBottomColor: tab === tabId ? c.primary : "transparent",
            }}
          >
            <Text
              style={{
                textAlign: "center",
                fontWeight: "700",
                color: tab === tabId ? c.primaryText : c.textMuted,
                textTransform: "capitalize",
              }}
            >
              {tabId === "shop"
                ? t("rewards.tabs.shop")
                : t("rewards.tabs.donate")}
            </Text>
          </Pressable>
        ))}
      </View>
      {tabLoading ? (
        <Text
          style={{
            color: c.textMuted,
            textAlign: "center",
            marginTop: spacing.lg,
          }}
        >
          {t("courseDetail.loading")}
        </Text>
      ) : null}
    </View>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t("nav.rewards"),
          headerShown: true,
        }}
      />
      <View style={[styles.screen, { backgroundColor: c.bg }]}>
        <FlatList
          data={tabLoading ? [] : data}
          keyExtractor={(item) => String(item.id)}
          numColumns={2}
          columnWrapperStyle={
            data.length && !tabLoading ? { gap: spacing.md } : undefined
          }
          contentContainerStyle={{
            padding: spacing.lg,
            paddingHorizontal: spacing.lg + gutter,
            gap: spacing.md,
            paddingBottom: spacing.xxxl,
          }}
          ListHeaderComponent={listHeader}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={c.primary}
            />
          }
          renderItem={({ item }) => (
            // `alignItems: stretch` (the row default) + flex:1 on the card
            // chain makes both cells in a row the same height.
            <View style={{ flex: 1, maxWidth: "48%" }}>
              <RewardCard
                item={item}
                balance={balance}
                isDonate={tab === "donate"}
                onPress={(selected) => {
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setConfirmItem(selected);
                }}
              />
            </View>
          )}
          ListEmptyComponent={
            !tabLoading ? (
              <Text
                style={{
                  color: c.textMuted,
                  textAlign: "center",
                  marginTop: spacing.md,
                }}
              >
                {t("mobileUi.rewards.empty")}
              </Text>
            ) : null
          }
        />
      </View>

      <ConfirmRedeemSheet
        item={confirmItem}
        balance={balance}
        isDonate={tab === "donate"}
        isPending={purchaseMutation.isPending}
        onConfirm={() => {
          if (confirmItem) {
            purchaseMutation.mutate(confirmItem.id);
          }
        }}
        onCancel={() => setConfirmItem(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  balance: { fontSize: typography.md, marginBottom: spacing.md },
  sectionTitle: {
    fontSize: typography.sm,
    fontWeight: "800",
    marginBottom: spacing.sm,
  },
  lbLink: {
    marginTop: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
  },
  tabs: { flexDirection: "row", marginTop: spacing.lg },
});
