import { afterEach, expect, it, vi } from "vitest";
import { decodeYanhe2Claims, openYanhe2Session, parseInfoSimple, sealYanhe2Session } from "./yanhe2Session";
import { isCurrentYanhe2Session } from "../../shared/yanhe2Session";
import { Sealer } from "./resumeSeal";

function fixture(exp: number, account: unknown = "fixture") {
  const claims = Buffer.from(JSON.stringify({ account, exp, password: "fixture-hash" })).toString("base64url");
  return `eyJhbGciOiJIUzI1NiJ9.${claims}.signature`;
}
const profile = { userId: 1, tenantId: 21, playSigningPhone: "fixture-phone", name: "Fixture Name" };
afterEach(() => vi.useRealTimers());

it("only the session sealer can recover the credential, for its account and lifetime", async () => {
  vi.useFakeTimers();
  const exp = Math.floor(Date.now() / 1000) + 60;
  const jwt = fixture(exp);
  const credential = { jwt, account: "fixture", expiresAt: exp * 1000, ...profile };
  const session = (await sealYanhe2Session("test-secret", credential))!;
  expect(session).toEqual({ account: "fixture", name: "Fixture Name", expiresAt: exp * 1000, ticket: expect.stringMatching(/^yh2v1\./) });
  expect(isCurrentYanhe2Session(session)).toBe(true);
  expect(JSON.stringify(session)).not.toContain(jwt.split(".")[1]);
  expect(JSON.stringify(session)).not.toContain("fixture-phone");
  expect(await openYanhe2Session("test-secret", session.ticket, "fixture")).toEqual(credential);
  expect(await openYanhe2Session("test-secret", session.ticket, "other")).toBeNull();
  expect(await openYanhe2Session("other-key", session.ticket, "fixture")).toBeNull();
  expect(await openYanhe2Session("test-secret", session.ticket + "abcd", "fixture")).toBeNull();
  expect(await (await Sealer.from("test-secret"))!.open(session.ticket.split(".")[1])).toBeNull();
  vi.setSystemTime(exp * 1000);
  expect(isCurrentYanhe2Session(session)).toBe(false);
  expect(await openYanhe2Session("test-secret", session.ticket, "fixture")).toBeNull();
});

it("doesn't issue a ticket without the secret, an account or a future expiry", async () => {
  const credential = { jwt: fixture(0), account: "fixture", expiresAt: Date.now() + 60_000, ...profile };
  expect(await sealYanhe2Session(undefined, credential)).toBeNull();
  expect(await sealYanhe2Session("key", { ...credential, account: "" })).toBeNull();
  expect(await sealYanhe2Session("key", { ...credential, expiresAt: Date.now() - 1 })).toBeNull();
});

it("reads the account and expiry claims, trimming a numeric account", () => {
  expect(decodeYanhe2Claims(fixture(100, 12345))).toEqual({ account: "12345", expiresAt: 100_000 });
  expect(decodeYanhe2Claims(fixture(100, " fixture "))).toEqual({ account: "fixture", expiresAt: 100_000 });
  expect(decodeYanhe2Claims(fixture(100, ""))).toBeNull();
  expect(decodeYanhe2Claims("not-a-jwt")).toBeNull();
});

it("reads infosimple only for a BIT account", () => {
  const params = { id: 1, tenant_id: 21, phone: "fixture-phone", realname: " Fixture Name " };
  expect(parseInfoSimple({ code: 200, params })).toEqual(profile);
  expect(parseInfoSimple({ code: 403, params })).toBeNull();
  expect(parseInfoSimple({ code: 200, params: { ...params, tenant_id: 22 } })).toBeNull();
  expect(parseInfoSimple({ code: 200, params: { ...params, id: 0 } })).toBeNull();
});
