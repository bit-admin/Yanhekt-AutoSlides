import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { Env } from "../env";

const TICKET = "ST-1-fixtureFIXTURE.fixture_1-sso";
const TOKEN = "0123456789abcdef0123456789abcdef";
const env = { ASSETS: { fetch: async () => new Response("asset") } as unknown as Fetcher } as Env;
const app = createApp();
const upstream = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const post = (body: string) => app.request("/api/login/webvpn", { method: "POST", body }, env);
const redirect = (location: string) => new Response(null, { status: 302, headers: { Location: location } });

beforeEach(() => {
  upstream.mockReset();
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => vi.unstubAllGlobals());

describe("POST /api/login/webvpn", () => {
  it("trades a ticket for the token, without following the redirect", async () => {
    upstream.mockResolvedValueOnce(redirect(`https://www.yanhekt.cn/?token=${TOKEN}`));
    const res = await post(JSON.stringify({ ticket: TICKET }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "ok", token: TOKEN });
    const [url, init] = upstream.mock.calls[0];
    expect(url).toBe(`https://cbiz.yanhekt.cn/v1/cas/callback?ticket=${TICKET}`);
    expect(init?.redirect).toBe("manual");
  });

  it("asks nothing for anything but a ticket", async () => {
    for (const body of ["", "null", "{}", '{"ticket":1}', '{"ticket":"ST-1&x=2"}', '{"ticket":"TGT-1-fixture-fixture"}', JSON.stringify({ ticket: `ST-${"a".repeat(2000)}` })]) {
      expect((await post(body)).status, body.slice(0, 40)).toBe(400);
    }
    expect((await app.request("/api/login/webvpn", {}, env)).status).toBe(405);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("tells a refused ticket from Yanhekt being down", async () => {
    for (const answer of [new Response("no"), redirect("https://sso.bit.edu.cn/cas/login"), redirect("https://www.yanhekt.cn/?token=short")]) {
      upstream.mockResolvedValueOnce(answer);
      const res = await post(JSON.stringify({ ticket: TICKET }));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ status: "failed", reason: "ticket_refused" });
    }
    upstream.mockResolvedValueOnce(new Response("", { status: 503 }));
    expect((await post(JSON.stringify({ ticket: TICKET }))).status).toBe(502);
    upstream.mockRejectedValueOnce(new Error("down"));
    expect((await post(JSON.stringify({ ticket: TICKET }))).status).toBe(502);
  });
});
