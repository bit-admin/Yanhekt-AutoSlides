import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, finalizeApp } from "../app";
import type { Env } from "../env";
import { encodeSharePayload } from "../lib/shareLink";
import { MAX_FRAGMENT_BYTES, shortId } from "../lib/shortLinks";

const app = finalizeApp(createApp());
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
let store: Map<string, string>;
let puts: number;
const env = () =>
  ({
    ASSETS: { fetch: async () => new Response("asset") },
    SHARE_KV: {
      get: async (k: string) => store.get(k) ?? null,
      put: async (k: string, v: string) => {
        puts++;
        store.set(k, v);
      },
    },
  }) as unknown as Env;
const call = (path: string, init?: RequestInit, e: Env = env()) => app.request(`https://share.test${path}`, init, e, ctx);
const fragment = encodeSharePayload({ v: 4, c: "1", s: "2", p: "2026/6", h: ["a".repeat(32), "b".repeat(32)] });
const shorten = (body: unknown, e?: Env) =>
  call("/api/share/shorten", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }, e);

beforeEach(() => {
  store = new Map();
  puts = 0;
  // Yanhekt knows nothing about these ids.
  vi.stubGlobal("fetch", async () => Response.json({ code: 12111010, message: "课程信息不存在", data: null }));
});
afterEach(() => vi.unstubAllGlobals());

describe("short links", () => {
  it("shortens a fragment once, with the id the content hashes to, under the calling host", async () => {
    const first = await shorten({ fragment });
    const id = await shortId(fragment);
    expect(await first.json()).toEqual({ id, url: `https://share.test/v1/s/${id}` });
    expect(await (await shorten({ fragment })).json()).toMatchObject({ id });
    expect(puts).toBe(1);
    const got = await call(`/api/share/get?id=${id}`);
    expect(await got.json()).toEqual({ fragment, meta: null });
  });

  it("refuses bodies that are not a valid share payload", async () => {
    expect((await shorten("{nope")).status).toBe(400);
    expect(await (await shorten({})).json()).toEqual({ error: "missing-fragment" });
    expect(await (await shorten({ fragment: "AAAA" })).json()).toEqual({ error: "invalid-payload" });
    // The earlier shape (base64 JSON with short hashes) is not a payload any more.
    const earlier = btoa(JSON.stringify({ v: 3, p: "2026/6", n: 7, h: "abcdef0", t: "0:0" })).replace(/=+$/, "");
    expect(await (await shorten({ fragment: earlier })).json()).toEqual({ error: "invalid-payload" });
    expect((await shorten({ fragment: "a".repeat(MAX_FRAGMENT_BYTES + 1) })).status).toBe(413);
    expect((await call("/api/share/shorten")).status).toBe(405);
    expect(puts).toBe(0);
  });

  it("answers not-found for an unknown or malformed id", async () => {
    expect((await call("/api/share/get")).status).toBe(400);
    expect((await call("/api/share/get?id=unknown12")).status).toBe(404);
    expect((await call("/api/share/get?id=..%2F")).status).toBe(404);
  });

  it("answers 503 without the KV binding, and the JSON 404 for other /api/share paths", async () => {
    const bare = { ASSETS: env().ASSETS } as Env;
    expect((await shorten({ fragment }, bare)).status).toBe(503);
    expect((await call("/api/share/get?id=abc", undefined, bare)).status).toBe(503);
    const other = await call("/api/share/elsewhere");
    expect(other.status).toBe(404);
    expect(await other.json()).toEqual({ success: false, error: "Not Found" });
  });

  it("needs a course or session id for meta", async () => {
    expect(await (await call("/api/share/meta")).json()).toEqual({ error: "missing-ids" });
  });
});
