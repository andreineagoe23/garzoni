import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useThemeColors } from "../../../theme/ThemeContext";
import { spacing, typography } from "../../../theme/tokens";

export function EmptyState() {
  const c = useThemeColors();
  const { t } = useTranslation("common");
  return (
    <View style={styles.wrapper}>
      <Text style={styles.icon}>🎉</Text>
      <Text style={[styles.title, { color: c.text }]}>
        {t("mobileTools.nextSteps.doneTitle")}
      </Text>
      <Text style={[styles.body, { color: c.textMuted }]}>
        {t("mobileTools.nextSteps.doneBody")}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { alignItems: "center", gap: spacing.md, padding: spacing.xxxxl },
  icon: { fontSize: 56 },
  title: { fontSize: typography.xl, fontWeight: "700" },
  body: { fontSize: typography.sm, textAlign: "center", lineHeight: 20 },
});
