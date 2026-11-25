import { afterEach, expect, it, vi } from "vitest";
import { sealVerifiedYanhe2Session, openYanhe2Session } from "./yanhe2Session";
import { isCurrentYanhe2Session } from "../../shared/yanhe2Session";
import { Sealer } from "./resumeSeal";

function fixture(exp: number) {
  const claims = Buffer.from(JSON.stringify({ account: "fixture", exp, password: "fixture-hash" })).toString("base64url");
  return `eyJhbGciOiJIUzI1NiJ9.${claims}.signature`;
}
afterEach(() => vi.useRealTimers());

it("only the session sealer can recover the verified JWT, for its account and lifetime", async () => {
  vi.useFakeTimers();
  const exp = Math.floor(Date.now() / 1000) + 60;
  const jwt = fixture(exp);
  const session = (await sealVerifiedYanhe2Session("test-secret", jwt, "fixture"))!;
  expect(isCurrentYanhe2Session(session)).toBe(true);
  expect(JSON.stringify(session)).not.toContain(jwt.split(".")[1]);
  expect(await openYanhe2Session("test-secret", session.ticket, "fixture")).toBe(jwt);
  expect(await openYanhe2Session("test-secret", session.ticket, "other")).toBeNull();
  expect(await openYanhe2Session("other-key", session.ticket, "fixture")).toBeNull();
  expect(await openYanhe2Session("test-secret", session.ticket + "abcd", "fixture")).toBeNull();
  expect(await (await Sealer.from("test-secret"))!.open(session.ticket.split(".")[1])).toBeNull();
  vi.setSystemTime(exp * 1000);
  expect(isCurrentYanhe2Session(session)).toBe(false);
  expect(await openYanhe2Session("test-secret", session.ticket, "fixture")).toBeNull();
});

it("doesn't issue a ticket without the secret, matching claims and a future expiry", async () => {
  const jwt = fixture(Date.now() / 1000 + 60);
  expect(await sealVerifiedYanhe2Session(undefined, jwt, "fixture")).toBeNull();
  expect(await sealVerifiedYanhe2Session("key", jwt, "other")).toBeNull();
  expect(await sealVerifiedYanhe2Session("key", fixture(0), "fixture")).toBeNull();
  expect(await sealVerifiedYanhe2Session("key", "not-a-jwt", "fixture")).toBeNull();
});
