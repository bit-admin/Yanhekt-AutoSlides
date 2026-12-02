/**
 * The Index API: `/api/index/*`, read-only over the `yanhekt-index` D1
 * database (filled by indexer/). No login: it answers the same to everyone.
 *
 *   GET /api/index/search?q=&term=                  course search
 *   GET /api/index/terms                            terms the Index offers
 *   GET /api/index/courses/{id}/sessions            a course's session ids
 *   GET /api/index/courses/{id}/yanhekt             live Yanhekt course details
 *   GET /api/index/courses/{id}/yanhekt/sessions    live session details, paged by `from`
 *
 * The web app and the Index site (its own hostname, routed to this Worker for
 * `/api/index/*` only) call the same paths. Unbound (no `YANHEKT_DB`) → 503.
 *
 * Caching: answers only change when an upload changes D1, and every upload
 * writes a new data version (`meta.data`). Edge cache keys carry that version,
 * so a cached answer is served until the next upload, then never again. The
 * version itself is re-read at most once a minute per Worker instance.
 */
import { Hono, type Context } from "hono";
import type { Env } from "../env";
import type { IndexDb } from "../lib/courseIndex/d1";
import { courseSessions, search } from "../lib/courseIndex/search";
import { cacheKey, isParamError, parseSearchParams, TERM_KEY } from "../lib/courseIndex/searchParams";
import { courseDetails, failureStatus, hasUnavailable, isFailure, sessionDetails } from "../lib/courseIndex/yanhekt";
import { edgeCached, jsonResponse as json } from "../lib/edgeCache";

/** Edge: until the next upload (keys change then); a week bounds orphaned entries. */
const EDGE_TTL = 7 * 24 * 3600;
const BROWSER_TTL = 300;
const VERSION_TTL_MS = 60_000;
/** Yanhekt details: the course for 6 hours, sessions for 30 minutes (a recording appears some hours after a lecture). */
const COURSE_EDGE_TTL = 6 * 3600;
const SESSIONS_EDGE_TTL = 30 * 60;

let version: { value: string; at: number } | null = null;

/** The current data version (`meta.data`), cached in this instance for a minute. */
export async function dataVersion(db: IndexDb, now = Date.now()): Promise<string> {
  if (version && now - version.at < VERSION_TTL_MS) return version.value;
  const row = await db.prepare("SELECT value FROM meta WHERE key = 'data'").first<{ value: string }>();
  version = { value: row?.value ?? "0", at: now };
  return version.value;
}

/** Test hook. */
export function forgetDataVersion(): void {
  version = null;
}

/** `GET /api/index/terms`: the `INDEX_TERMS` variable (newest first) and the last upload time (the data version). No D1 query of its own. */
export function termList(env: Pick<Env, "INDEX_TERMS">, version: string): { updatedAt: number | null; terms: string[] } {
  const terms = [...new Set((env.INDEX_TERMS ?? "").split(",").map((t) => t.trim()))]
    .filter((t) => TERM_KEY.test(t))
    .sort()
    .reverse();
  const updated = Number(version);
  return { updatedAt: Number.isFinite(updated) && updated > 0 ? updated : null, terms };
}

type C = Context<{ Bindings: Env }>;

const internal = () => json({ error: "internal", message: "the index is unavailable; try again later" }, 500);
const unbound = () =>
  json({ error: "index-binding-not-configured", message: "the Index is not configured on this deployment" }, 503);
const badId = () => json({ error: "bad-param", message: "the course id must be a number", param: "id" }, 400);

/** The browser keeps a 2xx for a few minutes; the edge copy lives longer. */
function forBrowser(res: Response): Response {
  if (!res.ok) return res;
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", `public, max-age=${BROWSER_TTL}`);
  return out;
}

/** An answer keyed by the data version; a thrown error is a 500, never cached. */
async function answer(c: C, db: IndexDb, key: (version: string) => string, produce: () => Promise<Response>): Promise<Response> {
  try {
    const v = await dataVersion(db);
    const res = await edgeCached(key(v), c.executionCtx, EDGE_TTL, async () => {
      try {
        return { res: await produce(), store: true };
      } catch (err) {
        console.error("[index]", err instanceof Error ? err.message : err);
        return { res: internal(), store: false };
      }
    });
    return forBrowser(res);
  } catch (err) {
    console.error("[index] data version", err instanceof Error ? err.message : err);
    return internal();
  }
}

export const courseIndexRouter = new Hono<{ Bindings: Env }>();

courseIndexRouter.get("/terms", async (c) => {
  let v = "0";
  if (c.env.YANHEKT_DB) {
    try {
      v = await dataVersion(c.env.YANHEKT_DB);
    } catch {
      /* the list itself needs no D1 */
    }
  }
  return forBrowser(json(termList(c.env, v)));
});

courseIndexRouter.get("/search", async (c) => {
  const url = new URL(c.req.url);
  const parsed = parseSearchParams(url.searchParams);
  if (isParamError(parsed)) return json(parsed, 400);
  // A term outside INDEX_TERMS is refused before D1 (not even the data version is read).
  if (parsed.term !== null && !termList(c.env, "0").terms.includes(parsed.term)) {
    return json({ error: "term-not-indexed", message: `term ${parsed.term} is not in the index; see /api/index/terms`, param: "term" }, 400);
  }
  const db = c.env.YANHEKT_DB;
  if (!db) return unbound();
  return answer(c, db, (v) => cacheKey(url.origin, parsed, v), async () => json(await search(db, parsed)));
});

courseIndexRouter.get("/courses/:id/sessions", async (c) => {
  const raw = c.req.param("id");
  if (!/^\d{1,12}$/.test(raw)) return badId();
  const db = c.env.YANHEKT_DB;
  if (!db) return unbound();
  const id = Number(raw);
  const origin = new URL(c.req.url).origin;
  return answer(c, db, (v) => `${origin}/api/index/courses/${id}/sessions?v=${encodeURIComponent(v)}`, async () => {
    const found = await courseSessions(db, id);
    return found ? json(found) : json({ error: "not-found", message: `no course ${id} in the index` }, 404);
  });
});

courseIndexRouter.get("/courses/:id/yanhekt", async (c) => {
  const raw = c.req.param("id");
  if (!/^\d{1,12}$/.test(raw)) return badId();
  const db = c.env.YANHEKT_DB;
  if (!db) return unbound();
  const id = Number(raw);
  const origin = new URL(c.req.url).origin;
  try {
    const res = await edgeCached(`${origin}/api/index/courses/${id}/yanhekt`, c.executionCtx, COURSE_EDGE_TTL, async () => {
      const r = await courseDetails(db, id);
      return isFailure(r) ? { res: json(r, failureStatus(r)), store: false } : { res: json({ course: r }), store: true };
    });
    return forBrowser(res);
  } catch (err) {
    console.error("[index] yanhekt", err instanceof Error ? err.message : err);
    return internal();
  }
});

courseIndexRouter.get("/courses/:id/yanhekt/sessions", async (c) => {
  const raw = c.req.param("id");
  if (!/^\d{1,12}$/.test(raw)) return badId();
  const fromRaw = c.req.query("from") ?? "0";
  if (!/^\d{1,4}$/.test(fromRaw)) {
    return json({ error: "bad-param", message: "from must be a whole number", param: "from" }, 400);
  }
  const db = c.env.YANHEKT_DB;
  if (!db) return unbound();
  const id = Number(raw);
  const from = Number(fromRaw);
  const origin = new URL(c.req.url).origin;
  try {
    const v = await dataVersion(db);
    const key = `${origin}/api/index/courses/${id}/yanhekt/sessions?from=${from}&v=${encodeURIComponent(v)}`;
    const res = await edgeCached(key, c.executionCtx, SESSIONS_EDGE_TTL, async () => {
      const r = await sessionDetails(db, id, from);
      return isFailure(r) ? { res: json(r, failureStatus(r)), store: false } : { res: json(r), store: !hasUnavailable(r) };
    });
    return forBrowser(res);
  } catch (err) {
    console.error("[index] yanhekt", err instanceof Error ? err.message : err);
    return internal();
  }
});

// A known path with another method: 405 (unknown paths fall through to the app's JSON 404).
for (const path of ["/terms", "/search", "/courses/:id/sessions", "/courses/:id/yanhekt", "/courses/:id/yanhekt/sessions"]) {
  courseIndexRouter.all(path, () => json({ error: "method-not-allowed", message: "use GET" }, 405));
}
