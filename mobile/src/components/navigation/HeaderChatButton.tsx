import { Pressable } from "react-native";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTheme } from "../../theme/ThemeContext";
import { navIcons } from "../../theme/navIcons";
import { href } from "../../navigation/href";

export function HeaderChatButton() {
  const { t } = useTranslation("common");
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => router.push(href("/chat"))}
      accessibilityRole="button"
      accessibilityLabel={t("mobileUi.nav.openTutor")}
      style={{ padding: 4 }}
    >
      <Ionicons
        name={navIcons.chat as keyof typeof Ionicons.glyphMap}
        size={22}
        color={colors.text}
      />
    </Pressable>
  );
}
