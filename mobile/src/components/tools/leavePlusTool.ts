import { i18n } from "@garzoni/core";
import { router } from "expo-router";
import Toast from "react-native-toast-message";
import { href } from "../../navigation/href";

/**
 * Sends a free user who opened a Plus tool by link back to the tools hub, and
 * says why. `planKnown` is false when the plan lookup failed, where "this is a
 * Plus tool" could be wrong for a paying user.
 */
export function leavePlusTool(planKnown: boolean): void {
  if (planKnown) {
    Toast.show({
      type: "info",
      text1: i18n.t("tools.hub.plusOnlyTitle"),
      text2: i18n.t("tools.hub.plusOnlyBody"),
    });
  }
  router.replace(href("/(tabs)/tools"));
}
