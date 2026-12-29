import AsyncStorage from "@react-native-async-storage/async-storage";
import { userIdFromAccessToken } from "./jwtClaims";
import { tokenStorage } from "./tokenStorage";

const WELCOME_SEEN_KEY = "garzoni:welcome_seen_v1";
const PLAN_CHOSEN_KEY = "garzoni:plan_chosen_v1";
const WELCOME_HEADER_PENDING_KEY =
  "garzoni:dashboard_welcome_header_pending_v1";

export async function getWelcomeSeen(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(WELCOME_SEEN_KEY)) === "1";
  } catch {
    return false;
  }
}

export async function setWelcomeSeen(): Promise<void> {
  try {
    await AsyncStorage.setItem(WELCOME_SEEN_KEY, "1");
  } catch {
    /* ignore */
  }
}

async function planChosenKey(): Promise<string | null> {
  const userId = userIdFromAccessToken(await tokenStorage.getAccess());
  return userId ? `${PLAN_CHOSEN_KEY}:${userId}` : null;
}

/** Whether this account has already been shown the plans on this phone. */
export async function getPlanChosenCache(): Promise<boolean> {
  try {
    const key = await planChosenKey();
    if (!key) return false;
    // Before 1.2.5 the flag was shared, and sign-out wiped it: if it is still
    // there, it belongs to the account that is signed in now.
    if ((await AsyncStorage.getItem(PLAN_CHOSEN_KEY)) === "1") {
      await AsyncStorage.setItem(key, "1");
      await AsyncStorage.removeItem(PLAN_CHOSEN_KEY);
      return true;
    }
    return (await AsyncStorage.getItem(key)) === "1";
  } catch {
    return false;
  }
}

export async function setPlanChosenCache(): Promise<void> {
  try {
    const key = await planChosenKey();
    if (key) await AsyncStorage.setItem(key, "1");
  } catch {
    /* ignore */
  }
}

/** Drops the shared pre-1.2.5 flag, so it can't carry over to the next account. */
export async function clearLegacyPlanChosenCache(): Promise<void> {
  try {
    if ((await AsyncStorage.getItem(PLAN_CHOSEN_KEY)) === "1") {
      await getPlanChosenCache();
    }
    await AsyncStorage.removeItem(PLAN_CHOSEN_KEY);
  } catch {
    /* ignore */
  }
}

export async function clearWelcomeSeen(): Promise<void> {
  try {
    await AsyncStorage.removeItem(WELCOME_SEEN_KEY);
  } catch {
    /* ignore */
  }
}

export async function markWelcomeHeaderPending(): Promise<void> {
  try {
    await AsyncStorage.setItem(WELCOME_HEADER_PENDING_KEY, "1");
  } catch {
    /* ignore */
  }
}

export async function consumeWelcomeHeaderPending(): Promise<boolean> {
  try {
    const v = await AsyncStorage.getItem(WELCOME_HEADER_PENDING_KEY);
    if (v === "1") {
      await AsyncStorage.removeItem(WELCOME_HEADER_PENDING_KEY);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function clearWelcomeHeaderPending(): Promise<void> {
  try {
    await AsyncStorage.removeItem(WELCOME_HEADER_PENDING_KEY);
  } catch {
    /* ignore */
  }
}
