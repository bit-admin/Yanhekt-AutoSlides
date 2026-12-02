/**
 * Edge cache (the Cache API, per PoP) for GET answers that many visitors
 * share: the Index's answers and short-link metadata.
 *
 * `produce` decides whether its answer may be kept: only a 2xx with
 * `store: true` is. The cached copy carries `Cache-Control: max-age=ttl` so
 * the Cache API keeps it that long.
 */
export async function edgeCached(
  key: string,
  ctx: Pick<ExecutionContext, "waitUntil">,
  ttlSeconds: number,
  produce: () => Promise<{ res: Response; store: boolean }>,
): Promise<Response> {
  const req = new Request(key, { method: "GET" });
  const hit = await caches.default.match(req);
  if (hit) return hit;
  const { res, store } = await produce();
  if (!res.ok || !store) return res;
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", `public, max-age=${ttlSeconds}`);
  ctx.waitUntil(caches.default.put(req, out.clone()));
  return out;
}

/** A JSON answer (no CORS headers: every route is same-origin). */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
