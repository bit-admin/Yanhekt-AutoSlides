/**
 * Same-origin `/api/ai/*` onto the builtin AI service, a Worker bound as
 * `AI_SERVICE` (wrangler `services`). The browser talks only to this host.
 * `/api/ai` becomes `/v1`, so the service sees `/v1/chat/completions` and
 * `/v1/model`.
 *
 * Only the body and its type cross over: no cookie, no Authorization (the
 * caller's Yanhekt token stays here), no client IP headers. Who may use the
 * AI is this Worker's decision; the service has no auth of its own.
 *
 * Unbound → 503.
 */
import { Hono } from "hono";
import type { Env } from "../env";
import { BODY_LIMITS, readRequestLimited, tooLarge } from "../lib/body";
import { UPSTREAM_TIMEOUTS_MS, fetchUpstream } from "../lib/upstream";

export const aiProxyRouter = new Hono<{ Bindings: Env }>();

const PREFIX = "/api/ai";

/** Placeholder host for service-binding requests; the binding ignores it. */
const SERVICE_ORIGIN = "https://ai-service";

/** Request headers the service gets; everything else stays here. */
const FORWARDED_HEADERS = ["Content-Type", "Accept"] as const;

function unbound(): Response {
  return new Response(JSON.stringify({ success: false, error: "AI service not configured" }), {
    status: 503,
    headers: { "Content-Type": "application/json" },
  });
}

/** `/api/ai/<rest>` → `${SERVICE_ORIGIN}/v1/<rest>` (query kept). */
export function serviceUrl(incoming: URL): string {
  let rest = incoming.pathname;
  if (rest === PREFIX || rest === `${PREFIX}/`) rest = "/";
  else if (rest.startsWith(`${PREFIX}/`)) rest = rest.slice(PREFIX.length);
  return `${SERVICE_ORIGIN}/v1${rest === "/" ? "" : rest}${incoming.search}`;
}

aiProxyRouter.all("/*", async (c) => {
  const service = c.env.AI_SERVICE;
  if (!service) return unbound();

  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = c.req.header(name);
    if (value) headers.set(name, value);
  }

  const method = c.req.method;
  let body: Uint8Array | undefined;
  if (method !== "GET" && method !== "HEAD") {
    const read = await readRequestLimited(c.req.raw, BODY_LIMITS.ai);
    if (read === null) return tooLarge(BODY_LIMITS.ai);
    body = read;
  }
  return fetchUpstream(
    (signal) => service.fetch(serviceUrl(new URL(c.req.url)), { method, headers, body, signal }),
    { caller: c.req.raw.signal, timeoutMs: UPSTREAM_TIMEOUTS_MS.ai },
  );
});
