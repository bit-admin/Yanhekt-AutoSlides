import { afterEach, describe, expect, it, vi } from "vitest";
import { getYanhe2Profile, verifyYanhe2 } from "./yanhe2Api";

const NOW = 1_800_000_000_000;

function jwt(claims: object): string {
  const part = (value: object) => btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${part({ alg: "HS256" })}.${part(claims)}.c2ln`;
}
const live = jwt({ account: "1120000000", exp: NOW / 1000 + 60 });
const INFO = { code: 200, params: { id: 7, tenant_id: 21, phone: "fixture-phone", realname: " Fixture " } };

function answer(status: number, body?: unknown) {
  const fetchSpy = vi.fn(async () => new Response(body === undefined ? "" : JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchSpy);
  return fetchSpy;
}

afterEach(() => vi.unstubAllGlobals());

describe("getYanhe2Profile", () => {
  it("asks infosimple through the Worker with the JWT", async () => {
    const fetchSpy = answer(200, INFO);
    expect(await getYanhe2Profile(live)).toEqual({
      kind: "ok", data: { userId: 7, tenantId: 21, playSigningPhone: "fixture-phone", name: "Fixture" },
    });
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/yanhe2/userapi/v1/infosimple");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${live}`);
  });

  it("tells a refusal from no answer", async () => {
    answer(403);
    expect((await getYanhe2Profile(live)).kind).toBe("rejected");
    answer(200, { code: 401, params: null });
    expect((await getYanhe2Profile(live)).kind).toBe("rejected");
    answer(502, { success: false });
    expect((await getYanhe2Profile(live)).kind).toBe("network");
    answer(500, {});
    expect((await getYanhe2Profile(live)).kind).toBe("failed");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("offline"); }));
    expect((await getYanhe2Profile(live)).kind).toBe("network");
  });
});

describe("verifyYanhe2", () => {
  const badge = (value = "1120000000") => Promise.resolve(value);

  it("builds the session once aita accepts it for the Yanhekt account", async () => {
    answer(200, INFO);
    expect(await verifyYanhe2(live, badge(), NOW)).toEqual({
      status: "verified",
      session: {
        account: "1120000000", name: "Fixture", expiresAt: NOW + 60_000, jwt: live,
        userId: 7, tenantId: 21, playSigningPhone: "fixture-phone",
      },
    });
  });

  it("refuses another account's session", async () => {
    answer(200, INFO);
    expect((await verifyYanhe2(live, badge("1120000001"), NOW)).status).toBe("account_mismatch");
  });

  it("checks shape and expiry before asking aita", async () => {
    const fetchSpy = answer(200, INFO);
    expect((await verifyYanhe2("not.a.jwt!", badge(), NOW)).status).toBe("unreadable");
    expect((await verifyYanhe2(jwt({ exp: NOW / 1000 + 60 }), badge(), NOW)).status).toBe("unreadable");
    expect((await verifyYanhe2(jwt({ account: "1120000000", exp: NOW / 1000 }), badge(), NOW)).status).toBe("expired");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reports a refusal and an outage apart", async () => {
    answer(403);
    expect((await verifyYanhe2(live, badge(), NOW)).status).toBe("rejected");
    answer(504, {});
    expect((await verifyYanhe2(live, badge(), NOW)).status).toBe("unavailable");
  });
});
