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
 * A batch of images is about 1 MB of base64, and decoding, parsing and
 * re-encoding that takes more CPU than the 10 ms a request has on Workers
 * Free. So the images are never decoded: the body is cut at its quotes and the
 * image bytes are copied as they are into the body for the service.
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

export type ClassifyMode = "single" | "batch";

function jsonError(error: string, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ success: false, error }), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
/** Far more than a request has: two keys, a mode and MAX_IMAGES images. */
const MAX_STRINGS = 32;
/** Between two strings there is only JSON punctuation. */
const MAX_GAP_BYTES = 256;
const EDGE_BYTES = 64;

const BASE64_START = /^[A-Za-z0-9+/]+={0,2}$/;
const BASE64_END = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Whether an image starts and ends as bare base64 (so no `data:` prefix). The
 * service checks the rest; here it holds no quote and no backslash, so it
 * cannot end the JSON string it is copied into.
 */
function looksLikeBase64(image: Uint8Array): boolean {
  const text = new TextDecoder();
  if (image.length <= EDGE_BYTES) return BASE64_START.test(text.decode(image));
  return (
    BASE64_START.test(text.decode(image.subarray(0, EDGE_BYTES))) &&
    BASE64_END.test(text.decode(image.subarray(-EDGE_BYTES)))
  );
}

/**
 * The JSON of `raw` with every string replaced by its number, and the strings
 * as views on `raw`. Null when it cannot be a classify request; a backslash is
 * one such case (neither base64 nor the field names need escapes), which is
 * what makes every quote a string's start or end.
 */
function cutStrings(raw: Uint8Array): { outline: string; strings: Uint8Array[] } | null {
  if (raw.includes(BACKSLASH)) return null;
  const text = new TextDecoder();
  const strings: Uint8Array[] = [];
  let outline = "";
  let at = 0;
  for (;;) {
    const open = raw.indexOf(QUOTE, at);
    const end = open === -1 ? raw.length : open;
    if (end - at > MAX_GAP_BYTES) return null;
    outline += text.decode(raw.subarray(at, end));
    if (open === -1) return { outline, strings };
    const close = raw.indexOf(QUOTE, open + 1);
    if (close === -1 || strings.length === MAX_STRINGS) return null;
    outline += `"${strings.length}"`;
    strings.push(raw.subarray(open + 1, close));
    at = close + 1;
  }
}

/** The request, its images as views on `raw`, or the reason it is refused. */
export function readClassifyRequest(raw: Uint8Array): { mode: ClassifyMode; images: Uint8Array[] } | { error: string } {
  const cut = cutStrings(raw);
  if (!cut) return { error: "Body must be JSON" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(cut.outline);
  } catch {
    return { error: "Body must be JSON" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { error: "Body must be a JSON object" };

  /** The text of a short string; "" for a long one, which is no name we know. */
  const name = (index: string) => {
    const bytes = cut.strings[Number(index)];
    return bytes.length <= EDGE_BYTES ? new TextDecoder().decode(bytes) : "";
  };
  const fields = new Map(Object.entries(parsed).map(([key, value]) => [name(key), value as unknown]));
  const modeIndex = fields.get("mode");
  const mode = typeof modeIndex === "string" ? name(modeIndex) : undefined;
  const list = fields.get("images");

  if (mode !== "single" && mode !== "batch") return { error: 'mode must be "single" or "batch"' };
  if (!Array.isArray(list) || list.length === 0) return { error: "images must be a non-empty list" };
  if (mode === "single" && list.length !== 1) return { error: "single takes exactly one image" };
  if (list.length > MAX_IMAGES) return { error: `At most ${MAX_IMAGES} images are accepted` };
  const images: Uint8Array[] = [];
  for (const index of list as unknown[]) {
    const image = typeof index === "string" ? cut.strings[Number(index)] : undefined;
    if (!image || !looksLikeBase64(image)) return { error: "Each image must be base64 PNG data without a data: prefix" };
    images.push(image);
  }
  return { mode, images };
}

/** The chat-completions body for a classification request. */
function classificationBody(mode: ClassifyMode, images: string[]): Record<string, unknown> {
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

/** Stands for an image while the body around it is written; in no prompt. */
const IMAGE_SLOT = "<image bytes>";

/** The same body as JSON bytes, the image bytes copied in undecoded. */
export function classificationBytes(mode: ClassifyMode, images: Uint8Array[]): Uint8Array {
  const encoder = new TextEncoder();
  const around = JSON.stringify(classificationBody(mode, images.map(() => IMAGE_SLOT)))
    .split(IMAGE_SLOT)
    .map((part) => encoder.encode(part));
  const parts = around.flatMap((part, i) => (i < images.length ? [part, images[i]] : [part]));
  const out = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.byteLength;
  }
  return out;
}

aiProxyRouter.post("/classify", async (c) => {
  const service = c.env.AI_SERVICE;
  if (!service) return jsonError("AI service not configured", 503);

  const raw = await readRequestLimited(c.req.raw, BODY_LIMITS.ai);
  if (raw === null) return tooLarge(BODY_LIMITS.ai);
  const request = readClassifyRequest(raw);
  if ("error" in request) return jsonError(request.error, 400);

  const body = classificationBytes(request.mode, request.images);
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  return fetchUpstream(
    (signal) => service.fetch(SERVICE_COMPLETIONS_URL, { method: "POST", headers, body, signal }),
    { caller: c.req.raw.signal, timeoutMs: UPSTREAM_TIMEOUTS_MS.ai },
  );
});

aiProxyRouter.all("/classify", () => jsonError("Method not allowed", 405, { Allow: "POST" }));
aiProxyRouter.all("*", () => jsonError("Not found", 404));
