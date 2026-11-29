/**
 * Pass-through proxy for the Yanhe 2.0 (aita.yanhekt.cn) API.
 *
 * aita sends no CORS headers to this site, so the SPA cannot call it
 * directly. Every `/api/yanhe2/*` request must carry the aita JWT as
 * `Authorization: Bearer`; a missing or malformed one is refused before any
 * upstream work, the same early gate as `/api/yanhekt`. Only the rows in
 * lib/yanhe2Endpoints.ts are forwarded, with the query passed on verbatim.
 *
 * The Bearer must never follow a redirect to another host, so redirects are
 * not followed and a 3xx from aita is answered as a 502. No cookie goes
 * either way. aita's `{code, message, params}` envelope (or its bare 403 for
 * a refused token) is returned untouched and read by the browser.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import type { Env } from "../env";
import { AITA_ORIGIN, YANHE2_JWT_RE, aitaHeaders } from "../lib/yanhe2";
import { yanhe2EndpointFor } from "../lib/yanhe2Endpoints";
import { UPSTREAM_TIMEOUTS_MS, fetchUpstream, isUpstreamFailure } from "../lib/upstream";

function parseJwt(authHeader: string | undefined): string | null {
  if (!authHeader?.startsWith("Bearer ")) return null;
  const jwt = authHeader.slice("Bearer ".length).trim();
  return YANHE2_JWT_RE.test(jwt) ? jwt : null;
}

export const yanhe2ProxyRouter = new Hono<{ Bindings: Env }>();

async function forward(c: Context<{ Bindings: Env }>): Promise<Response> {
  const method = c.req.method;
  const url = new URL(c.req.url);
  const upstreamPath = url.pathname.replace(/^\/api\/yanhe2/, "");

  if (!yanhe2EndpointFor(method, upstreamPath)) {
    return c.json({ success: false, error: "Not Found" }, 404);
  }

  const jwt = parseJwt(c.req.header("Authorization"));
  if (!jwt) return c.json({ success: false, error: "Invalid Yanhe 2.0 session" }, 403);

  const upstreamResponse = await fetchUpstream(
    (signal) => fetch(`${AITA_ORIGIN}${upstreamPath}${url.search}`, {
      method,
      headers: aitaHeaders(jwt),
      redirect: "manual",
      signal,
    }),
    { caller: c.req.raw.signal, timeoutMs: UPSTREAM_TIMEOUTS_MS.yanhe2 },
  );
  if (isUpstreamFailure(upstreamResponse)) return upstreamResponse;

  if (upstreamResponse.status >= 300 && upstreamResponse.status < 400) {
    await upstreamResponse.body?.cancel();
    return c.json({ success: false, error: "Yanhe 2.0 answered with a redirect" }, 502);
  }

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    headers: {
      "Content-Type": upstreamResponse.headers.get("Content-Type") ?? "application/json",
      "Cache-Control": "no-store",
    },
  });
}

yanhe2ProxyRouter.get("/*", forward);
yanhe2ProxyRouter.all("/*", (c) => c.json({ success: false, error: "Method not allowed" }, 405));
