import { beforeEach, describe, expect, it, vi } from "vitest";

type Result = { valid: boolean; userData?: { badge: string; nickname: string }; networkError?: boolean };
const pending: Array<{ token: string; answer: (result: Result) => void }> = [];
const revoked: string[] = [];

vi.mock("../lib/api", () => ({
  verifyToken: (token: string) => new Promise<Result>((resolve) => pending.push({ token, answer: resolve })),
  revokeToken: async (token: string) => {
    revoked.push(token);
  },
  loginWithPassword: vi.fn(),
  loginWithRememberedSignIn: vi.fn(),
  submitSmsCode: vi.fn(),
  sendSmsCode: vi.fn(),
}));
vi.mock("../lib/requestCache", () => ({ invalidateAll: () => {} }));
vi.mock("../lib/yanhe2Api", () => ({
  verifyYanhe2: vi.fn(),
  getYanhe2Profile: vi.fn(async () => ({ kind: "network" })),
}));

const user = (badge: string): Result => ({ valid: true, userData: { badge, nickname: badge } });
const TOKEN_A = "a".repeat(32);
const TOKEN_B = "b".repeat(32);

/** A fresh store per test: its state is module-level, and hydration runs once per load. */
async function freshStore(storedToken: string | null, record?: string) {
  vi.resetModules();
  pending.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  const session = record ?? (storedToken && JSON.stringify({ v: 1, account: "", token: storedToken }));
  if (session !== null) localStorage.setItem("autoslides.yanhektSession", session);
  const { authStore, onIdentityReady } = await import("./authStore");
  const ready: string[] = [];
  onIdentityReady(() => ready.push(authStore.userId.value));
  return { authStore, ready };
}

beforeEach(() => {
  pending.length = 0;
  revoked.length = 0;
});

describe("Yanhekt session persistence", () => {
  const key = "autoslides.yanhektSession";

  it("deletes the retired remembered-device copy at load", async () => {
    await freshStore(null);
    localStorage.setItem("autoslides.ssoDevice", "sealed-old");
    vi.resetModules();
    await import("./authStore");
    expect(localStorage.getItem("autoslides.ssoDevice")).toBeNull();
  });

  it("deletes the retired bare token unread, signing that browser out", async () => {
    await freshStore(null);
    localStorage.setItem("autoslides.token", TOKEN_A);
    vi.resetModules();
    const { authStore } = await import("./authStore");
    await authStore.ensureStoredSession();
    expect(pending).toHaveLength(0);
    expect(authStore.isLoggedIn.value).toBe(false);
    expect(localStorage.getItem("autoslides.token")).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("verifies the stored token, never trusting the account hint", async () => {
    const { authStore } = await freshStore(null, JSON.stringify({ account: "B", token: TOKEN_A }));
    const hydration = authStore.ensureStoredSession();
    expect(authStore.userId.value).toBe("");
    expect(pending[0].token).toBe(TOKEN_A);
    pending[0].answer(user("A"));
    await hydration;
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ v: 1, account: "A", token: TOKEN_A, name: "A" });
    authStore.signOut();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("keeps the sign-in time across reloads and leaves a newer build's record alone", async () => {
    const stored = JSON.stringify({ v: 1, account: "A", token: TOKEN_A, signedInAt: 123 });
    const { authStore } = await freshStore(null, stored);
    const hydration = authStore.ensureStoredSession();
    pending[0].answer(user("A"));
    await hydration;
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ v: 1, account: "A", token: TOKEN_A, name: "A", signedInAt: 123 });

    const future = JSON.stringify({ v: 2, account: "A", token: TOKEN_A });
    const next = await freshStore(null, future);
    await next.authStore.ensureStoredSession();
    expect(pending).toHaveLength(0);
    expect(localStorage.getItem(key)).toBe(future);
  });

  it.each(["invalid JSON", JSON.stringify({ account: "A", token: "bad" })])("drops a malformed record", async raw => {
    const { authStore } = await freshStore(null, raw);
    await authStore.ensureStoredSession();
    expect(pending).toHaveLength(0);
    expect(authStore.isLoggedIn.value).toBe(false);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("does not save over a different tab's sign-in while verification is pending", async () => {
    const { authStore, ready } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    const newer = JSON.stringify({ account: "B", token: TOKEN_B });
    localStorage.setItem(key, newer);
    pending[0].answer(user("A"));
    await hydration;
    expect(ready).toEqual([]);
    expect(localStorage.getItem(key)).toBe(newer);
  });
});

describe("Yanhe 2.0 session persistence", () => {
  const key = "autoslides.yanhe2Session";
  const yanhe2Fixture = () => ({
    account: "A", name: "Name A", expiresAt: Date.now() + 60_000,
    jwt: "header.payload.signature", userId: 1, tenantId: 21, playSigningPhone: "fixture-phone",
  });
  const stored = (session: object) => JSON.stringify({ v: 1, signedInAt: 1, ...session });
  const signedIn = (session: object, profile?: object) => ({
    status: "signed_in" as const,
    yanhekt: { token: TOKEN_A, ...(profile && { user: profile as { badge: string; nickname: string } }) },
    yanhe2: { status: "signed_in" as const, session: session as ReturnType<typeof yanhe2Fixture> },
  });

  it.each(["password", "sms"])("a %s result with the Worker's profile signs in without another /v1/user", async mode => {
    const { authStore, ready } = await freshStore(null);
    const api = await import("../lib/api");
    const session = yanhe2Fixture();
    const result = signedIn(session, { badge: "A", nickname: "A" });
    if (mode === "sms") {
      vi.mocked(api.loginWithPassword).mockResolvedValueOnce({ status: "sms_required", sms: {
        phoneHint: "", resumeToken: "fixture", resumeNonce: "fixture", expiresIn: 300,
      } });
      await authStore.loginWithPassword("A", "fixture");
      vi.mocked(api.submitSmsCode).mockResolvedValueOnce(result);
    } else vi.mocked(api.loginWithPassword).mockResolvedValueOnce(result);
    const outcome = mode === "sms" ? await authStore.submitSmsCode("123456") : await authStore.loginWithPassword("A", "fixture");
    expect(outcome).toEqual({ success: true });
    expect(pending).toHaveLength(0);
    expect(ready).toEqual(["A"]);
    expect(authStore.getYanhe2Session()).toEqual(session);
    expect(JSON.parse(localStorage.getItem("autoslides.yanhektSession")!)).toEqual({
      v: 1, account: "A", token: TOKEN_A, name: "A", signedInAt: expect.any(Number),
    });
  });

  it.each([
    ["no_session", "unavailable"],
    ["rejected", "unavailable"],
    ["unavailable", "unavailable"],
    ["account_mismatch", "account_mismatch"],
  ] as const)("a sign-in whose Yanhe 2.0 half came back %s still signs in, and says so", async (status, missed) => {
    const { authStore } = await freshStore(null);
    const api = await import("../lib/api");
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce({
      ...signedIn(yanhe2Fixture(), { badge: "A", nickname: "A" }),
      yanhe2: { status },
    });
    expect(await authStore.loginWithPassword("A", "fixture")).toEqual({ success: true, yanhe2Missed: missed });
    expect(authStore.userId.value).toBe("A");
    expect(authStore.getYanhe2Session()).toBeNull();
  });

  it("a Worker that did not try Yanhe 2.0 reports nothing missed", async () => {
    const { authStore } = await freshStore(null);
    const api = await import("../lib/api");
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce({
      ...signedIn(yanhe2Fixture(), { badge: "A", nickname: "A" }),
      yanhe2: { status: "skipped" },
    });
    expect(await authStore.loginWithPassword("A", "fixture")).toEqual({ success: true });
  });

  it("without the Worker's profile, saves the Yanhe 2.0 session only after verifying the token", async () => {
    const { authStore } = await freshStore(null);
    const api = await import("../lib/api");
    const session = yanhe2Fixture();
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce(signedIn(session));
    const signingIn = authStore.loginWithPassword("A", "fixture");
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(localStorage.getItem(key)).toBeNull();
    pending[0].answer(user("A"));
    expect(await signingIn).toEqual({ success: true });
    expect(authStore.getYanhe2Session()).toEqual(session);
  });

  it("a password response arriving after sign-out cannot restore either session", async () => {
    const { authStore } = await freshStore(null);
    const api = await import("../lib/api");
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce(signedIn(yanhe2Fixture(), { badge: "A", nickname: "A" }));
    const result = authStore.loginWithPassword("A", "fixture");
    authStore.signOut();
    expect((await result).success).toBe(false);
    expect(pending).toHaveLength(0);
    expect(authStore.getYanhe2Session()).toBeNull();
  });

  it("restores only after the matching primary sign-in and forgets on account switch", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const session = yanhe2Fixture();
    localStorage.setItem(key, stored(session));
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

  it("stores only the session fields; refuses a malformed JWT and clears on sign-out", async () => {
    const { authStore } = await freshStore(null);
    const adopt = authStore.adoptToken(TOKEN_A);
    pending[0].answer(user("A"));
    await adopt;
    const session = yanhe2Fixture();
    const response = { ...session, resumeToken: "never-store" };
    expect(authStore.saveYanhe2Session(response)).toBe(true);
    expect(authStore.saveYanhe2Session({ ...session, jwt: "not a jwt" })).toBe(false);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ v: 1, ...session, signedInAt: expect.any(Number) });
    authStore.signOut();
    expect(localStorage.getItem(key)).toBeNull();
    expect(authStore.saveYanhe2Session(session)).toBe(false);
  });

  it("a superseded tab cannot read, replace or clear the new account's Yanhe 2.0 session", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    pending[0].answer(user("A"));
    await hydration;
    const newer = { v: 1, ...yanhe2Fixture(), account: "B", signedInAt: 1 };
    localStorage.setItem("autoslides.yanhektSession", JSON.stringify({ v: 1, account: "B", token: TOKEN_B }));
    localStorage.setItem(key, JSON.stringify(newer));
    expect(authStore.getYanhe2Session()).toBeNull();
    expect(authStore.saveYanhe2Session(yanhe2Fixture())).toBe(false);
    authStore.signOut();
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual(newer);
    expect(JSON.parse(localStorage.getItem("autoslides.yanhektSession")!)).toEqual({ v: 1, account: "B", token: TOKEN_B });
  });

  it.each([
    "not JSON",
    stored({ ...yanhe2Fixture(), expiresAt: 1 }),
    JSON.stringify(yanhe2Fixture()),
  ])("discards an unreadable, expired or unversioned record", async raw => {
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

describe("Yanhe 2.0 pasted on the token step", () => {
  const key = "autoslides.yanhe2Session";
  const session = () => ({
    account: "A", name: "Name A", expiresAt: Date.now() + 60_000,
    jwt: "header.payload.signature", userId: 1, tenantId: 21, playSigningPhone: "fixture-phone",
  });

  it("checks it with the Yanhekt badge and signs in with both", async () => {
    const { authStore } = await freshStore(null);
    const yanhe2Api = await import("../lib/yanhe2Api");
    const verified = session();
    let badge: Promise<string> | undefined;
    vi.mocked(yanhe2Api.verifyYanhe2).mockImplementationOnce(async (_jwt, account) => {
      badge = account;
      return { status: "verified", session: verified };
    });
    const adopt = authStore.adoptToken(TOKEN_A, { jwt: verified.jwt });
    expect(vi.mocked(yanhe2Api.verifyYanhe2).mock.lastCall?.[0]).toBe(verified.jwt);
    pending[0].answer(user("A"));
    expect(await adopt).toEqual({ success: true });
    expect(await badge).toBe("A");
    expect(authStore.yanhe2Session.value).toEqual(verified);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ v: 1, ...verified, signedInAt: expect.any(Number) });
    authStore.signOut();
    expect(authStore.yanhe2Session.value).toBeNull();
  });

  it.each(["rejected", "account_mismatch", "unavailable"] as const)("a %s session blocks the whole sign-in", async status => {
    const { authStore } = await freshStore(null);
    const yanhe2Api = await import("../lib/yanhe2Api");
    vi.mocked(yanhe2Api.verifyYanhe2).mockResolvedValueOnce({ status });
    const adopt = authStore.adoptToken(TOKEN_A, { jwt: "header.payload.signature" });
    pending[0].answer(user("A"));
    expect(await adopt).toEqual({ success: false, yanhe2Error: status });
    expect(authStore.isLoggedIn.value).toBe(false);
    expect(localStorage.getItem("autoslides.yanhektSession")).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("forgets a stored session aita refuses on reload, and keeps it when aita is unreachable", async () => {
    for (const [kind, kept] of [["rejected", false], ["network", true]] as const) {
      const { authStore } = await freshStore(TOKEN_A);
      const yanhe2Api = await import("../lib/yanhe2Api");
      localStorage.setItem(key, JSON.stringify({ v: 1, signedInAt: 1, ...session() }));
      vi.mocked(yanhe2Api.getYanhe2Profile).mockResolvedValueOnce({ kind });
      const hydration = authStore.ensureStoredSession();
      pending[0].answer(user("A"));
      await hydration;
      await vi.waitFor(() => expect(vi.mocked(yanhe2Api.getYanhe2Profile)).toHaveBeenCalled());
      await vi.waitFor(() => expect(authStore.yanhe2Session.value !== null, kind).toBe(kept));
      expect(localStorage.getItem(key) !== null).toBe(kept);
    }
  });
});

describe("Sign In to Yanhe 2.0 for the account signed in", () => {
  const key = "autoslides.yanhe2Session";
  const expiresAt = Date.now() + 3_600_000;
  const session = (account = "A") => ({
    account, name: "Name", expiresAt,
    jwt: "header.payload.signature", userId: 1, tenantId: 21, playSigningPhone: "fixture-phone",
  });
  const campus = (badge: string, yanhe2: object) => ({
    status: "signed_in" as const,
    yanhekt: { token: TOKEN_B, user: { badge, nickname: badge } },
    yanhe2: yanhe2 as { status: "skipped" },
    rememberedSignIn: "rs1.fixture",
  });

  async function signedInAsA() {
    const store = await freshStore(TOKEN_A);
    const hydration = store.authStore.ensureStoredSession();
    pending[0].answer(user("A"));
    await hydration;
    return store;
  }

  it("checks a JWT against the account signed in and keeps the Yanhekt sign-in as it is", async () => {
    const { authStore, ready } = await signedInAsA();
    const yanhe2Api = await import("../lib/yanhe2Api");
    let badge: Promise<string> | undefined;
    vi.mocked(yanhe2Api.verifyYanhe2).mockImplementationOnce(async (_jwt, account) => {
      badge = account;
      return { status: "verified", session: session() };
    });
    expect(await authStore.signInYanhe2WithJwt("header.payload.signature")).toEqual({ success: true });
    expect(await badge).toBe("A");
    expect(authStore.yanhe2Session.value).toEqual(session());
    expect(authStore.token.value).toBe(TOKEN_A);
    expect(ready).toEqual(["A"]);
  });

  it.each(["rejected", "account_mismatch", "unavailable", "expired"] as const)("a %s JWT keeps nothing", async status => {
    const { authStore } = await signedInAsA();
    const yanhe2Api = await import("../lib/yanhe2Api");
    vi.mocked(yanhe2Api.verifyYanhe2).mockResolvedValueOnce({ status });
    expect(await authStore.signInYanhe2WithJwt("header.payload.signature")).toEqual({ success: false, yanhe2Error: status });
    expect(localStorage.getItem(key)).toBeNull();
    expect(authStore.isLoggedIn.value).toBe(true);
  });

  it.each(["password", "sms"])("a %s sign-in keeps Yanhe 2.0, the fresh Yanhekt token and Keep Me Signed In", async mode => {
    const { authStore, ready } = await signedInAsA();
    const api = await import("../lib/api");
    const result = campus("A", { status: "signed_in", session: session() });
    if (mode === "sms") {
      vi.mocked(api.loginWithPassword).mockResolvedValueOnce({ status: "sms_required", sms: {
        phoneHint: "", resumeToken: "fixture", resumeNonce: "fixture", expiresIn: 300,
      } });
      await authStore.loginWithPassword("A", "fixture", true, "yanhe2");
      vi.mocked(api.submitSmsCode).mockResolvedValueOnce(result);
    } else vi.mocked(api.loginWithPassword).mockResolvedValueOnce(result);
    const outcome = mode === "sms"
      ? await authStore.submitSmsCode("123456")
      : await authStore.loginWithPassword("A", "fixture", true, "yanhe2");
    expect(outcome).toEqual({ success: true });
    expect(vi.mocked(api.loginWithPassword).mock.lastCall?.[2]).toBe(true);
    expect(authStore.yanhe2Session.value).toEqual(session());
    expect(authStore.token.value).toBe(TOKEN_B);
    expect(JSON.parse(localStorage.getItem("autoslides.rememberedSignIn")!)).toMatchObject({ account: "A", sealed: "rs1.fixture" });
    expect(ready).toEqual(["A", "A"]);
  });

  it("refuses a campus sign-in as another account outright", async () => {
    const { authStore } = await signedInAsA();
    const api = await import("../lib/api");
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce(campus("B", { status: "signed_in", session: session("B") }));
    expect(await authStore.loginWithPassword("A", "fixture", false, "yanhe2")).toEqual({ success: false, yanhe2Error: "account_mismatch" });
    expect(localStorage.getItem(key)).toBeNull();
    expect(authStore.userId.value).toBe("A");
    expect(authStore.token.value).toBe(TOKEN_A);
  });

  it("without Yanhe 2.0, still keeps the fresh Yanhekt token and says Yanhe 2.0 failed", async () => {
    const { authStore } = await signedInAsA();
    const api = await import("../lib/api");
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce(campus("A", { status: "no_session" }));
    expect(await authStore.loginWithPassword("A", "fixture", false, "yanhe2")).toEqual({ success: false, yanhe2Error: "unavailable" });
    expect(localStorage.getItem(key)).toBeNull();
    expect(authStore.userId.value).toBe("A");
    expect(authStore.token.value).toBe(TOKEN_B);
  });

  it("hydrates the stored session even while a sign-in link waits, so the page knows who is signed in", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    authStore.pendingSignIn.value = { token: TOKEN_B, yanhe2: "", yanhe2State: null, legacy: false };
    const hydration = authStore.ensureStoredSession();
    expect(pending[0].token).toBe(TOKEN_A);
    pending[0].answer(user("A"));
    await hydration;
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

  it("signs out again once a check sent before the sign-out is answered", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    pending[0].answer(user("A"));
    await hydration;
    revoked.length = 0;

    authStore.signOut();
    expect(revoked).toEqual([TOKEN_A]); // not held back

    // No check in flight: one sign-out only.
    await new Promise((r) => setTimeout(r, 0));
    expect(revoked).toEqual([TOKEN_A]);
  });

  it("repeats the sign-out after a late check, but not once the user has signed in again", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const hydration = authStore.ensureStoredSession();
    pending[0].answer(user("A"));
    await hydration;

    // A re-check is in flight when the user signs out.
    const { recheckSignIn } = await import("../lib/workerFetch");
    void recheckSignIn();
    expect(pending).toHaveLength(2);
    revoked.length = 0;
    authStore.signOut();
    expect(revoked).toEqual([TOKEN_A]);
    pending[1].answer(user("A"));
    await new Promise((r) => setTimeout(r, 0));
    expect(revoked).toEqual([TOKEN_A, TOKEN_A]);

    // Same again, but a new sign-in starts before the late answer: no repeat.
    const second = await freshStore(TOKEN_A);
    const again = second.authStore.ensureStoredSession();
    pending[0].answer(user("A"));
    await again;
    void (await import("../lib/workerFetch")).recheckSignIn();
    revoked.length = 0;
    second.authStore.signOut();
    void second.authStore.adoptToken(TOKEN_B);
    pending[1].answer(user("A"));
    await new Promise((r) => setTimeout(r, 0));
    expect(revoked).toEqual([TOKEN_A]);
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
    expect(JSON.parse(localStorage.getItem("autoslides.yanhektSession")!)).toEqual({ v: 1, account: "B", token: TOKEN_B, name: "B", signedInAt: expect.any(Number) });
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

describe("Keep me signed in", () => {
  const key = "autoslides.rememberedSignIn";
  const signedIn = (rememberedSignIn?: string) => ({
    status: "signed_in" as const,
    yanhekt: { token: TOKEN_A, user: { badge: "A", nickname: "A" } },
    yanhe2: { status: "skipped" as const },
    ...(rememberedSignIn && { rememberedSignIn }),
  });

  it("asks the Worker only when ticked, keeps the sealed sign-in for the account, and drops it on sign-out", async () => {
    const { authStore } = await freshStore(null);
    const api = await import("../lib/api");
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce(signedIn("rs1.fixture"));
    expect(await authStore.loginWithPassword("A", "fixture", true)).toEqual({ success: true });
    expect(vi.mocked(api.loginWithPassword).mock.lastCall?.[2]).toBe(true);
    expect(JSON.parse(localStorage.getItem(key)!)).toEqual({ v: 1, account: "A", sealed: "rs1.fixture", savedAt: expect.any(Number) });
    authStore.signOut();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("a sign-in without it forgets an earlier one", async () => {
    const { authStore } = await freshStore(null);
    const api = await import("../lib/api");
    localStorage.setItem(key, JSON.stringify({ v: 1, account: "A", sealed: "rs1.old", savedAt: 1 }));
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce(signedIn());
    expect(await authStore.loginWithPassword("A", "fixture")).toEqual({ success: true });
    expect(vi.mocked(api.loginWithPassword).mock.lastCall?.[2]).toBe(false);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("switching to another account drops the first account's sign-in", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    localStorage.setItem(key, JSON.stringify({ v: 1, account: "A", sealed: "rs1.old", savedAt: 1 }));
    const hydration = authStore.ensureStoredSession();
    pending[0].answer(user("A"));
    await hydration;
    expect(localStorage.getItem(key)).not.toBeNull();
    const adopt = authStore.adoptToken(TOKEN_B);
    pending[1].answer(user("B"));
    await adopt;
    expect(localStorage.getItem(key)).toBeNull();
  });
});

describe("Signing in again from Keep me signed in", () => {
  const key = "autoslides.rememberedSignIn";
  const yanhe2Key = "autoslides.yanhe2Session";
  const expiresAt = Date.now() + 3_600_000;
  const session = (account = "A", expires = expiresAt) => ({
    account, name: "Name", expiresAt: expires,
    jwt: "header.payload.signature", userId: 1, tenantId: 21, playSigningPhone: "fixture-phone",
  });
  const campus = (badge: string, yanhe2: object = { status: "skipped" }) => ({
    status: "signed_in" as const,
    yanhekt: { token: TOKEN_B, user: { badge, nickname: badge } },
    yanhe2: yanhe2 as { status: "skipped" },
    rememberedSignIn: "rs1.fresh",
  });
  const sms = { status: "sms_required" as const, sms: {
    phoneHint: "", resumeToken: "fixture", resumeNonce: "fixture", expiresIn: 300,
  } };
  const deferred = { status: "failed" as const, reason: "sms_deferred" as const, error: "code needed" };
  /** Whether the last remembered sign-in let the Worker text a code. */
  const textedAllowed = (api: { loginWithRememberedSignIn: unknown }) =>
    vi.mocked(api.loginWithRememberedSignIn as (...args: unknown[]) => unknown).mock.lastCall?.[1];

  /** A stored sign-in of A with its Keep Me Signed In copy, checked once with `answer`. */
  async function load(answer: Result, extra: { yanhe2?: object; copy?: boolean } = {}) {
    const store = await freshStore(null, JSON.stringify({ v: 1, account: "A", token: TOKEN_A }));
    if (extra.copy !== false) localStorage.setItem(key, JSON.stringify({ v: 1, account: "A", sealed: "rs1.old", savedAt: 1 }));
    if (extra.yanhe2) localStorage.setItem(yanhe2Key, JSON.stringify({ v: 1, signedInAt: 1, ...extra.yanhe2 }));
    const api = await import("../lib/api");
    const yanhe2Api = await import("../lib/yanhe2Api");
    vi.mocked(api.loginWithRememberedSignIn).mockReset();
    const hydrate = async () => {
      const hydration = store.authStore.ensureStoredSession();
      pending[0].answer(answer);
      await hydration;
    };
    return { ...store, api, yanhe2Api, hydrate };
  }

  describe("when the Yanhekt token is refused", () => {
    const refused: Result = { valid: false };

    it("signs the same account in again before the page goes on", async () => {
      const { authStore, api, ready, hydrate } = await load(refused);
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(campus("A", { status: "signed_in", session: session() }));
      await hydrate();
      expect(vi.mocked(api.loginWithRememberedSignIn).mock.lastCall?.[0]).toBe("rs1.old");
      expect(authStore.isLoggedIn.value).toBe(true);
      expect(authStore.token.value).toBe(TOKEN_B);
      expect(authStore.yanhe2Session.value).toEqual(session());
      expect(ready).toEqual(["A"]);
      expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({ account: "A", sealed: "rs1.fresh" });
    });

    it("refuses a different account and signs out", async () => {
      const { authStore, api, hydrate } = await load(refused);
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(campus("B"));
      await hydrate();
      expect(authStore.token.value).toBeNull();
      expect(authStore.isLoggedIn.value).toBe(false);
      expect(localStorage.getItem("autoslides.yanhektSession")).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
    });

    it("forgets a copy the Worker cannot open and signs out", async () => {
      const { authStore, api, hydrate } = await load(refused);
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce({
        status: "failed", reason: "remembered_sign_in_expired", error: "expired",
      });
      await hydrate();
      expect(authStore.token.value).toBeNull();
      expect(localStorage.getItem(key)).toBeNull();
    });

    it("signs out as before without a copy", async () => {
      const { authStore, api, hydrate } = await load(refused, { copy: false });
      await hydrate();
      expect(api.loginWithRememberedSignIn).not.toHaveBeenCalled();
      expect(authStore.token.value).toBeNull();
    });

    it("texts no code by itself, and holds the renewal for the login page to finish when asked", async () => {
      const { authStore, api, hydrate } = await load(refused);
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(deferred);
      await hydrate();
      expect(textedAllowed(api)).toBe(false);
      expect(authStore.token.value).toBeNull();
      expect(authStore.smsChallenge.value).toBeNull();
      expect(localStorage.getItem(key)).toBeNull(); // only held in memory
      expect(authStore.savedSignInAccount()).toBe("A");
      expect(authStore.renewalNeedsCode.value).toEqual({ account: "A" });
      expect(authStore.takeRenewalNeedsCode()).toBe(true);
      expect(authStore.takeRenewalNeedsCode()).toBe(false);

      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(sms);
      expect(await authStore.continueSavedSignIn()).toEqual({ success: false, smsRequired: true });
      expect(vi.mocked(api.loginWithRememberedSignIn).mock.lastCall?.slice(0, 1)).toEqual(["rs1.old"]);
      expect(textedAllowed(api)).toBe(true);
      expect(authStore.smsChallenge.value).toMatchObject({ purpose: { kind: "renew", account: "A" }, account: "A" });
      vi.mocked(api.submitSmsCode).mockResolvedValueOnce(campus("A"));
      expect(await authStore.submitSmsCode("123456")).toEqual({ success: true });
      expect(authStore.token.value).toBe(TOKEN_B);
      expect(authStore.savedSignInAccount()).toBe("A"); // now the fresh stored copy
      expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({ account: "A", sealed: "rs1.fresh" });
    });

    it("texts the code in the stopped flow on Continue, and keeps it across a reload", async () => {
      const { api, hydrate } = await load(refused);
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce({
        status: "sms_deferred", deferred: { resumeToken: "flow", resumeNonce: "flow-nonce", expiresIn: 300 },
      });
      await hydrate();
      expect(JSON.parse(sessionStorage.getItem("autoslides.deferredFlow")!))
        .toMatchObject({ v: 1, account: "A", kind: "renew", resumeToken: "flow", resumeNonce: "flow-nonce" });

      vi.resetModules();
      const reloaded = (await import("./authStore")).authStore;
      const reloadedApi = await import("../lib/api");
      vi.mocked(reloadedApi.loginWithRememberedSignIn).mockReset();
      vi.mocked(reloadedApi.sendSmsCode).mockResolvedValueOnce(sms);
      expect(await reloaded.continueSavedSignIn()).toEqual({ success: false, smsRequired: true });
      expect(vi.mocked(reloadedApi.sendSmsCode).mock.lastCall).toEqual(["flow", "flow-nonce"]);
      expect(reloadedApi.loginWithRememberedSignIn).not.toHaveBeenCalled();
      expect(reloaded.smsChallenge.value).toMatchObject({ purpose: { kind: "renew", account: "A" }, account: "A" });
      expect(sessionStorage.getItem("autoslides.deferredFlow")).toBeNull(); // spent
    });

    it("signs in from the start when the school has closed the stopped flow", async () => {
      const { authStore, api, hydrate } = await load(refused);
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce({
        status: "sms_deferred", deferred: { resumeToken: "flow", resumeNonce: "flow-nonce", expiresIn: 300 },
      });
      await hydrate();
      vi.mocked(api.sendSmsCode).mockResolvedValueOnce({ status: "failed", reason: "challenge_expired", error: "gone" });
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(sms);
      expect(await authStore.continueSavedSignIn()).toEqual({ success: false, smsRequired: true });
      expect(vi.mocked(api.loginWithRememberedSignIn).mock.lastCall?.slice(0, 1)).toEqual(["rs1.old"]);
      expect(textedAllowed(api)).toBe(true);
    });

    it("still offers the held renewal after a reload of the tab, and forgets it on sign-out", async () => {
      const { authStore, api, hydrate } = await load(refused);
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(deferred);
      await hydrate();
      expect(JSON.parse(sessionStorage.getItem("autoslides.deferredRenewal")!)).toEqual({ v: 1, account: "A", sealed: "rs1.old" });
      vi.resetModules();
      const reloaded = (await import("./authStore")).authStore;
      expect(reloaded.savedSignInAccount()).toBe("A");
      expect(authStore.renewalNeedsCode.value).toEqual({ account: "A" }); // the jump is not repeated after a reload
      expect(reloaded.renewalNeedsCode.value).toBeNull();
      reloaded.signOut();
      expect(sessionStorage.getItem("autoslides.deferredRenewal")).toBeNull();
    });

    it("forgets a copy whose password the school refuses", async () => {
      const { authStore, api, hydrate } = await load(refused);
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce({ status: "failed", reason: "bad_credentials", error: "no" });
      await hydrate();
      expect(authStore.token.value).toBeNull();
      expect(authStore.savedSignInAccount()).toBe("");
    });

    it("keeps the copy when the renewal is paced (HTTP 429)", async () => {
      const { authStore, api, hydrate } = await load(refused);
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce({
        status: "failed", reason: "rate_limited", error: "Too many", retryAfterSeconds: 60,
      });
      await hydrate();
      expect(authStore.token.value).toBeNull();
      // Kept for the saved sign-in panel, like a renewal stopped at a code.
      expect(authStore.savedSignInAccount()).toBe("A");
      expect(authStore.renewalNeedsCode.value).toEqual({ account: "A" });
    });

    it("still leaves the code step when a Worker without sendSms texted one", async () => {
      const { authStore, api, hydrate } = await load(refused);
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(sms);
      await hydrate();
      expect(authStore.token.value).toBeNull();
      expect(authStore.smsChallenge.value?.purpose).toEqual({ kind: "renew", account: "A" });
      vi.mocked(api.submitSmsCode).mockResolvedValueOnce(campus("A"));
      expect(await authStore.submitSmsCode("123456")).toEqual({ success: true });
      expect(authStore.token.value).toBe(TOKEN_B);
      expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({ account: "A", sealed: "rs1.fresh" });
    });

    it("keeps the token on a network error without trying", async () => {
      const { authStore, api, hydrate } = await load({ valid: false, networkError: true });
      await hydrate();
      expect(api.loginWithRememberedSignIn).not.toHaveBeenCalled();
      expect(authStore.token.value).toBe(TOKEN_A);
    });
  });

  describe("when the Yanhe 2.0 session has died", () => {
    it("adds a run-out session again for the account signed in", async () => {
      const { authStore, api, hydrate } = await load(user("A"), { yanhe2: session("A", Date.now() - 1) });
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(campus("A", { status: "signed_in", session: session() }));
      await hydrate();
      await vi.waitFor(() => expect(authStore.yanhe2Session.value).toEqual(session()));
      // The working Yanhekt token stays: no identity change under the open page.
      expect(authStore.token.value).toBe(TOKEN_A);
      expect(JSON.parse(localStorage.getItem(key)!)).toMatchObject({ account: "A", sealed: "rs1.fresh" });
    });

    it("adds one aita refuses again", async () => {
      const { authStore, api, yanhe2Api, hydrate } = await load(user("A"), { yanhe2: session() });
      vi.mocked(yanhe2Api.getYanhe2Profile).mockResolvedValueOnce({ kind: "rejected" } as never);
      const renewed = { ...session(), jwt: "header.payload.renewed" };
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(campus("A", { status: "signed_in", session: renewed }));
      await hydrate();
      await vi.waitFor(() => expect(authStore.yanhe2Session.value).toEqual(renewed));
    });

    it("leaves a sign-in that never had Yanhe 2.0 alone", async () => {
      const { authStore, api, hydrate } = await load(user("A"));
      await hydrate();
      await Promise.resolve();
      expect(api.loginWithRememberedSignIn).not.toHaveBeenCalled();
      expect(authStore.token.value).toBe(TOKEN_A);
    });

    it("forgets the run-out session when the renewal does not bring it, so the next load does not retry", async () => {
      const { authStore, api, hydrate } = await load(user("A"), { yanhe2: session("A", Date.now() - 1) });
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(campus("A"));
      await hydrate();
      await vi.waitFor(() => expect(localStorage.getItem(yanhe2Key)).toBeNull());
      expect(authStore.token.value).toBe(TOKEN_A);
    });

    it("texts no code by itself; Sign In to Yanhe 2.0 offers the saved sign-in, which may", async () => {
      const { authStore, api, hydrate } = await load(user("A"), { yanhe2: session("A", Date.now() - 1) });
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(deferred);
      await hydrate();
      await vi.waitFor(() => expect(localStorage.getItem(yanhe2Key)).toBeNull());
      expect(textedAllowed(api)).toBe(false);
      expect(authStore.smsChallenge.value).toBeNull();
      expect(authStore.token.value).toBe(TOKEN_A);
      expect(authStore.savedSignInAccount()).toBe("A");
      expect(authStore.renewalNeedsCode.value).toEqual({ account: "A" });

      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce(sms);
      await authStore.continueSavedSignIn();
      expect(textedAllowed(api)).toBe(true);
      expect(authStore.smsChallenge.value).toMatchObject({ purpose: { kind: "yanhe2" }, account: "A" });
      vi.mocked(api.submitSmsCode).mockResolvedValueOnce(campus("A", { status: "signed_in", session: session() }));
      expect(await authStore.submitSmsCode("123456")).toEqual({ success: true });
      expect(authStore.yanhe2Session.value).toEqual(session());
    });

    it("texts the code in the stopped Yanhe 2.0 renewal's flow on Continue", async () => {
      const { authStore, api, hydrate } = await load(user("A"), { yanhe2: session("A", Date.now() - 1) });
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce({
        status: "sms_deferred", deferred: { resumeToken: "flow", resumeNonce: "flow-nonce", expiresIn: 300 },
      });
      await hydrate();
      await vi.waitFor(() => expect(authStore.renewalNeedsCode.value).toEqual({ account: "A" }));
      vi.mocked(api.sendSmsCode).mockResolvedValueOnce(sms);
      await authStore.continueSavedSignIn();
      expect(vi.mocked(api.loginWithRememberedSignIn)).toHaveBeenCalledTimes(1);
      expect(authStore.smsChallenge.value).toMatchObject({ purpose: { kind: "yanhe2" }, account: "A" });
    });

    it("forgets the copy when the school refuses its password", async () => {
      const { authStore, api, hydrate } = await load(user("A"), { yanhe2: session("A", Date.now() - 1) });
      vi.mocked(api.loginWithRememberedSignIn).mockResolvedValueOnce({ status: "failed", reason: "account_locked", error: "no" });
      await hydrate();
      await vi.waitFor(() => expect(localStorage.getItem(yanhe2Key)).toBeNull());
      expect(localStorage.getItem(key)).toBeNull();
      expect(authStore.savedSignInAccount()).toBe("");
      expect(authStore.renewalNeedsCode.value).toBeNull();
      expect(authStore.token.value).toBe(TOKEN_A);
    });

    it("does not cut in on a sign-in already started", async () => {
      const { authStore, api, hydrate } = await load(user("A"), { yanhe2: session("A", Date.now() - 1) });
      vi.mocked(api.loginWithPassword).mockResolvedValueOnce(sms);
      await authStore.loginWithPassword("A", "fixture");
      await hydrate();
      await vi.waitFor(() => expect(localStorage.getItem(yanhe2Key)).toBeNull());
      expect(api.loginWithRememberedSignIn).not.toHaveBeenCalled();
      expect(authStore.smsChallenge.value?.purpose).toEqual({ kind: "full" });
    });
  });
});

describe("The SMS step across a reload", () => {
  const key = "autoslides.smsChallenge";
  const sms = { status: "sms_required" as const, sms: {
    phoneHint: "1**", resumeToken: "fixture-resume", resumeNonce: "fixture-nonce", expiresIn: 300,
  } };

  it("comes back with the code already texted, and goes once spent", async () => {
    const { authStore } = await freshStore(null);
    const api = await import("../lib/api");
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce(sms);
    await authStore.loginWithPassword("A", "fixture");
    expect(JSON.parse(sessionStorage.getItem(key)!)).toMatchObject({ v: 1, resumeToken: "fixture-resume", account: "A", purpose: { kind: "full" } });
    expect(localStorage.getItem(key)).toBeNull();

    vi.resetModules();
    const reloaded = (await import("./authStore")).authStore;
    const reloadedApi = await import("../lib/api");
    expect(reloaded.smsChallenge.value).toMatchObject({ resumeToken: "fixture-resume", resumeNonce: "fixture-nonce", account: "A" });
    vi.mocked(reloadedApi.submitSmsCode).mockResolvedValueOnce({
      status: "signed_in", yanhekt: { token: TOKEN_A, user: { badge: "A", nickname: "A" } }, yanhe2: { status: "skipped" },
    });
    expect(await reloaded.submitSmsCode("123456")).toEqual({ success: true });
    expect(vi.mocked(reloadedApi.submitSmsCode).mock.lastCall).toEqual(["fixture-resume", "fixture-nonce", "123456"]);
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it("Resend Code swaps in the fresh token, keeps the wait when the school kept the code, and ends on a closed flow", async () => {
    const { authStore } = await freshStore(null);
    const api = await import("../lib/api");
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce(sms);
    await authStore.loginWithPassword("A", "fixture");
    const sentAt = authStore.smsChallenge.value!.sentAt;

    vi.mocked(api.sendSmsCode).mockResolvedValueOnce({ ...sms, sms: { ...sms.sms, resumeToken: "kept", stillValid: true } });
    expect(await authStore.resendSmsCode()).toEqual({ success: true, stillValid: true });
    expect(vi.mocked(api.sendSmsCode).mock.lastCall).toEqual(["fixture-resume", "fixture-nonce"]);
    expect(authStore.smsChallenge.value).toMatchObject({ resumeToken: "kept", sentAt, account: "A" });
    expect(JSON.parse(sessionStorage.getItem(key)!)).toMatchObject({ resumeToken: "kept" });

    vi.mocked(api.sendSmsCode).mockResolvedValueOnce({ status: "failed", reason: "sms_send_failed", error: "busy" });
    expect(await authStore.resendSmsCode()).toMatchObject({ success: false, reason: "sms_send_failed" });
    expect(authStore.smsChallenge.value?.resumeToken).toBe("kept");

    vi.mocked(api.sendSmsCode).mockResolvedValueOnce({ status: "failed", reason: "challenge_expired", error: "gone" });
    expect(await authStore.resendSmsCode()).toMatchObject({ success: false, reason: "challenge_expired" });
    expect(authStore.smsChallenge.value).toBeNull();
  });

  it("drops an expired or cancelled one", async () => {
    await freshStore(null);
    sessionStorage.setItem(key, JSON.stringify({
      v: 1, phoneHint: "", resumeToken: "r", resumeNonce: "n", expiresAt: Date.now() - 1, purpose: { kind: "full" }, account: "A",
    }));
    vi.resetModules();
    const expired = (await import("./authStore")).authStore;
    expect(expired.smsChallenge.value).toBeNull();
    expect(sessionStorage.getItem(key)).toBeNull();

    const api = await import("../lib/api");
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce(sms);
    await expired.loginWithPassword("A", "fixture");
    expect(sessionStorage.getItem(key)).not.toBeNull();
    expired.cancelSmsChallenge();
    expect(sessionStorage.getItem(key)).toBeNull();
  });
});

describe("re-checking the sign-in while the page is open", () => {
  async function signedIn() {
    const store = await freshStore(TOKEN_A);
    const hydration = store.authStore.ensureStoredSession();
    pending[0].answer(user("A"));
    await hydration;
    pending.length = 0;
    const { recheckSignIn } = await import("../lib/workerFetch");
    return { ...store, recheckSignIn };
  }

  it("answers from the visit's first check while that is still running", async () => {
    const { authStore } = await freshStore(TOKEN_A);
    const { recheckSignIn } = await import("../lib/workerFetch");
    const recheck = recheckSignIn();
    await Promise.resolve();
    expect(pending).toHaveLength(1);
    pending[0].answer(user("A"));
    expect(await recheck).toBe(true);
    expect(pending).toHaveLength(1);
    expect(authStore.isLoggedIn.value).toBe(true);
  });

  it("asks once for callers that hit a refusal together", async () => {
    const { recheckSignIn } = await signedIn();
    const first = recheckSignIn();
    const second = recheckSignIn();
    expect(pending).toHaveLength(1);
    expect(pending[0].token).toBe(TOKEN_A);
    pending[0].answer(user("A"));
    expect(await Promise.all([first, second])).toEqual([true, true]);
  });

  it("signs out when the token is refused, and keeps it when Yanhekt cannot be reached", async () => {
    const offline = await signedIn();
    const unreachable = offline.recheckSignIn();
    pending[0].answer({ valid: false, networkError: true });
    expect(await unreachable).toBe(false);
    expect(offline.authStore.isLoggedIn.value).toBe(true);

    const refused = await signedIn();
    const dead = refused.recheckSignIn();
    pending[0].answer({ valid: false });
    expect(await dead).toBe(false);
    expect(refused.authStore.isLoggedIn.value).toBe(false);
    expect(localStorage.getItem("autoslides.yanhektSession")).toBeNull();
  });

  it("does nothing without a stored token", async () => {
    await freshStore(null);
    const { recheckSignIn } = await import("../lib/workerFetch");
    expect(await recheckSignIn()).toBe(false);
    expect(pending).toHaveLength(0);
  });
});

describe("following another tab's sign-in", () => {
  async function signedInAs(account: string) {
    const store = await freshStore(TOKEN_A);
    const hydration = store.authStore.ensureStoredSession();
    pending[0].answer(user(account));
    await hydration;
    pending.length = 0;
    store.ready.length = 0;
    return store;
  }

  const storeElsewhere = (token: string, account: string) =>
    localStorage.setItem("autoslides.yanhektSession", JSON.stringify({ v: 1, account, token, name: account }));

  it("takes the same account's new token without asking, and does not re-check the old one", async () => {
    const { authStore, ready } = await signedInAs("A");
    storeElsewhere(TOKEN_B, "A");
    authStore.followStoredSignIn();
    expect(authStore.token.value).toBe(TOKEN_B);
    expect(authStore.isLoggedIn.value).toBe(true);
    expect(pending).toHaveLength(0);
    expect(ready).toEqual(["A"]);
    const { recheckSignIn } = await import("../lib/workerFetch");
    const recheck = recheckSignIn();
    expect(pending[0].token).toBe(TOKEN_B);
    pending[0].answer(user("A"));
    expect(await recheck).toBe(true);
  });

  it("checks another account's token before showing it", async () => {
    const { authStore, ready } = await signedInAs("A");
    storeElsewhere(TOKEN_B, "B");
    authStore.followStoredSignIn();
    expect(authStore.isLoggedIn.value).toBe(false);
    expect(pending).toHaveLength(1);
    expect(pending[0].token).toBe(TOKEN_B);
    pending[0].answer(user("B"));
    await authStore.ensureStoredSession();
    expect(authStore.userId.value).toBe("B");
    expect(ready).toEqual(["B"]);
  });

  it("signs out when another tab signed out, leaving storage as that tab left it", async () => {
    const { authStore } = await signedInAs("A");
    localStorage.removeItem("autoslides.yanhektSession");
    authStore.followStoredSignIn();
    expect(authStore.isLoggedIn.value).toBe(false);
    expect(authStore.token.value).toBeNull();
    expect(pending).toHaveLength(0);
  });

  it("does nothing when the stored token is this tab's", async () => {
    const { authStore, ready } = await signedInAs("A");
    authStore.followStoredSignIn();
    expect(authStore.isLoggedIn.value).toBe(true);
    expect(pending).toHaveLength(0);
    expect(ready).toEqual([]);
  });
});

describe("the sign-in pace (HTTP 429)", () => {
  const paced = { status: "failed" as const, reason: "rate_limited" as const, error: "Too many", retryAfterSeconds: 30 };
  const sms = { status: "sms_required" as const, sms: {
    phoneHint: "", resumeToken: "fixture-resume", resumeNonce: "fixture-nonce", expiresIn: 300,
  } };

  it("holds further sign-ins without a request until the wait is over", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { authStore } = await freshStore(null);
      const api = await import("../lib/api");
      vi.mocked(api.loginWithPassword).mockClear();
      vi.mocked(api.loginWithPassword).mockResolvedValueOnce(paced);
      expect(await authStore.loginWithPassword("A", "fixture")).toMatchObject({ success: false, reason: "rate_limited" });
      expect(authStore.signInPausedUntil.value.login).toBe(Date.now() + 30_000);
      expect(authStore.signInPausedUntil.value.send).toBe(0);

      expect(await authStore.loginWithPassword("A", "fixture")).toMatchObject({ reason: "rate_limited" });
      expect(api.loginWithPassword).toHaveBeenCalledTimes(1);

      vi.setSystemTime(Date.now() + 30_000);
      vi.mocked(api.loginWithPassword).mockResolvedValueOnce(sms);
      expect(await authStore.loginWithPassword("A", "fixture")).toEqual({ success: false, smsRequired: true });
      expect(api.loginWithPassword).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("paces texting a code apart from checking one, and keeps the code step", async () => {
    const { authStore } = await freshStore(null);
    const api = await import("../lib/api");
    vi.mocked(api.sendSmsCode).mockClear();
    vi.mocked(api.submitSmsCode).mockClear();
    vi.mocked(api.loginWithPassword).mockResolvedValueOnce(sms);
    await authStore.loginWithPassword("A", "fixture");

    vi.mocked(api.sendSmsCode).mockResolvedValueOnce(paced);
    expect(await authStore.resendSmsCode()).toMatchObject({ success: false, reason: "rate_limited" });
    expect(authStore.smsChallenge.value?.resumeToken).toBe("fixture-resume");
    expect(authStore.signInPausedUntil.value.send).toBeGreaterThan(Date.now());
    expect(await authStore.resendSmsCode()).toMatchObject({ reason: "rate_limited" });
    expect(api.sendSmsCode).toHaveBeenCalledTimes(1);

    // Checking the code is another pace: it still goes out.
    vi.mocked(api.submitSmsCode).mockResolvedValueOnce(paced);
    expect(await authStore.submitSmsCode("123456")).toMatchObject({ success: false, reason: "rate_limited" });
    expect(api.submitSmsCode).toHaveBeenCalledTimes(1);
    expect(authStore.smsChallenge.value?.resumeToken).toBe("fixture-resume");
  });
});
