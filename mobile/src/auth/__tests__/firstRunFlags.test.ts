const mockStore = new Map<string, string>();
let mockAccess: string | null = null;

jest.mock("@react-native-async-storage/async-storage", () => ({
  getItem: async (key: string) => mockStore.get(key) ?? null,
  setItem: async (key: string, value: string) => void mockStore.set(key, value),
  removeItem: async (key: string) => void mockStore.delete(key),
}));
jest.mock("../tokenStorage", () => ({
  tokenStorage: { getAccess: async () => mockAccess },
}));

/* eslint-disable import/first -- the mocks must run before the module under test */
import {
  clearLegacyPlanChosenCache,
  getPlanChosenCache,
  setPlanChosenCache,
} from "../firstRunFlags";

const LEGACY_KEY = "garzoni:plan_chosen_v1";
const tokenFor = (id: number) =>
  `h.${Buffer.from(JSON.stringify({ user_id: id })).toString("base64url")}.s`;

/** What sign-out does: the reset runs while the token is still stored. */
async function signOut() {
  await clearLegacyPlanChosenCache();
  mockAccess = null;
}

describe("plan page seen flag", () => {
  beforeEach(() => {
    mockStore.clear();
    mockAccess = tokenFor(1);
  });

  it("survives signing out and back in", async () => {
    expect(await getPlanChosenCache()).toBe(false);
    await setPlanChosenCache();
    await signOut();
    mockAccess = tokenFor(1);
    expect(await getPlanChosenCache()).toBe(true);
  });

  it("does not carry over to another account on the same phone", async () => {
    await setPlanChosenCache();
    await signOut();
    mockAccess = tokenFor(2);
    expect(await getPlanChosenCache()).toBe(false);
  });

  it("keeps the shared flag from older versions for its own account only", async () => {
    mockStore.set(LEGACY_KEY, "1");
    await signOut();
    expect(mockStore.has(LEGACY_KEY)).toBe(false);
    mockAccess = tokenFor(2);
    expect(await getPlanChosenCache()).toBe(false);
    mockAccess = tokenFor(1);
    expect(await getPlanChosenCache()).toBe(true);
  });

  it("reads as not seen, and stores nothing, when signed out", async () => {
    mockAccess = null;
    await setPlanChosenCache();
    expect(await getPlanChosenCache()).toBe(false);
    expect(mockStore.size).toBe(0);
  });
});
