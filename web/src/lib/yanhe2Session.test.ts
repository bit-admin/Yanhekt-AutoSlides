import { afterEach, expect, it, vi } from "vitest";
import { buildYanhe2Session, decodeYanhe2Claims, parseInfoSimple } from "./yanhe2Session";
import { isCurrentYanhe2Session } from "../../shared/yanhe2Session";

function fixture(exp: number, account: unknown = "fixture") {
  const claims = Buffer.from(JSON.stringify({ account, exp })).toString("base64url");
  return `eyJhbGciOiJIUzI1NiJ9.${claims}.signature`;
}
const profile = { userId: 1, tenantId: 21, playSigningPhone: "fixture-phone", name: "Fixture Name" };
afterEach(() => vi.useRealTimers());

it("builds a session for its account and lifetime, current until the JWT expires", () => {
  vi.useFakeTimers();
  const exp = Math.floor(Date.now() / 1000) + 60;
  const jwt = fixture(exp);
  const session = buildYanhe2Session(jwt, "fixture", exp * 1000, profile)!;
  expect(session).toEqual({ account: "fixture", expiresAt: exp * 1000, jwt, ...profile });
  expect(isCurrentYanhe2Session(session)).toBe(true);
  expect(isCurrentYanhe2Session({ ...session, jwt: "not-a-jwt" })).toBe(false);
  expect(isCurrentYanhe2Session({ ...session, userId: 0 })).toBe(false);
  vi.setSystemTime(exp * 1000);
  expect(isCurrentYanhe2Session(session)).toBe(false);
});

it("doesn't build a session without an account or a future expiry", () => {
  const jwt = fixture(0);
  expect(buildYanhe2Session(jwt, "", Date.now() + 60_000, profile)).toBeNull();
  expect(buildYanhe2Session(jwt, "fixture", Date.now() - 1, profile)).toBeNull();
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
