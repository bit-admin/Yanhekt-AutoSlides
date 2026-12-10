/**
 * Same-origin `POST /api/ai/classify` onto the builtin AI service, a Worker
 * bound as `AI_SERVICE` (wrangler `services`), which sees it as
 * `/v1/chat/completions`. The browser talks only to this host. Nothing else
 * is offered: another path under `/api/ai` is 404, another method 405.
 *
 * The browser sends only the images:
 *
 *   { "mode": "single" | "batch", "images": ["<base64 PNG>", …] }
 *
 * `single` takes exactly one image and answers `{"classification": …}`;
 * `batch` takes 1 to MAX_IMAGES and answers `{"image_N": …}`. This Worker
 * writes the chat-completions body itself (the prompt in ../lib/aiPrompt.ts,
 * fixed completion parameters), so the prompt and the parameters are not the
 * caller's to choose. The answer is the service's completion body.
 *
 * Nothing that identifies the caller crosses over: no cookie, no
 * Authorization (the caller's Yanhekt token stays here), no client IP headers.
 * Who may use the AI is this Worker's decision; the service has no auth of
 * its own. The service's answer, an error included, comes back as it is.
 *
 * Unbound → 503.
 */
import { Hono } from "hono";
import type { Env } from "../env";
import { BODY_LIMITS, readRequestLimited, tooLarge } from "../lib/body";
import { UPSTREAM_TIMEOUTS_MS, fetchUpstream } from "../lib/upstream";
import { DISTINGUISH_BATCH_PROMPT, DISTINGUISH_LIVE_PROMPT } from "../lib/aiPrompt";

export const aiProxyRouter = new Hono<{ Bindings: Env }>();

/** Where completions go; the binding ignores the placeholder host. */
export const SERVICE_COMPLETIONS_URL = "https://ai-service/v1/chat/completions";

/** Images per request (one classification batch; the service's own limit). */
export const MAX_IMAGES = 4;

/**
 * The completion parameters every classification request carries: a short
 * JSON reply, deterministic, no stream, thinking off so the token budget is
 * not spent on reasoning.
 */
export const COMPLETION_PARAMS = {
  max_tokens: 100,
  temperature: 0,
  stream: false,
  chat_template_kwargs: { enable_thinking: false },
} as const;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export type ClassifyMode = "single" | "batch";

function jsonError(error: string, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ success: false, error }), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/** The parsed request, or the reason it is refused. */
export function readClassifyRequest(raw: Uint8Array): { mode: ClassifyMode; images: string[] } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return { error: "Body must be JSON" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { error: "Body must be a JSON object" };
  const { mode, images } = parsed as { mode?: unknown; images?: unknown };
  if (mode !== "single" && mode !== "batch") return { error: 'mode must be "single" or "batch"' };
  if (!Array.isArray(images) || images.length === 0) return { error: "images must be a non-empty list" };
  if (mode === "single" && images.length !== 1) return { error: "single takes exactly one image" };
  if (images.length > MAX_IMAGES) return { error: `At most ${MAX_IMAGES} images are accepted` };
  if (!images.every((image) => typeof image === "string" && BASE64.test(image))) {
    return { error: "Each image must be base64 PNG data without a data: prefix" };
  }
  return { mode, images: images as string[] };
}

/** The chat-completions body for a classification request. */
export function classificationBody(mode: ClassifyMode, images: string[]): Record<string, unknown> {
  return {
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: mode === "single" ? DISTINGUISH_LIVE_PROMPT : DISTINGUISH_BATCH_PROMPT },
          ...images.map((image) => ({
            type: "image_url",
            image_url: { url: `data:image/png;base64,${image}`, detail: "low" },
          })),
        ],
      },
    ],
    ...COMPLETION_PARAMS,
  };
}

aiProxyRouter.post("/classify", async (c) => {
  const service = c.env.AI_SERVICE;
  if (!service) return jsonError("AI service not configured", 503);

  const raw = await readRequestLimited(c.req.raw, BODY_LIMITS.ai);
  if (raw === null) return tooLarge(BODY_LIMITS.ai);
  const request = readClassifyRequest(raw);
  if ("error" in request) return jsonError(request.error, 400);

  const body = JSON.stringify(classificationBody(request.mode, request.images));
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  return fetchUpstream(
    (signal) => service.fetch(SERVICE_COMPLETIONS_URL, { method: "POST", headers, body, signal }),
    { caller: c.req.raw.signal, timeoutMs: UPSTREAM_TIMEOUTS_MS.ai },
  );
});

aiProxyRouter.all("/classify", () => jsonError("Method not allowed", 405, { Allow: "POST" }));
aiProxyRouter.all("*", () => jsonError("Not found", 404));
