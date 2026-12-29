import React from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter, usePathname } from "expo-router";
import { useTranslation } from "react-i18next";
import { href } from "../../navigation/href";
import { useThemeColors } from "../../theme/ThemeContext";
import { navIcons } from "../../theme/navIcons";
import { radius, spacing, typography } from "../../theme/tokens";
import { MOBILE_TOOLS, type ToolGroup } from "./mobileToolsRegistry";
import { localizedToolSubtitle, localizedToolTitle } from "./toolI18n";

const ICON_MAP: Record<string, string> = {
  CalendarDays: "📅",
  PieChart: "📊",
  Target: "🎯",
  Globe: "🌍",
  Rss: "📰",
  TrendingUp: "📈",
  Footprints: "👣",
  PiggyBank: "🐷",
  Map: "🗺️",
  Newspaper: "📰",
  Briefcase: "💼",
  Wallet: "👛",
};

const GROUPS: ToolGroup[] = [
  "personal-cfo",
  "understand-world",
  "understand-myself",
  "decide-next",
];

type Props = {
  visible: boolean;
  onClose: () => void;
};

export default function ToolSwitcherSheet({ visible, onClose }: Props) {
  const c = useThemeColors();
  const { t } = useTranslation("common");
  const router = useRouter();
  const pathname = usePathname();

  function navigate(route: string) {
    onClose();
    const target = href(`/(tabs)/tools/${route}`);
    // Switching *between* tools swaps the screen rather than stacking it, so
    // back still returns to whatever opened the tool (missions, dashboard)
    // instead of walking through every tool the user browsed.
    const inTool = pathname.split("/").filter(Boolean)[0] === "tools";
    if (inTool) router.replace(target);
    else router.push(target);
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <Pressable style={styles.backdrop} onPress={onClose} />

      <View
        style={[
          styles.sheet,
          { backgroundColor: c.surface, borderColor: c.border },
        ]}
      >
        {/* Handle */}
        <View style={[styles.handle, { backgroundColor: c.border }]} />

        <Text style={[styles.heading, { color: c.text }]}>
          {t("tools.workspace.switcherLabel")}
        </Text>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scroll}
        >
          {GROUPS.map((group, gi) => {
            const tools = MOBILE_TOOLS.filter((t) => t.group === group);
            return (
              <View key={group} style={gi > 0 ? styles.groupSep : undefined}>
                <Text style={[styles.groupLabel, { color: c.textFaint }]}>
                  {t(`tools.groups.${group}.label`).toUpperCase()}
                </Text>
                {tools.map((tool) => {
                  const isActive = pathname.includes(tool.route);
                  const emoji = ICON_MAP[tool.icon] ?? "🔧";
                  return (
                    <Pressable
                      key={tool.id}
                      onPress={() => navigate(tool.route)}
                      style={({ pressed }) => [
                        styles.row,
                        {
                          backgroundColor: isActive
                            ? c.primary + "18"
                            : pressed
                              ? c.surfaceOffset
                              : "transparent",
                          borderRadius: radius.lg,
                        },
                      ]}
                    >
                      <Text style={styles.emoji}>{emoji}</Text>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.toolTitle,
                            { color: isActive ? c.primaryText : c.text },
                          ]}
                        >
                          {localizedToolTitle(t, tool)}
                        </Text>
                        <Text
                          style={[styles.toolSub, { color: c.textMuted }]}
                          numberOfLines={1}
                        >
                          {localizedToolSubtitle(t, tool)}
                        </Text>
                      </View>
                      {(tool.plusOnly || tool.proOnly) && (
                        <Ionicons
                          name={navIcons.plusOnly}
                          size={14}
                          color={c.accentText}
                        />
                      )}
                      {isActive && (
                        <View
                          style={[
                            styles.activeDot,
                            { backgroundColor: c.primary },
                          ]}
                        />
                      )}
                    </Pressable>
                  );
                })}
              </View>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  sheet: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: 1,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxxl,
    maxHeight: "80%",
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: spacing.lg,
  },
  heading: {
    fontSize: typography.base,
    fontWeight: "700",
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  scroll: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  groupSep: {
    marginTop: spacing.xl,
  },
  groupLabel: {
    fontSize: typography.xs,
    fontWeight: "700",
    letterSpacing: 0.8,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md,
    gap: spacing.md,
    marginBottom: 2,
  },
  emoji: {
    fontSize: 20,
    width: 28,
    textAlign: "center",
  },
  toolTitle: {
    fontSize: typography.sm,
    fontWeight: "600",
  },
  toolSub: {
    fontSize: typography.xs,
    marginTop: 1,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
