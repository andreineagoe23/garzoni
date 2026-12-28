import AsyncStorage from "@react-native-async-storage/async-storage";
import { setPlanChosenCache } from "../auth/firstRunFlags";

/**
 * The plan page a new learner sees after their first lesson. Onboarding stows it,
 * the first lesson arms it, and the lesson screen shows it once. It is stored, not
 * held in state, because finishing a course swaps the lesson screen for the next one.
 */
const KEY = "garzoni:pending_post_lesson_paywall";

type Pending = { status: "waiting" | "due"; query: string };

async function read(): Promise<Pending | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    // Installs from before 1.2.5 stored a bare "1".
    if (raw === "1") return { status: "waiting", query: "" };
    return JSON.parse(raw) as Pending;
  } catch {
    return null;
  }
}

async function write(value: Pending): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

/** `query` carries the recommended plan and goal through to the plan page. */
export function stowPostLessonPaywall(query: string): Promise<void> {
  return write({ status: "waiting", query });
}

/** Called when the first lesson ever is finished. */
export async function armPostLessonPaywall(): Promise<void> {
  const pending = await read();
  if (pending) await write({ ...pending, status: "due" });
}

/** The plan page's address when it is due, once; otherwise null. */
export async function takeDuePostLessonPaywall(): Promise<string | null> {
  const pending = await read();
  if (pending?.status !== "due") return null;
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {
    return null;
  }
  // Counts as having seen the plans, so the next launch doesn't show them again.
  await setPlanChosenCache();
  return ["/subscriptions?mode=paywall&from=post_first_lesson", pending.query]
    .filter(Boolean)
    .join("&");
}
