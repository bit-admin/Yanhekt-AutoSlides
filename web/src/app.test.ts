import { describe, expect, it } from "vitest";
import { createApp, finalizeApp } from "./app";
import type { Env } from "./env";

const env: Env = { ASSETS: { fetch: async () => new Response("asset") } as unknown as Fetcher } as Env;

describe("app", () => {
  it("sends no CORS headers on /api, so other sites cannot read it", async () => {
    const app = finalizeApp(createApp());
    const preflight = await app.request(
      "https://web.test/api/login",
      { method: "OPTIONS", headers: { Origin: "https://elsewhere.test", "Access-Control-Request-Method": "POST" } },
      env,
    );
    expect(preflight.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const get = await app.request("https://web.test/api/nothing-here", { headers: { Origin: "https://elsewhere.test" } }, env);
    expect(get.status).toBe(404);
    expect(get.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});
