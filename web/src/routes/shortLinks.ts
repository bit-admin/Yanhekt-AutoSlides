/**
 * Slide-share API for the `/v1` viewer (served by the frontends Worker on the
 * share hostname, which routes `/api/share/*` here) and the desktop app:
 *
 *   POST /api/share/shorten { fragment }       → { id, url }
 *   GET  /api/share/get?id=<id>                → { fragment, meta }
 *   GET  /api/share/meta?courseId&sessionId    → { ok, meta }   (long links)
 *
 * Short links live in `SHARE_KV`; lecture details come from Yanhekt, with the
 * Index standing in for an earlier term's course. Unbound (no `SHARE_KV`) →
 * `shorten` and `get` 503; `meta` needs no KV.
 */
import { Hono } from "hono";
import type { Env } from "../env";
import { readRequestLimited } from "../lib/body";
import { edgeCached, jsonResponse as json } from "../lib/edgeCache";
import { fetchLectureMeta } from "../lib/lectureMeta";
import { decodeSharePayload } from "../lib/shareLink";
import { ensureShortLink, MAX_FRAGMENT_BYTES, SHORT_ID } from "../lib/shortLinks";

const META_EDGE_TTL = 3600;

const unbound = () =>
  json({ error: "share-binding-not-configured", message: "short links are not configured on this deployment" }, 503);

async function metaForFragment(fragment: string, env: Env) {
  const payload = decodeSharePayload(fragment);
  if (!payload || (!payload.c && !payload.s)) return null;
  return fetchLectureMeta(payload.c ?? "", payload.s, env.YANHEKT_DB);
}

export const shortLinksRouter = new Hono<{ Bindings: Env }>();

shortLinksRouter.post("/shorten", async (c) => {
  const kv = c.env.SHARE_KV;
  if (!kv) return unbound();
  // The whole body is capped, not just the fragment inside it: room for the
  // longest fragment plus the JSON around it.
  const raw = await readRequestLimited(c.req.raw, MAX_FRAGMENT_BYTES * 2);
  if (!raw) return json({ error: "too-large" }, 413);
  let body: { fragment?: unknown };
  try {
    body = JSON.parse(new TextDecoder().decode(raw)) as { fragment?: unknown };
  } catch {
    return json({ error: "bad-json" }, 400);
  }
  if (!body || typeof body !== "object") return json({ error: "bad-json" }, 400);
  const fragment = body.fragment;
  if (typeof fragment !== "string" || fragment.length === 0) {
    return json({ error: "missing-fragment" }, 400);
  }
  if (new TextEncoder().encode(fragment).length > MAX_FRAGMENT_BYTES) {
    return json({ error: "too-large" }, 413);
  }
  if (!decodeSharePayload(fragment)) {
    return json({ error: "invalid-payload" }, 400);
  }
  const id = await ensureShortLink(kv, fragment);
  return json({ id, url: `${new URL(c.req.url).origin}/v1/s/${id}` });
});

shortLinksRouter.get("/get", async (c) => {
  const kv = c.env.SHARE_KV;
  if (!kv) return unbound();
  const id = (c.req.query("id") ?? "").trim();
  if (!id) return json({ error: "missing-id" }, 400);
  if (!SHORT_ID.test(id)) return json({ error: "not-found" }, 404);
  const fragment = await kv.get(id);
  if (fragment === null) return json({ error: "not-found" }, 404);
  const meta = await metaForFragment(fragment, c.env);
  return json({ fragment, meta });
});

shortLinksRouter.get("/meta", async (c) => {
  const url = new URL(c.req.url);
  const courseId = url.searchParams.get("courseId") ?? url.searchParams.get("c") ?? "";
  const sessionId = url.searchParams.get("sessionId") ?? url.searchParams.get("s") ?? "";
  if (!courseId && !sessionId) return json({ error: "missing-ids" }, 400);
  const key = new URL(`${url.origin}/api/share/meta`);
  if (courseId) key.searchParams.set("courseId", courseId);
  if (sessionId) key.searchParams.set("sessionId", sessionId);
  return edgeCached(key.toString(), c.executionCtx, META_EDGE_TTL, async () => {
    const meta = await fetchLectureMeta(courseId, sessionId || undefined, c.env.YANHEKT_DB);
    return meta ? { res: json({ ok: true, meta }), store: true } : { res: json({ error: "not-found" }, 404), store: false };
  });
});

shortLinksRouter.all("/shorten", () => json({ error: "method-not-allowed", message: "use POST" }, 405));
for (const path of ["/get", "/meta"]) {
  shortLinksRouter.all(path, () => json({ error: "method-not-allowed", message: "use GET" }, 405));
}
