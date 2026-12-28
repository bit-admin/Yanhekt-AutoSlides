import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "autoslides.webvpnSignIn";
const TOKEN = "a".repeat(32);
const OLD = "b".repeat(32);
const jwtOf = (account: string) =>
  `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ account, exp: Math.floor(Date.now() / 1000) + 3600 })).replace(/=+$/, "")}.c2ln`;
const sessionOf = (account: string) => ({
  account, name: account, expiresAt: Date.now() + 3_600_000, jwt: jwtOf(account), userId: 1, tenantId: 21, playSigningPhone: "0",
});

const sso = vi.hoisted(() => ({ yanhe2Jwt: vi.fn(), yanhektTicket: vi.fn(), spendTicket: vi.fn() }));
const api = vi.hoisted(() => ({ verifyToken: vi.fn(), revokeToken: vi.fn(async () => undefined) }));
const yanhe2 = vi.hoisted(() => ({ verifyYanhe2: vi.fn(), getYanhe2Profile: vi.fn(async () => ({ kind: "network" })) }));
vi.mock("../lib/webvpn/sso", () => sso);
vi.mock("../lib/api", () => ({ ...api, loginWithPassword: vi.fn(), loginWithRememberedSignIn: vi.fn(), submitSmsCode: vi.fn(), sendSmsCode: vi.fn() }));
vi.mock("../lib/requestCache", () => ({ invalidateAll: () => {} }));
vi.mock("../lib/yanhe2Api", () => yanhe2);

async function load(stored: { token?: string; remembered?: string } = {}) {
  vi.resetModules();
  localStorage.clear();
  sessionStorage.clear();
  if (stored.token) localStorage.setItem("autoslides.yanhektSession", JSON.stringify({ v: 1, account: "A", token: stored.token }));
  if (stored.remembered) localStorage.setItem(KEY, JSON.stringify({ v: 1, account: stored.remembered }));
  return (await import("./authStore")).authStore;
}

beforeEach(() => {
  vi.stubGlobal("__WEBVPN__", true);
  for (const mock of [...Object.values(sso), api.verifyToken, yanhe2.verifyYanhe2]) mock.mockReset();
  sso.yanhe2Jwt.mockResolvedValue(jwtOf("A"));
  sso.yanhektTicket.mockResolvedValue("ST-fixture");
  sso.spendTicket.mockResolvedValue({ kind: "token", token: TOKEN });
  api.verifyToken.mockImplementation(async (token: string) =>
    token === TOKEN ? { valid: true, userData: { badge: "A", nickname: "A" } } : { valid: false });
  yanhe2.verifyYanhe2.mockResolvedValue({ status: "verified", session: sessionOf("A") });
});
afterEach(() => vi.unstubAllGlobals());

describe("Continue with WebVPN Sign-In", () => {
  it("signs in to both platforms and keeps only the account, when asked to", async () => {
    const store = await load();
    expect(await store.loginThroughWebvpn(true)).toEqual({ success: true });
    expect(store.userId.value).toBe("A");
    expect(store.yanhe2Session.value?.account).toBe("A");
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ v: 1, account: "A" });
    store.signOut();
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("remembers nothing without the box, and forgets an earlier choice", async () => {
    const store = await load({ remembered: "A" });
    await store.loginThroughWebvpn(false);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("signs in to Yanhekt alone when only Yanhe 2.0 fails", async () => {
    const store = await load();
    yanhe2.verifyYanhe2.mockResolvedValue({ status: "rejected" });
    expect(await store.loginThroughWebvpn(false)).toEqual({ success: true, yanhe2Missed: "unavailable" });
    expect(store.isLoggedIn.value).toBe(true);
  });

  it("says when the campus session has ended, and waits out a pace", async () => {
    const store = await load();
    sso.yanhektTicket.mockResolvedValueOnce(null);
    expect((await store.loginThroughWebvpn(true)).reason).toBe("no_session");
    sso.spendTicket.mockResolvedValueOnce({ kind: "rate_limited", retryAfter: "30" });
    expect((await store.loginThroughWebvpn(true)).reason).toBe("rate_limited");
    expect((await store.loginThroughWebvpn(true)).reason).toBe("rate_limited");
    expect(sso.spendTicket).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(store.isVerifyingToken.value).toBe(false);
  });

  it("tries once more with a new ticket when no answer comes back", async () => {
    const store = await load();
    sso.yanhektTicket.mockResolvedValueOnce("ST-first").mockResolvedValueOnce("ST-second");
    sso.spendTicket.mockResolvedValueOnce({ kind: "no_answer" });
    expect(await store.loginThroughWebvpn(false)).toEqual({ success: true });
    expect(sso.spendTicket.mock.calls).toEqual([["ST-first"], ["ST-second"]]);

    const again = await load();
    sso.spendTicket.mockReset().mockResolvedValue({ kind: "no_answer" });
    expect((await again.loginThroughWebvpn(false)).reason).toBe("unavailable");
    expect(sso.spendTicket).toHaveBeenCalledTimes(2);
    expect(again.isVerifyingToken.value).toBe(false);
  });

  it("is cancelled by a sign-out", async () => {
    const store = await load();
    sso.spendTicket.mockImplementationOnce(async () => {
      store.signOut();
      return { kind: "token", token: TOKEN };
    });
    expect((await store.loginThroughWebvpn(true)).success).toBe(false);
    expect(store.token.value).toBeNull();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});

describe("Try Again after a sign-in without Yanhe 2.0", () => {
  it("adds it to the account signed in, leaving the Yanhekt sign-in as it is", async () => {
    const store = await load();
    sso.yanhe2Jwt.mockResolvedValueOnce(null);
    expect(await store.loginThroughWebvpn(true)).toEqual({ success: true, yanhe2Missed: "unavailable" });
    expect((await store.addYanhe2ThroughWebvpn(true)).success).toBe(true);
    expect(store.yanhe2Session.value?.account).toBe("A");
    expect(sso.spendTicket).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });

  it("never switches to another person's WebVPN sign-in", async () => {
    const store = await load({ token: TOKEN });
    await store.ensureStoredSession();
    yanhe2.verifyYanhe2.mockResolvedValue({ status: "account_mismatch" });
    expect(await store.addYanhe2ThroughWebvpn(true)).toEqual({ success: false, yanhe2Error: "account_mismatch" });
    expect(store.userId.value).toBe("A");
    expect(localStorage.getItem(KEY)).toBeNull();
    sso.yanhe2Jwt.mockResolvedValue(null);
    expect((await store.addYanhe2ThroughWebvpn(true)).success).toBe(false);
    expect(store.isVerifyingToken.value).toBe(false);
  });
});

describe("signing in again by itself", () => {
  it("does so with no stored token, and asks nothing unless it was chosen", async () => {
    let store = await load({ remembered: "A" });
    await store.ensureStoredSession();
    expect(store.userId.value).toBe("A");
    expect(localStorage.getItem(KEY)).not.toBeNull();

    sso.yanhe2Jwt.mockClear();
    store = await load();
    await store.ensureStoredSession();
    expect(store.isLoggedIn.value).toBe(false);
    expect(sso.yanhe2Jwt).not.toHaveBeenCalled();
  });

  it("replaces a refused token", async () => {
    const store = await load({ token: OLD, remembered: "A" });
    await store.ensureStoredSession();
    expect(store.token.value).toBe(TOKEN);
  });

  it("leaves another person's WebVPN sign-in alone", async () => {
    sso.yanhe2Jwt.mockResolvedValue(jwtOf("B"));
    const store = await load({ remembered: "A" });
    await store.ensureStoredSession();
    expect(store.isLoggedIn.value).toBe(false);
    expect(sso.yanhektTicket).not.toHaveBeenCalled();
  });

  it("adds a missing Yanhe 2.0 session, keeping the Yanhekt sign-in", async () => {
    const store = await load({ token: TOKEN, remembered: "A" });
    await store.ensureStoredSession();
    await vi.waitFor(() => expect(store.yanhe2Session.value?.account).toBe("A"));
    expect(sso.yanhektTicket).not.toHaveBeenCalled();
  });

  it("keeps the choice when the campus session has ended, for the next WebVPN sign-in", async () => {
    sso.yanhe2Jwt.mockResolvedValue(null);
    const store = await load({ token: OLD, remembered: "A" });
    await store.ensureStoredSession();
    expect(store.isLoggedIn.value).toBe(false);
    expect(localStorage.getItem(KEY)).not.toBeNull();
  });

  it("never happens outside the edition", async () => {
    vi.stubGlobal("__WEBVPN__", false);
    const store = await load({ remembered: "A" });
    await store.ensureStoredSession();
    expect(sso.yanhe2Jwt).not.toHaveBeenCalled();
  });
});
