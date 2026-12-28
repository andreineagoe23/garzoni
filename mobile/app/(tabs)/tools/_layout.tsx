import { Stack } from "expo-router";
import { useTranslation } from "react-i18next";
import { useTheme } from "../../../src/theme/ThemeContext";
import { useToolOpenEvent } from "../../../src/components/tools/useToolOpenEvent";
import { useToolsHeader } from "../../../src/components/tools/useToolsHeader";

export default function ToolsStackLayout() {
  const { colors } = useTheme();
  const { t } = useTranslation("common");
  // Quest "tool" steps advance off this event; only the other stack fired it.
  useToolOpenEvent();
  // Same controls as the root tools stack — switching tools used to drop the
  // ⊞ button because only that other stack had it.
  const { headerRight, headerLeft, switcher } = useToolsHeader();

  return (
    <>
      <Stack
        screenOptions={{
          headerTintColor: colors.text,
          headerStyle: { backgroundColor: colors.surface },
          headerTitleStyle: { color: colors.text },
          contentStyle: { backgroundColor: colors.bg },
          gestureEnabled: true,
          presentation: "card",
          headerRight,
          headerLeft,
        }}
      >
        <Stack.Screen
          name="index"
          options={{
            headerShown: false,
            // iOS back button uses previous route title; without this it shows "index".
            title: t("nav.tools"),
          }}
        />
        <Stack.Screen
          name="personal-cfo"
          options={{ title: t("tools.entries.personal-cfo.title") }}
        />
        <Stack.Screen
          name="personal-cfo-coach"
          options={{ headerShown: false, presentation: "modal" }}
        />
        <Stack.Screen
          name="budget-planner"
          options={{ title: t("tools.entries.budget-planner.title") }}
        />
        <Stack.Screen
          name="statement-import"
          options={{ title: t("tools.entries.statement-import.title") }}
        />
        <Stack.Screen
          name="receipt-scan"
          // The screen draws its own header and Done button.
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="portfolio"
          options={{ title: t("tools.entries.portfolio.title") }}
        />
        <Stack.Screen
          name="reality-check"
          options={{ title: t("mobileTools.titles.realityCheck") }}
        />
        <Stack.Screen
          name="calendar"
          options={{ title: t("tools.entries.calendar.title") }}
        />
        <Stack.Screen
          name="next-steps"
          options={{ title: t("mobileTools.titles.nextSteps") }}
        />
        <Stack.Screen
          name="market-explorer"
          options={{ title: t("tools.entries.market-explorer.title") }}
        />
        <Stack.Screen
          name="[tool]"
          options={{ title: t("mobileTools.titles.tool") }}
        />
      </Stack>

      {switcher}
    </>
  );
}
