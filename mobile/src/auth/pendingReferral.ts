import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "garzoni:pending_referral_code";

function normalize(code: string | null | undefined): string {
  return (code ?? "").trim();
}

export async function savePendingReferralCode(
  code: string | null | undefined,
): Promise<void> {
  const normalized = normalize(code);
  if (!normalized) return;
  try {
    await AsyncStorage.setItem(KEY, normalized);
  } catch {
    // best-effort
  }
}

/** Read without clearing: a failed sign-up must be able to send it again. */
export async function getPendingReferralCode(): Promise<string> {
  try {
    return normalize(await AsyncStorage.getItem(KEY));
  } catch {
    return "";
  }
}

export async function clearPendingReferralCode(): Promise<void> {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {
    // best-effort
  }
}
