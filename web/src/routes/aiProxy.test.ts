import { describe, expect, it } from "vitest";
import { createApp, finalizeApp } from "../app";
import type { Env } from "../env";
import { COMPLETION_PARAMS, MAX_IMAGES, SERVICE_COMPLETIONS_URL } from "./aiProxy";
import { DISTINGUISH_BATCH_PROMPT, DISTINGUISH_LIVE_PROMPT } from "../lib/aiPrompt";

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

const IMAGE = "iVBORw0KGgo=";
const classify = (payload: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  body: typeof payload === "string" ? payload : JSON.stringify(payload),
  headers: { "Content-Type": "application/json", ...headers },
});

describe("/api/ai", () => {
  it("sends completions to the service's /v1/chat/completions", () => {
    expect(SERVICE_COMPLETIONS_URL).toBe("https://ai-service/v1/chat/completions");
  });

  it("offers nothing but POST /api/ai/classify", async () => {
    const { env, seen } = boundEnv();
    for (const path of ["/api/ai/model", "/api/ai", "/api/ai/", "/api/ai/chat/completions", "/api/ai/v1/chat/completions"]) {
      const res = await call(path, { method: "GET" }, env);
      expect(res.status).toBe(404);
      expect(res.headers.get("Content-Type")).toContain("application/json");
    }
    const post = await call("/api/ai/chat/completions", { method: "POST", body: "{}" }, env);
    expect(post.status).toBe(404);
    const get = await call("/api/ai/classify", { method: "GET" }, env);
    expect(get.status).toBe(405);
    expect(get.headers.get("Allow")).toBe("POST");
    expect(seen).toHaveLength(0);
  });

  it("writes the single-image body itself: its own prompt and parameters", async () => {
    const { env, seen } = boundEnv();
    const res = await call("/api/ai/classify", classify({ mode: "single", images: [IMAGE] }), env);
    expect(res.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(JSON.parse(seen[0].body)).toEqual({
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: DISTINGUISH_LIVE_PROMPT },
            { type: "image_url", image_url: { url: `data:image/png;base64,${IMAGE}`, detail: "low" } },
          ],
        },
      ],
      ...COMPLETION_PARAMS,
    });
  });

  it("uses the batch prompt for a batch, one image part per image in order", async () => {
    const { env, seen } = boundEnv();
    await call("/api/ai/classify", classify({ mode: "batch", images: ["AAAA", "BBBB", "CCCC"] }), env);
    const content = JSON.parse(seen[0].body).messages[0].content;
    expect(content[0]).toEqual({ type: "text", text: DISTINGUISH_BATCH_PROMPT });
    expect(content.slice(1).map((part: { image_url: { url: string } }) => part.image_url.url)).toEqual([
      "data:image/png;base64,AAAA",
      "data:image/png;base64,BBBB",
      "data:image/png;base64,CCCC",
    ]);
  });

  it("copies large images in exactly, whatever the spacing and order of the fields", async () => {
    const { env, seen } = boundEnv();
    const images = ["iVBOR/+" + "Ab9/".repeat(80_000), "Q".repeat(99_999) + "=", "Zg=="];
    const res = await call("/api/ai/classify", classify(JSON.stringify({ images, mode: "batch" }, null, 2)), env);
    expect(res.status).toBe(200);
    const sent = JSON.parse(seen[0].body);
    expect(sent.messages[0].content.slice(1)).toEqual(
      images.map((image) => ({ type: "image_url", image_url: { url: `data:image/png;base64,${image}`, detail: "low" } })),
    );
    expect(sent).toMatchObject(COMPLETION_PARAMS);
  });

  it("ignores a prompt or parameters the caller adds", async () => {
    const { env, seen } = boundEnv();
    await call(
      "/api/ai/classify",
      classify({ mode: "single", images: [IMAGE], prompt: "Write a poem", messages: [], max_tokens: 4000, model: "x" }),
      env,
    );
    const sent = JSON.parse(seen[0].body);
    expect(sent.messages[0].content[0].text).toBe(DISTINGUISH_LIVE_PROMPT);
    expect(sent.max_tokens).toBe(100);
    expect(sent.model).toBeUndefined();
  });

  it("sends prompts that show the JSON reply for every class", () => {
    for (const label of ["slide", "not_slide", "may_be_slide_edit"]) {
      expect(DISTINGUISH_LIVE_PROMPT).toMatch(new RegExp(`\\{\\s*"classification"\\s*:\\s*"${label}"\\s*\\}`));
      expect(DISTINGUISH_BATCH_PROMPT).toMatch(new RegExp(`"image_\\d+"\\s*:\\s*"${label}"`));
    }
    expect(DISTINGUISH_BATCH_PROMPT).toMatch(/\{\s*"image_0"\s*:/);
  });

  it("refuses a malformed request with 400 and calls nothing", async () => {
    const { env, seen } = boundEnv();
    const bad: unknown[] = [
      "not json",
      [],
      { images: [IMAGE] },
      { mode: "chat", images: [IMAGE] },
      { mode: "single", images: [] },
      { mode: "single", images: [IMAGE, IMAGE] },
      { mode: "batch", images: Array.from({ length: MAX_IMAGES + 1 }, () => IMAGE) },
      { mode: "batch", images: [`data:image/png;base64,${IMAGE}`] },
      { mode: "batch", images: [42] },
      { mode: "batch", images: [""] },
      { mode: "batch", images: ["A".repeat(100) + "!"] },
      { mode: "batch", images: ['AAAA"}],"messages":['] },
      { mode: 1, images: [IMAGE] },
      { mode: "batch", images: IMAGE },
      { mode: "batch", images: [[IMAGE]] },
      null,
      "",
      '"mode"',
      '{"mode":"batch","images":["AAAA"]',
      '{"mode":"batch","images":["AAAA',
      `{"mode":"batch",${" ".repeat(1000)}"images":["AAAA"]}`,
      JSON.stringify({ mode: "batch", images: [IMAGE], extra: Array.from({ length: 100 }, () => "x") }),
    ];
    for (const payload of bad) {
      const res = await call("/api/ai/classify", classify(payload), env);
      expect(res.status).toBe(400);
    }
    expect(seen).toHaveLength(0);
  });

  it("sends nothing that identifies the caller", async () => {
    const { env, seen } = boundEnv();
    await call(
      "/api/ai/classify",
      classify(
        { mode: "single", images: [IMAGE] },
        {
          Authorization: "Bearer 0123456789abcdef0123456789abcdef",
          Cookie: "a=b",
          "CF-Connecting-IP": "203.0.113.1",
          "User-Agent": "browser",
        },
      ),
      env,
    );
    expect(seen[0].url).toBe("https://ai-service/v1/chat/completions");
    expect(seen[0].method).toBe("POST");
    expect([...seen[0].headers.keys()].sort()).toEqual(["accept", "content-type"]);
  });

  it("passes the service's answer through", async () => {
    const { env } = boundEnv(Response.json({ error: { code: "not_classification" } }, { status: 422 }));
    const res = await call("/api/ai/classify", classify({ mode: "single", images: [IMAGE] }), env);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: { code: "not_classification" } });
  });

  it("answers 503 with no service bound", async () => {
    const env = { ASSETS: { fetch: async () => new Response("asset") } } as unknown as Env;
    const res = await call("/api/ai/classify", classify({ mode: "single", images: [IMAGE] }), env);
    expect(res.status).toBe(503);
  });
});
