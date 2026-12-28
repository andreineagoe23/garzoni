import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { Linking, Platform } from "react-native";
import { router } from "expo-router";
import { i18n, submitExpoPushToken } from "@garzoni/core";
import { tokenStorage } from "../auth/tokenStorage";
import {
  identifyGarzoniUserFromAccessToken,
  registerPushTokenWithCustomerIo,
} from "./customerIoMobile";
import { isSafePushDeeplink } from "./safeDeeplink";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

let androidChannelsEnsured = false;

/**
 * Android 8+ files every notification into a channel, and the user mutes
 * *channels*, not apps. A single "default" channel means turning off marketing
 * also turns off streak reminders and billing alerts — so the categories are
 * split, and the backend picks the channel per push category
 * (notifications/policy.py::push_channel_for_category).
 *
 * `default` stays for anything unlabelled, including older server builds.
 */
const ANDROID_CHANNELS: {
  id: string;
  nameKey: string;
  descriptionKey: string;
  importance: number;
}[] = [
  {
    id: "streak",
    nameKey: "mobileUi.push.channels.streak.name",
    descriptionKey: "mobileUi.push.channels.streak.description",
    importance: Notifications.AndroidImportance.HIGH,
  },
  {
    id: "lessons",
    nameKey: "mobileUi.push.channels.lessons.name",
    descriptionKey: "mobileUi.push.channels.lessons.description",
    importance: Notifications.AndroidImportance.DEFAULT,
  },
  {
    id: "billing",
    nameKey: "mobileUi.push.channels.billing.name",
    descriptionKey: "mobileUi.push.channels.billing.description",
    importance: Notifications.AndroidImportance.HIGH,
  },
  {
    id: "marketing",
    nameKey: "mobileUi.push.channels.marketing.name",
    descriptionKey: "mobileUi.push.channels.marketing.description",
    importance: Notifications.AndroidImportance.LOW,
  },
  {
    id: "default",
    nameKey: "mobileUi.push.channels.default.name",
    descriptionKey: "mobileUi.push.channels.default.description",
    importance: Notifications.AndroidImportance.DEFAULT,
  },
];

export async function ensureAndroidNotificationChannels(): Promise<void> {
  if (Platform.OS !== "android" || androidChannelsEnsured) return;
  try {
    for (const channel of ANDROID_CHANNELS) {
      await Notifications.setNotificationChannelAsync(channel.id, {
        name: i18n.t(channel.nameKey),
        description: i18n.t(channel.descriptionKey),
        importance: channel.importance,
        sound: "default",
        vibrationPattern: [0, 250, 250, 250],
        lightColor: "#01696f",
      });
    }
    androidChannelsEnsured = true;
  } catch (e) {
    if (__DEV__) {
      console.warn("[push] setNotificationChannelAsync failed", e);
    }
  }
}

/**
 * Extract deeplink target from a notification payload. Convention:
 * - `data.deeplink`: a full URL (`garzoni://lesson/123`) or a path (`/lesson/123`).
 * - `data.route`: bare expo-router path (`/lesson/123`).
 */
function extractDeeplink(
  data: Record<string, unknown> | null | undefined,
): string | null {
  if (!data || typeof data !== "object") return null;
  const raw =
    (typeof data.deeplink === "string" && data.deeplink) ||
    (typeof data.route === "string" && data.route) ||
    null;
  if (!raw) return null;
  return raw;
}

async function navigateToDeeplink(target: string): Promise<void> {
  try {
    if (!isSafePushDeeplink(target)) {
      if (__DEV__) {
        console.warn("[push] blocked unsafe deeplink", target);
      }
      return;
    }
    if (target.startsWith("garzoni://") || target.includes("://")) {
      await Linking.openURL(target);
      return;
    }
    // Treat as in-app path
    router.push(target as never);
  } catch (e) {
    if (__DEV__) {
      console.warn("[push] navigate failed", target, e);
    }
  }
}

let responseSubscription: Notifications.Subscription | null = null;
let coldStartHandled = false;

/**
 * Wire notification tap → deep-link navigation. Idempotent; safe to call on
 * every app foreground via usePushNotifications.
 */
export function setupNotificationResponseHandlers(): void {
  if (Platform.OS === "web") return;
  if (!responseSubscription) {
    responseSubscription =
      Notifications.addNotificationResponseReceivedListener((response) => {
        const data = response.notification.request.content.data as
          Record<string, unknown> | undefined;
        const target = extractDeeplink(data ?? null);
        if (target) void navigateToDeeplink(target);
      });
  }
  if (!coldStartHandled) {
    coldStartHandled = true;
    void (async () => {
      try {
        const last = await Notifications.getLastNotificationResponseAsync();
        if (!last) return;
        const data = last.notification.request.content.data as
          Record<string, unknown> | undefined;
        const target = extractDeeplink(data ?? null);
        if (target) await navigateToDeeplink(target);
      } catch (e) {
        if (__DEV__) {
          console.warn("[push] cold-start handler failed", e);
        }
      }
    })();
  }
}

/** Device IANA timezone, e.g. "Europe/Bucharest". Empty when unavailable. */
function resolveDeviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

function resolveEasProjectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as
    { eas?: { projectId?: string } } | undefined;
  return extra?.eas?.projectId;
}

/**
 * Re-attach the push device to the current Customer.io profile *only if* push
 * permission was already granted. Never prompts — safe to call on every login.
 *
 * Why this exists: device-token registration is otherwise gated behind the 24h
 * `shouldReregister` flag in usePushNotifications, and the CIO device is cleared
 * on logout. After a re-login the profile could be identified with no device
 * attached ("No devices synced" in CIO even though the Expo token is stored as a
 * profile attribute). Running this right after identify guarantees the device
 * lands on the freshly-identified person.
 */
export async function reregisterPushIfPermitted(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== "granted") return; // never prompt during login
    await registerForPushAndSubmitToken();
  } catch (e) {
    if (__DEV__) {
      console.warn("[push] reregisterPushIfPermitted failed", e);
    }
  }
}

/**
 * Current OS-level permission status, without prompting. Callers use this to
 * tell "user has never been asked" apart from "user denied and the OS will
 * never show the dialog again" — the latter needs a trip to system settings.
 */
export async function getPushPermissionStatus(): Promise<
  "granted" | "denied" | "undetermined"
> {
  if (Platform.OS === "web") return "denied";
  try {
    const { status, canAskAgain } = await Notifications.getPermissionsAsync();
    if (status === "granted") return "granted";
    if (status === "undetermined" || canAskAgain) return "undetermined";
    return "denied";
  } catch {
    return "undetermined";
  }
}

export async function registerForPushAndSubmitToken(
  /**
   * Whether this call may raise the OS permission dialog. iOS grants exactly one
   * dialog per install, so it must be spent from a primed context — the
   * onboarding PushPromptScreen or the Settings toggle. Background callers
   * (the 24h re-registration in usePushNotifications) pass `false`: they should
   * refresh the token of an already-granted device, never ask cold.
   */
  { prompt = true }: { prompt?: boolean } = {},
): Promise<{
  ok: boolean;
  message: string;
}> {
  if (Platform.OS === "web") {
    return { ok: false, message: i18n.t("mobileUi.push.web") };
  }

  await ensureAndroidNotificationChannels();

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== "granted") {
    if (!prompt) {
      return { ok: false, message: i18n.t("mobileUi.push.notYet") };
    }
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== "granted") {
    return { ok: false, message: i18n.t("mobileUi.push.denied") };
  }

  try {
    const projectId = resolveEasProjectId();
    const tokenRes = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    const token = tokenRes.data;
    if (!token) {
      return { ok: false, message: i18n.t("mobileUi.push.noToken") };
    }
    // Device timezone travels with the token so the backend can nudge in the
    // user's evening instead of the server's (see UserProfile.timezone_name).
    await submitExpoPushToken(token, resolveDeviceTimeZone());

    const access = await tokenStorage.getAccess();
    if (access) {
      await identifyGarzoniUserFromAccessToken(access);
    }

    // Customer.io needs the *native* APNs (iOS) / FCM (Android) device token —
    // not the Expo push token. Expo's getDevicePushTokenAsync returns the raw token.
    // Retry once on failure: first call after permission grant can race the OS.
    let nativeToken = "";
    for (let attempt = 0; attempt < 2 && !nativeToken; attempt++) {
      try {
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, 750));
        }
        const native = await Notifications.getDevicePushTokenAsync();
        const raw = native?.data as unknown;
        nativeToken =
          typeof raw === "string"
            ? raw
            : raw != null && raw !== undefined
              ? String(raw)
              : "";
      } catch (e) {
        if (__DEV__) {
          console.warn(
            `[push] getDevicePushTokenAsync attempt ${attempt + 1} failed:`,
            e,
          );
        }
      }
    }
    if (nativeToken) {
      try {
        await registerPushTokenWithCustomerIo(nativeToken);
      } catch (e) {
        try {
          await registerPushTokenWithCustomerIo(nativeToken);
        } catch (e2) {
          if (__DEV__) {
            console.warn(
              "[push] registerPushTokenWithCustomerIo failed twice:",
              e2 ?? e,
            );
          }
        }
      }
    } else if (__DEV__) {
      console.warn("[push] no native device token after retry");
    }

    return { ok: true, message: i18n.t("mobileUi.push.enabled") };
  } catch (e) {
    const msg = e instanceof Error ? e.message : i18n.t("mobileUi.push.failed");
    return { ok: false, message: msg };
  }
}
