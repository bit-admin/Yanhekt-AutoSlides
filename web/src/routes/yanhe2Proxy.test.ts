import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import type { Env } from "../env";

const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJhY2NvdW50IjoiZml4dHVyZSJ9.c2ln";

const fetchSpy = vi.fn(async (_url: string, _init?: RequestInit) =>
  new Response('{"code":200,"params":{}}', { headers: { "Content-Type": "application/json" } }));

function env(): Env {
  return { ASSETS: { fetch: async () => new Response("asset") } as unknown as Fetcher };
}

function upstreamCall(index = 0): { url: string; init: RequestInit } {
  const [url, init] = fetchSpy.mock.calls[index] as [string, RequestInit];
  return { url, init };
}

describe("/api/yanhe2 proxy", () => {
  const app = createApp();
  const signedIn = { headers: { Authorization: `Bearer ${JWT}` } };

  beforeEach(() => {
    fetchSpy.mockClear();
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("403s a missing or malformed Bearer before any upstream fetch", async () => {
    expect((await app.request("/api/yanhe2/userapi/v1/infosimple", {}, env())).status).toBe(403);
    const malformed = await app.request(
      "/api/yanhe2/userapi/v1/infosimple",
      { headers: { Authorization: "Bearer 0123456789abcdef0123456789abcdef" } },
      env(),
    );
    expect(malformed.status).toBe(403);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("404s paths outside the table, including below a row", async () => {
    for (const path of ["/userapi/v1/info", "/userapi/v1/infosimple/x", "/courseapi/v3/course-collect/down/x", "/courseapi/v3/course-collect/cancel"]) {
      expect((await app.request(`/api/yanhe2${path}`, signedIn, env())).status, path).toBe(404);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses other methods", async () => {
    const res = await app.request("/api/yanhe2/userapi/v1/infosimple", { ...signedIn, method: "POST" }, env());
    expect(res.status).toBe(405);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("forwards to aita with the Bearer and tenant, without following redirects or sending cookies", async () => {
    const res = await app.request(
      "/api/yanhe2/userapi/v1/infosimple?a=1&b[]=2",
      { headers: { ...signedIn.headers, Cookie: "_token=leak" } },
      env(),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ code: 200, params: {} });
    const { url, init } = upstreamCall();
    expect(url).toBe("https://aita.yanhekt.cn/userapi/v1/infosimple?a=1&b[]=2");
    expect(init.redirect).toBe("manual");
    expect(init.headers).toEqual({ Authorization: `Bearer ${JWT}`, Accept: "application/json", "tenant-id": "21" });
  });

  it("passes aita's refusal through", async () => {
    fetchSpy.mockResolvedValueOnce(new Response("", { status: 403 }));
    expect((await app.request("/api/yanhe2/userapi/v1/infosimple", signedIn, env())).status).toBe(403);
  });

  it("answers a redirect from aita as a 502", async () => {
    fetchSpy.mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: "https://elsewhere.example/" } }));
    const res = await app.request("/api/yanhe2/userapi/v1/infosimple", signedIn, env());
    expect(res.status).toBe(502);
    expect(res.headers.get("Location")).toBeNull();
  });

  it("answers an unreachable aita with the shared 502", async () => {
    fetchSpy.mockRejectedValueOnce(new TypeError("network"));
    expect((await app.request("/api/yanhe2/userapi/v1/infosimple", signedIn, env())).status).toBe(502);
  });
});
