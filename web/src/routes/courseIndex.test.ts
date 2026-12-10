import { describe, expect, it } from "vitest";
import { createApp, finalizeApp } from "../app";
import type { Env } from "../env";
import { dataVersion, forgetDataVersion, termList } from "./courseIndex";
import { setDataVersion, testDb } from "../lib/courseIndex/testDb";

const app = finalizeApp(createApp());
const env = {
  ASSETS: { fetch: async () => new Response("asset", { status: 404 }) },
  YANHEKT_DB: {
    prepare: () => {
      throw new Error("D1 should not be reached");
    },
    batch: async () => [],
  },
} as unknown as Env;
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;
const call = (path: string, init?: RequestInit, e: Env = env) => app.request(`https://web.test${path}`, init, e, ctx);

describe("Index API routing", () => {
  it("rejects bad requests before touching D1", async () => {
    expect(await (await call("/api/index/search")).json()).toMatchObject({ error: "query-required", param: "q" });
    expect((await call("/api/index/search?q=x")).status).toBe(400);
    expect((await call("/api/index/search?q=数学", { method: "POST" })).status).toBe(405);
    expect(await (await call("/api/index/search?q=数学")).json()).toMatchObject({ error: "term-required", param: "term" });
    // A term outside INDEX_TERMS (here: none set at all) is refused without D1.
    const unindexed = await call("/api/index/search?q=数学&term=2024-2025-1");
    expect(unindexed.status).toBe(400);
    expect(await unindexed.json()).toMatchObject({ error: "term-not-indexed", param: "term" });
    const listed = { ...env, INDEX_TERMS: "2026-2027-1" } as Env;
    expect(await (await call("/api/index/search?q=数学&term=2025-2026-1", undefined, listed)).json()).toMatchObject({
      error: "term-not-indexed",
    });
    expect((await call("/api/index/courses/abc/sessions")).status).toBe(400);
    expect((await call("/api/index/courses/1/sessions", { method: "POST" })).status).toBe(405);
    expect((await call("/api/index/courses/abc/yanhekt")).status).toBe(400);
    expect(await (await call("/api/index/courses/1/yanhekt/sessions?from=x")).json()).toMatchObject({
      error: "bad-param",
      param: "from",
    });
    expect((await call("/api/index/courses/1/yanhekt/other")).status).toBe(404);
    expect((await call("/api/index/courses/1")).status).toBe(404);
  });

  it("answers 503 without the D1 binding", async () => {
    const bare = { ASSETS: env.ASSETS, INDEX_TERMS: "2026-2027-1" } as Env;
    for (const path of ["/api/index/search?q=数学&term=2026-2027-1", "/api/index/courses/1/sessions", "/api/index/courses/1/yanhekt"]) {
      const res = await call(path, undefined, bare);
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ error: "index-binding-not-configured" });
    }
    // The term list needs no D1.
    expect(await (await call("/api/index/terms", undefined, bare)).json()).toEqual({ updatedAt: null, terms: ["2026-2027-1"] });
  });
});

describe("data version", () => {
  it("is read once a minute per instance", async () => {
    forgetDataVersion();
    const db = testDb();
    setDataVersion(db, 7);
    expect(await dataVersion(db, 0)).toBe("7");
    setDataVersion(db, 8);
    expect(await dataVersion(db, 59_000)).toBe("7");
    expect(await dataVersion(db, 61_000)).toBe("8");
    forgetDataVersion();
  });
});

describe("term list", () => {
  it("comes from INDEX_TERMS, newest first, with the data version as the update time", () => {
    expect(termList({ INDEX_TERMS: " 2025-2026-1, 2026-2027-1,bogus,,2025-2026-2,2026-2027-1" }, "1760000000000")).toEqual({
      updatedAt: 1_760_000_000_000,
      terms: ["2026-2027-1", "2025-2026-2", "2025-2026-1"],
    });
    expect(termList({}, "0")).toEqual({ updatedAt: null, terms: [] });
  });

  it("is answered without D1 when the data version cannot be read", async () => {
    forgetDataVersion();
    const res = await call("/api/index/terms", undefined, { ...env, INDEX_TERMS: "2026-2027-1" } as Env);
    expect(await res.json()).toEqual({ updatedAt: null, terms: ["2026-2027-1"] });
    forgetDataVersion();
  });
});
