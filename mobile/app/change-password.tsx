import { useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Stack } from "expo-router";
import { useTranslation } from "react-i18next";
import * as Haptics from "expo-haptics";
import Toast from "react-native-toast-message";
import { useQuery } from "@tanstack/react-query";
import {
  changePassword,
  fetchUserSettings,
  queryKeys,
  requestPasswordReset,
} from "@garzoni/core";
import { AppText, Button, FormInput, Skeleton } from "../src/components/ui";
import KeyboardAwareScrollView from "../src/components/ui/KeyboardAwareScrollView";
import { safeRouterBack } from "../src/navigation/safeRouterBack";
import { useAuthSession } from "../src/auth/AuthContext";
import { useThemeColors } from "../src/theme/ThemeContext";
import { spacing, typography, radius } from "../src/theme/tokens";
import { useScreenGutter } from "../src/utils/platform";

export default function ChangePasswordScreen() {
  const c = useThemeColors();
  const gutter = useScreenGutter();
  const { t } = useTranslation("common");
  const { applyTokens } = useAuthSession();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [linkSentTo, setLinkSentTo] = useState("");

  const settingsQuery = useQuery({
    queryKey: queryKeys.userSettings(),
    queryFn: () => fetchUserSettings().then((r) => r.data),
    staleTime: 0,
  });
  // Google/Apple accounts have no password to change. Anything but an explicit
  // `false` (older server, failed request) keeps the normal form.
  const noPassword = settingsQuery.data?.has_password === false;
  const email = String(settingsQuery.data?.profile?.email ?? "");

  const styles = useMemo(
    () =>
      StyleSheet.create({
        flex: { flex: 1, backgroundColor: c.bg },
        container: {
          padding: spacing.xxl,
          paddingHorizontal: spacing.xxl + gutter,
          paddingTop: spacing.lg,
        },
        errorBanner: {
          backgroundColor: c.errorBg,
          borderRadius: radius.md,
          padding: spacing.md,
          marginBottom: spacing.lg,
        },
        errorText: { color: c.error, fontSize: typography.sm },
        body: {
          color: c.textMuted,
          fontSize: typography.base,
          marginBottom: spacing.lg,
        },
      }),
    [c, gutter],
  );

  const onSubmit = async () => {
    setError("");
    if (!current || !next || !confirm) {
      setError(t("settings.password.fillAll"));
      return;
    }
    if (next.length < 8) {
      setError(t("settings.password.newMinLength"));
      return;
    }
    if (next !== confirm) {
      setError(t("settings.password.newMismatch"));
      return;
    }
    setLoading(true);
    try {
      const { data } = await changePassword({
        current_password: current,
        new_password: next,
        confirm_password: confirm,
      });
      // Backend revoked our old refresh token; adopt the fresh pair so this
      // device stays logged in instead of failing on the next refresh.
      if (data?.access) {
        await applyTokens(data.access, data.refresh);
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Toast.show({
        type: "success",
        text1: t("settings.success.passwordUpdated"),
      });
      safeRouterBack("/(tabs)/profile");
    } catch (e: unknown) {
      const err = e as { response?: { data?: { error?: string } } };
      setError(
        typeof err.response?.data?.error === "string"
          ? err.response.data.error
          : t("settings.password.couldNotChange"),
      );
    } finally {
      setLoading(false);
    }
  };

  const onSendLink = async () => {
    setError("");
    setLoading(true);
    try {
      await requestPasswordReset(email);
      setLinkSentTo(email);
    } catch {
      setError(t("auth.forgotPassword.error"));
    } finally {
      setLoading(false);
    }
  };

  const addPassword = (
    <>
      <AppText style={styles.body}>
        {linkSentTo
          ? t("settings.password.addSent", { email: linkSentTo })
          : t(
              email
                ? "settings.password.addBody"
                : "settings.password.addNoEmail",
            )}
      </AppText>
      {email && !linkSentTo ? (
        <Button loading={loading} onPress={() => void onSendLink()}>
          {t("settings.password.addSend")}
        </Button>
      ) : null}
    </>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t(
            noPassword
              ? "settings.password.addTitle"
              : "settings.password.title",
          ),
          headerShown: true,
        }}
      />
      <KeyboardAwareScrollView
        style={styles.flex}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}
        {settingsQuery.isLoading ? (
          <Skeleton width="100%" height={180} />
        ) : noPassword ? (
          addPassword
        ) : (
          <>
            <FormInput
              label={t("settings.password.current")}
              secureTextEntry
              textContentType="password"
              autoComplete="current-password"
              autoCorrect={false}
              value={current}
              onChangeText={setCurrent}
              autoCapitalize="none"
            />
            <FormInput
              label={t("settings.password.new")}
              secureTextEntry
              textContentType="newPassword"
              autoComplete="password-new"
              autoCorrect={false}
              value={next}
              onChangeText={setNext}
              autoCapitalize="none"
            />
            <FormInput
              label={t("settings.password.confirm")}
              secureTextEntry
              textContentType="newPassword"
              autoComplete="password-new"
              autoCorrect={false}
              value={confirm}
              onChangeText={setConfirm}
              autoCapitalize="none"
            />
            <Button loading={loading} onPress={() => void onSubmit()}>
              {t("settings.password.update")}
            </Button>
          </>
        )}
      </KeyboardAwareScrollView>
    </>
  );
}
