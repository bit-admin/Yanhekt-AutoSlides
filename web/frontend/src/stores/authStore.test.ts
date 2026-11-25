import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { valid: boolean; userData?: { badge: string; nickname: string }; networkError?: boolean };
const pending: Array<{ token: string; answer: (result: Result) => void }> = [];

vi.mock("../lib/api", () => ({
  verifyToken: (token: string) => new Promise<Result>((resolve) => pending.push({ token, answer: resolve })),
  revokeToken: async () => {},
  loginWithPassword: vi.fn(),
  submitSmsCode: vi.fn(),
}));
vi.mock("../lib/requestCache", () => ({ invalidateAll: () => {} }));

const user = (badge: string): Result => ({ valid: true, userData: { badge, nickname: badge } });
const TOKEN_A = "a".repeat(32);
const TOKEN_B = "b".repeat(32);

/** A fresh store per test: its state is module-level, and hydration runs once per load. */
async function freshStore(stored: string | null, session?: string) {
  vi.resetModules();
  pending.length = 0;
  localStorage.clear();
  if (stored) localStorage.setItem("autoslides.token", stored);
  if (session !== undefined) localStorage.setItem("autoslides.yanhektSession", session);
  const { authStore, onIdentityReady } = await import("./authStore");
  const ready: string[] = [];
  onIdentityReady(() => ready.push(authStore.userId.value));
  return { authStore, ready };
}

beforeEach(() => {
  pending.length = 0;
});

describe("Yanhekt session persistence", () => {
  const key = "autoslides.yanhektSession";
  const legacy = "autoslides.token";

  it("upgrades a bare token after verification without a new sign-in", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    expect(localStorage.getItem(key)).toBeNull();
    expect(pending[0].token).toBe(TOKEN_A);
    pending[0].answer(user("A"));
    await hydration;
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ account: "A", token: TOKEN_A });
    expect(localStorage.getItem(legacy)).toBeNull();
    authStore.signOut();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("verifies the new record ahead of any leftover raw token, never trusting the account hint", async () => {
    const { authStore } = await freshStore(TOKEN_B, JSON.stringify({ account: "B", token: TOKEN_A }));
    const hydration = authStore.ensureStoredSession();
    expect(authStore.userId.value).toBe("");
    expect(pending[0].token).toBe(TOKEN_A);
    pending[0].answer(user("A"));
    await hydration;
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ account: "A", token: TOKEN_A });
    expect(localStorage.getItem(legacy)).toBeNull();
  });

  it.each(["invalid JSON", JSON.stringify({ account: "A", token: "bad" })])("ignores a malformed record without resurrecting an old credential", async raw => {
    const { authStore } = await freshStore(TOKEN_B, raw);
    await authStore.ensureStoredSession();
    expect(pending).toHaveLength(0);
    expect(authStore.isLoggedIn.value).toBe(false);
    expect(localStorage.getItem(legacy)).toBeNull();
  });

  it("does not migrate over a different tab's sign-in while verification is pending", async () => {
    const { authStore, ready } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    const newer = JSON.stringify({ account: "B", token: TOKEN_B });
    localStorage.setItem(key, newer);
    localStorage.removeItem(legacy);
    pending[0].answer(user("A"));
    await hydration;
    expect(ready).toEqual([]);
    expect(localStorage.getItem(key)).toBe(newer);
  });
});

describe("Yanhe 2.0 session persistence", () => {
  const key = "autoslides.yanhe2Session";
  const ticket = () => ({ account: "A", expiresAt: Date.now() + 60_000, ticket: "yh2v1.fixture" });

  it.each(["password", "sms"])("saves the %s result only after primary identity verification", async mode => {
    const { authStore } = await freshStore(null);
    const api = await import("../lib/api");
    const session = ticket();
    const result = { success: true, token: TOKEN_A, yanhe2Session: session };
    if (mode === "sms") {
      vi.mocked(api.loginWithPassword).mockResolvedValueOnce({ success: false, smsRequired: {
        phoneHint: "", resumeToken: "fixture", resumeNonce: "fixture", expiresIn: 300,
      } });
      await authStore.loginWithPassword("A", "fixture");
      vi.mocked(api.submitSmsCode).mockResolvedValueOnce(result);
    } else vi.mocked(api.loginWithPassword).mockResolvedValueOnce(result);
    const signingIn = mode === "sms" ? authStore.submitSmsCode("123456") : authStore.loginWithPassword("A", "fixture");
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(localStorage.getItem(key)).toBeNull();
    pending[0].answer(user("A"));
    expect(await signingIn).toEqual({ success: true });
    expect(authStore.getYanhe2Session()).toEqual(session);
  });

  it("a password response arriving after sign-out cannot restore either session", async () => {
    const { authStore } = await freshStore(null);
    const api = await import("../lib/api");
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce({ success: true, token: TOKEN_A, yanhe2Session: ticket() });
    const result = authStore.loginWithPassword("A", "fixture");
    authStore.signOut();
    expect((await result).success).toBe(false);
    expect(pending).toHaveLength(0);
    expect(authStore.getYanhe2Session()).toBeNull();
  });

  it("restores only after the matching primary sign-in and forgets on account switch", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const session = ticket();
    localStorage.setItem(key, JSON.stringify(session));
    expect(authStore.getYanhe2Session()).toBeNull();
    const hydration = authStore.ensureStoredSession();
    pending[0].answer(user("A"));
    await hydration;
    expect(authStore.getYanhe2Session()).toEqual(session);
    const adopt = authStore.adoptToken(TOKEN_B);
    pending[1].answer(user("B"));
    await adopt;
    expect(authStore.saveYanhe2Session(session)).toBe(false);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("stores only the ticket and its hints; refuses raw JWTs and clears on sign-out", async () => {
    const { authStore } = await freshStore(null);
    const adopt = authStore.adoptToken(TOKEN_A);
    pending[0].answer(user("A"));
    await adopt;
    const session = ticket();
    const response = { ...session, resumeToken: "never-store" };
    expect(authStore.saveYanhe2Session(response)).toBe(true);
    expect(authStore.saveYanhe2Session({ ...session, ticket: "header.payload.signature" })).toBe(false);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(session);
    authStore.signOut();
    expect(localStorage.getItem(key)).toBeNull();
    expect(authStore.saveYanhe2Session(session)).toBe(false);
  });

  it("a superseded tab cannot read, replace or clear the new account's ticket", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    pending[0].answer(user("A"));
    await hydration;
    const newer = { ...ticket(), account: "B" };
    localStorage.setItem("autoslides.yanhektSession", JSON.stringify({ account: "B", token: TOKEN_B }));
    localStorage.setItem(key, JSON.stringify(newer));
    expect(authStore.getYanhe2Session()).toBeNull();
    expect(authStore.saveYanhe2Session(ticket())).toBe(false);
    authStore.signOut();
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(newer);
    expect(JSON.parse(localStorage.getItem("autoslides.yanhektSession")!)).toEqual({ account: "B", token: TOKEN_B });
    expect(localStorage.getItem("autoslides.token")).toBeNull();
  });

  it.each(["not JSON", JSON.stringify({ ...ticket(), expiresAt: 1 })])("discards an unreadable or expired record", async raw => {
    const { authStore } = await freshStore(TOKEN_A);
    localStorage.setItem(key, raw);
    const hydration = authStore.ensureStoredSession();
    pending[0].answer(user("A"));
    await hydration;
    expect(authStore.getYanhe2Session()).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
    expect(authStore.isLoggedIn.value).toBe(true);
  });
});

describe("identity across overlapping verifications", () => {
  it("an old token's answer after signing out does not sign the user back in", async () => {
    const { authStore, ready } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    authStore.signOut();
    pending[0].answer(user("A"));
    await hydration;
    expect(authStore.isLoggedIn.value).toBe(false);
    expect(authStore.userData.value).toBeNull();
    expect(authStore.token.value).toBeNull();
    expect(ready).toEqual([]);
  });

  it("an old token found invalid does not clear the account signed in since", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    const adopt = authStore.adoptToken(TOKEN_B);
    pending[1].answer(user("B"));
    expect(await adopt).toEqual({ success: true });

    pending[0].answer({ valid: false });
    await hydration;
    expect(authStore.token.value).toBe(TOKEN_B);
    expect(authStore.userId.value).toBe("B");
    expect(JSON.parse(localStorage.getItem("autoslides.yanhektSession")!)).toEqual({ account: "B", token: TOKEN_B });
    expect(localStorage.getItem("autoslides.token")).toBeNull();
  });

  it("an old token's user data does not replace the account signed in since", async () => {
    const { authStore, ready } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    const adopt = authStore.adoptToken(TOKEN_B);
    pending[1].answer(user("B"));
    await adopt;
    pending[0].answer(user("A"));
    await hydration;
    expect(authStore.userId.value).toBe("B");
    expect(ready).toEqual(["B"]);
  });

  it("of two sign-ins answered out of order, the later one wins", async () => {
    const { authStore, ready } = await freshStore(null);
    const first = authStore.adoptToken(TOKEN_A);
    const second = authStore.adoptToken(TOKEN_B);
    pending[1].answer(user("B"));
    expect(await second).toEqual({ success: true });
    pending[0].answer(user("A"));
    expect((await first).success).toBe(false);
    expect(authStore.token.value).toBe(TOKEN_B);
    expect(authStore.userId.value).toBe("B");
    expect(ready).toEqual(["B"]);
  });

  it("a sign-out while a sign-in is being verified cancels it", async () => {
    const { authStore } = await freshStore(null);
    const adopt = authStore.adoptToken(TOKEN_A);
    authStore.signOut();
    pending[0].answer(user("A"));
    expect((await adopt).success).toBe(false);
    expect(authStore.isLoggedIn.value).toBe(false);
    expect(localStorage.getItem("autoslides.token")).toBeNull();
  });

  it("a dead stored token being dropped does not cancel a sign-in in progress", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    const adopt = authStore.adoptToken(TOKEN_B);
    pending[0].answer({ valid: false });
    await hydration;
    pending[1].answer(user("B"));
    expect(await adopt).toEqual({ success: true });
    expect(authStore.userId.value).toBe("B");
  });

  it("a network failure keeps the stored session", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    pending[0].answer({ valid: false, networkError: true });
    await hydration;
    expect(authStore.token.value).toBe(TOKEN_A);
  });

  it("stays in the verifying state until every verification has ended", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    const adopt = authStore.adoptToken(TOKEN_B);
    pending[0].answer(user("A"));
    await hydration;
    expect(authStore.isVerifyingToken.value).toBe(true);
    pending[1].answer(user("B"));
    await adopt;
    expect(authStore.isVerifyingToken.value).toBe(false);
  });
});
