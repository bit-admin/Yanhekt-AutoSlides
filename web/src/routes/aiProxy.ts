/**
 * Same-origin `POST /api/ai/chat/completions` onto the builtin AI service, a
 * Worker bound as `AI_SERVICE` (wrangler `services`), which sees it as
 * `/v1/chat/completions`. The browser talks only to this host. Nothing else
 * is offered: another path under `/api/ai` is 404, another method 405.
 *
 * Only the body and its type cross over: no cookie, no Authorization (the
 * caller's Yanhekt token stays here), no client IP headers. Who may use the
 * AI is this Worker's decision; the service has no auth of its own. The
 * service's answer, an error included, comes back as it is.
 *
 * Unbound → 503.
 */
import { Hono } from "hono";
import type { Env } from "../env";
import { BODY_LIMITS, readRequestLimited, tooLarge } from "../lib/body";
import { UPSTREAM_TIMEOUTS_MS, fetchUpstream } from "../lib/upstream";

export const aiProxyRouter = new Hono<{ Bindings: Env }>();

/** Where completions go; the binding ignores the placeholder host. */
export const SERVICE_COMPLETIONS_URL = "https://ai-service/v1/chat/completions";

/** Request headers the service gets; everything else stays here. */
const FORWARDED_HEADERS = ["Content-Type", "Accept"] as const;

function jsonError(error: string, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ success: false, error }), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

aiProxyRouter.post("/chat/completions", async (c) => {
  const service = c.env.AI_SERVICE;
  if (!service) return jsonError("AI service not configured", 503);

  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = c.req.header(name);
    if (value) headers.set(name, value);
  }

  const body = await readRequestLimited(c.req.raw, BODY_LIMITS.ai);
  if (body === null) return tooLarge(BODY_LIMITS.ai);
  return fetchUpstream(
    (signal) => service.fetch(SERVICE_COMPLETIONS_URL, { method: "POST", headers, body, signal }),
    { caller: c.req.raw.signal, timeoutMs: UPSTREAM_TIMEOUTS_MS.ai },
  );
});

aiProxyRouter.all("/chat/completions", () => jsonError("Method not allowed", 405, { Allow: "POST" }));
aiProxyRouter.all("*", () => jsonError("Not found", 404));
