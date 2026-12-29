/**
 * Receipt / Statement Scan — Pro-only screen.
 * Pick image → GPT-4o vision analysis → spending breakdown + lesson recommendation.
 */
import React, { useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import {
  apiClient,
  fetchEntitlements,
  queryKeys,
  staleTimes,
} from "@garzoni/core";
import { useQuery } from "@tanstack/react-query";
import { brand } from "../src/theme/brand";
import { useThemeColors } from "../src/theme/ThemeContext";
import { spacing, typography, radius } from "../src/theme/tokens";
import { useScreenGutter } from "../src/utils/platform";
import LoadingSpinner from "../src/components/ui/LoadingSpinner";
import type { ThemeColors } from "../src/theme/palettes";

type Category = {
  name: string;
  amount: number;
  percent: number;
  emoji: string;
};
type Lesson = { title: string; content_id: number; content_type: string };
type ScanResult = {
  categories: Category[];
  insight: string;
  tip: string;
  recommended_lessons: Lesson[];
};

function createStyles(c: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.bg },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    title: { fontSize: typography.lg, fontWeight: "700", color: c.text },
    closeText: { fontSize: typography.md, color: c.textMuted },
    scroll: { flex: 1, padding: spacing.lg },
    pickBtn: {
      backgroundColor: c.accent,
      borderRadius: radius.lg,
      paddingVertical: spacing.md,
      alignItems: "center",
      marginBottom: spacing.lg,
    },
    pickBtnText: {
      color: brand.bgDark,
      fontWeight: "700",
      fontSize: typography.base,
    },
    card: {
      backgroundColor: c.surfaceElevated,
      borderRadius: radius.lg,
      padding: spacing.md,
      marginBottom: spacing.md,
      borderWidth: 1,
      borderColor: c.border,
    },
    sectionLabel: {
      fontSize: 10,
      fontWeight: "700",
      letterSpacing: 0.8,
      color: c.accentText,
      textTransform: "uppercase",
      marginBottom: spacing.sm,
    },
    bodyText: { fontSize: typography.base, color: c.text, lineHeight: 22 },
    categoryRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: spacing.xs,
    },
    categoryName: { fontSize: typography.base, color: c.text, flex: 1 },
    categoryPct: { fontSize: typography.sm, color: c.textMuted },
    lessonItem: {
      paddingVertical: spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: c.border + "40",
    },
    lessonText: {
      fontSize: typography.base,
      color: c.accentText,
      fontWeight: "600",
    },
    proGate: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: spacing.xl,
      gap: spacing.md,
    },
    proTitle: {
      fontSize: typography.lg,
      fontWeight: "700",
      color: c.text,
      textAlign: "center",
    },
    proBody: {
      fontSize: typography.base,
      color: c.textMuted,
      textAlign: "center",
    },
    upgradeBtn: {
      backgroundColor: c.accent,
      borderRadius: radius.lg,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.xl,
    },
    upgradeBtnText: {
      color: brand.bgDark,
      fontWeight: "700",
      fontSize: typography.base,
    },
  });
}

export default function Scan() {
  const c = useThemeColors();
  const gutter = useScreenGutter();
  const styles = createStyles(c);
  const { t } = useTranslation("common");

  const { data: entitlementsRaw } = useQuery({
    queryKey: queryKeys.entitlements(),
    queryFn: () => fetchEntitlements().then((r) => r.data),
    staleTime: staleTimes.entitlements,
  });
  const entitlements = entitlementsRaw;
  const scanEntitlement = entitlements?.features?.ai_scan;
  const canScan = scanEntitlement?.enabled === true;

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);

  const pickAndScan = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert(
        t("mobileUi.common.permissionRequired"),
        t("mobileUi.scan.permissionBody"),
      );
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
      allowsEditing: false,
    });
    if (picked.canceled || !picked.assets?.[0]) return;

    const asset = picked.assets[0];
    setLoading(true);
    setResult(null);
    try {
      const formData = new FormData();
      const uri = asset.uri;
      const mimeType = asset.mimeType || "image/jpeg";
      const ext = mimeType.split("/")[1] || "jpg";
      formData.append("image", {
        uri,
        name: `receipt.${ext}`,
        type: mimeType,
      } as any);

      const res = await apiClient.post("/scan/", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setResult(res.data);
    } catch (e: any) {
      const msg = e?.response?.data?.error || t("mobileUi.scan.failedBody");
      Alert.alert(t("mobileUi.scan.failedTitle"), msg);
    } finally {
      setLoading(false);
    }
  };

  const header = (
    <View style={styles.header}>
      <Text style={styles.title}>{t("mobileUi.scan.title")}</Text>
      <Pressable onPress={() => router.back()} accessibilityRole="button">
        <Text style={styles.closeText}>{t("legalMobile.close")}</Text>
      </Pressable>
    </View>
  );

  if (!canScan) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <View style={styles.proGate}>
          <Text style={styles.proTitle}>{t("mobileUi.scan.proTitle")}</Text>
          <Text style={styles.proBody}>{t("mobileUi.scan.proBody")}</Text>
          <Pressable
            style={styles.upgradeBtn}
            onPress={() => router.push("/subscriptions")}
          >
            <Text style={styles.upgradeBtnText}>
              {t("mobileUi.common.upgradeToPro")}
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {header}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{
          paddingBottom: spacing.xl,
          paddingHorizontal: gutter,
        }}
      >
        <Pressable
          style={styles.pickBtn}
          onPress={pickAndScan}
          disabled={loading}
        >
          <Text style={styles.pickBtnText}>
            {loading ? t("mobileUi.scan.analysing") : t("mobileUi.scan.pick")}
          </Text>
        </Pressable>

        {loading && (
          <View style={{ alignItems: "center", marginTop: spacing.xl }}>
            <LoadingSpinner size="lg" color={c.accentText} />
            <Text
              style={[
                styles.bodyText,
                { marginTop: spacing.sm, color: c.textMuted },
              ]}
            >
              {t("mobileUi.scan.reading")}
            </Text>
          </View>
        )}

        {result && (
          <>
            {/* Insight */}
            <View style={styles.card}>
              <Text style={styles.sectionLabel}>
                {t("mobileUi.scan.insight")}
              </Text>
              <Text style={styles.bodyText}>{result.insight}</Text>
            </View>

            {/* Categories */}
            {result.categories?.length > 0 && (
              <View style={styles.card}>
                <Text style={styles.sectionLabel}>
                  {t("mobileUi.scan.breakdown")}
                </Text>
                {result.categories.map((cat, i) => (
                  <View key={i} style={styles.categoryRow}>
                    <Text style={styles.categoryName}>
                      {cat.emoji} {cat.name}
                    </Text>
                    <Text style={styles.categoryPct}>{cat.percent}%</Text>
                  </View>
                ))}
              </View>
            )}

            {/* Tip */}
            {result.tip && (
              <View style={styles.card}>
                <Text style={styles.sectionLabel}>
                  {t("mobileUi.scan.tip")}
                </Text>
                <Text style={styles.bodyText}>{result.tip}</Text>
              </View>
            )}

            {/* Recommended lessons */}
            {result.recommended_lessons?.length > 0 && (
              <View style={styles.card}>
                <Text style={styles.sectionLabel}>
                  {t("mobileUi.scan.lessons")}
                </Text>
                {result.recommended_lessons.map((lesson, i) => (
                  <View key={i} style={styles.lessonItem}>
                    <Text style={styles.lessonText}>{lesson.title}</Text>
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
