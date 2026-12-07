import { describe, expect, it } from "vitest";
import { createApp, finalizeApp } from "../app";
import type { Env } from "../env";
import { serviceUrl } from "./aiProxy";

const app = finalizeApp(createApp());
const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;

interface Seen {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}

function boundEnv(answer: Response = Response.json({ choices: [] })): { env: Env; seen: Seen[] } {
  const seen: Seen[] = [];
  const env = {
    ASSETS: { fetch: async () => new Response("asset") },
    AI_SERVICE: {
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = new Request(input, init);
        seen.push({ url: request.url, method: request.method, headers: request.headers, body: await request.text() });
        return answer;
      },
    },
  } as unknown as Env;
  return { env, seen };
}

const call = (path: string, init: RequestInit | undefined, env: Env) => app.request(`https://web.test${path}`, init, env, ctx);

describe("/api/ai", () => {
  it("maps /api/ai onto the service's /v1", () => {
    expect(serviceUrl(new URL("https://web.test/api/ai/chat/completions"))).toBe("https://ai-service/v1/chat/completions");
    expect(serviceUrl(new URL("https://web.test/api/ai/model?x=1"))).toBe("https://ai-service/v1/model?x=1");
  });

  it("sends the body and its type to the service, and nothing that identifies the caller", async () => {
    const { env, seen } = boundEnv();
    const body = JSON.stringify({ messages: [] });
    const res = await call(
      "/api/ai/chat/completions",
      {
        method: "POST",
        body,
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer 0123456789abcdef0123456789abcdef",
          Cookie: "a=b",
          "CF-Connecting-IP": "203.0.113.1",
          "User-Agent": "browser",
        },
      },
      env,
    );
    expect(res.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("https://ai-service/v1/chat/completions");
    expect(seen[0].method).toBe("POST");
    expect(seen[0].body).toBe(body);
    expect(seen[0].headers.get("Content-Type")).toBe("application/json");
    for (const name of ["Authorization", "Cookie", "CF-Connecting-IP", "User-Agent"]) {
      expect(seen[0].headers.get(name)).toBeNull();
    }
  });

  it("passes the service's answer through", async () => {
    const { env } = boundEnv(Response.json({ error: "x" }, { status: 413 }));
    const res = await call("/api/ai/chat/completions", { method: "POST", body: "{}" }, env);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "x" });
  });

  it("answers 503 with no service bound", async () => {
    const env = { ASSETS: { fetch: async () => new Response("asset") } } as unknown as Env;
    const res = await call("/api/ai/chat/completions", { method: "POST", body: "{}" }, env);
    expect(res.status).toBe(503);
  });
});
