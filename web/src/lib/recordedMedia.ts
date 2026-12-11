/**
 * Recorded-lecture HLS through Yanhekt's signed-URL scheme, so hls.js (or any
 * HLS player) can stream it from this origin. Cloud port of the desktop's
 * local proxy (autoslides/src/main/video/videoProxyService.ts), recorded path
 * only: live streams are unsigned and play straight from their CDN.
 *
 * Caching (Cache API, per PoP, best-effort): one shared video TOKEN (anonymous
 * mint, kept for its real lifetime), plus raw VOD m3u8 bodies and full 200
 * segment bodies keyed by upstream URL alone. Recorded content is immutable
 * and byte-identical for every viewer, so the cache is deliberately shared
 * across viewers.
 */
import { BODY_LIMITS, readTextLimited } from "./body";
import { upstreamHeaders } from "./yanhekt";
import { md5, signMediaUrl } from "./yanhektSignature";

const TOKEN_ENDPOINT = "https://cbiz.yanhekt.cn/v1/auth/video/token?id=0";
export const PROGRESS_ENDPOINT = "https://cbiz.yanhekt.cn/v1/course/session/user/progress";

/** Headers sent to cvideo.yanhekt.cn when fetching media. */
const MEDIA_HEADERS: Record<string, string> = {
  Origin: "https://www.yanhekt.cn",
  Referer: "https://www.yanhekt.cn/",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.3",
};

/** Cache API keys live under a host nobody serves, so they never collide with a real URL. */
const CACHE_ORIGIN = "https://recorded-media.cache";

/** What the route needs from the execution context. */
export interface BackgroundContext {
  waitUntil(promise: Promise<unknown>): void;
}

// ---- Request gates ---------------------------------------------------------

// Optional watch-progress params. Both are caller-supplied and reach Yanhekt,
// so they are validated as strict integers rather than passed through.
const SESSION_ID_RE = /^[0-9]{1,12}$/;
const SECONDS_RE = /^[0-9]{1,7}$/;

/** `sid=` if it is a plausible session id, else null (absent = feature off). */
export function parseSessionId(raw: string | null): string | null {
  return raw && SESSION_ID_RE.test(raw) ? raw : null;
}

/** `p=` if it is a plausible playhead in seconds, else null. */
export function parseSeconds(raw: string | null): number | null {
  if (!raw || !SECONDS_RE.test(raw)) return null;
  const seconds = Number(raw);
  return seconds > 0 ? seconds : null;
}

/**
 * Where a fetch may go: a Yanhekt host. Recorded media lives on
 * cvideo.yanhekt.cn; the check guards the redirects the CDN might answer with.
 */
export function isAllowedUpstream(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  const host = parsed.hostname.toLowerCase();
  return host === "yanhekt.cn" || host.endsWith(".yanhekt.cn");
}

// ---- Video token: Cache API + in-isolate coalescing ------------------------

const inflightToken = new Map<string, Promise<string>>();
// Moves on every rejection. A mint begun before it may finish after it, and
// must then not put its (already rejected) token back in the cache.
let tokenGeneration = 0;

/** Shared: Yanhekt mints Xvideo_Token without a login Bearer, so one entry serves every viewer. */
export const TOKEN_CACHE_URL = `${CACHE_ORIGIN}/token/anon`;

/**
 * The shared video token. `fresh` skips the cache: the retry after a CDN 403
 * must mint a new token, and the delete of the rejected one may still be on
 * its way (Cache API deletes are not instant), so reading would hand the same
 * token back.
 */
export async function getVideoToken(ctx: BackgroundContext, fresh = false): Promise<string> {
  const req = new Request(TOKEN_CACHE_URL);
  const cache = caches.default;
  // Taken before any await: a rejection during the cache read counts too.
  const generation = tokenGeneration;

  if (!fresh) {
    const cached = await cache.match(req);
    if (cached) {
      const { token } = (await cached.json()) as { token?: string };
      if (token) return token;
    }
  }

  const existing = inflightToken.get(TOKEN_CACHE_URL);
  if (existing) return existing;

  const p = (async () => {
    const res = await fetch(TOKEN_ENDPOINT, { headers: upstreamHeaders(null) });
    const data = (await res.json()) as {
      code: number | string;
      message?: string;
      data?: { token: string; expired_at?: number; now?: number };
    };
    if ((data.code !== 0 && data.code !== "0") || !data.data?.token) {
      throw new Error(`token mint failed: ${data.message ?? "unknown"} (code ${data.code})`);
    }
    const token = data.data.token;
    const now = data.data.now ?? Math.floor(Date.now() / 1000);
    const expiredAt = data.data.expired_at ?? now + 600;
    const ttl = Math.max(60, expiredAt - now - 30); // honour server expiry, 30 s safety
    // Rejected while this mint was out: use it for this request at most, never cache it.
    if (generation !== tokenGeneration) return token;
    ctx.waitUntil(
      cache.put(
        req,
        new Response(JSON.stringify({ token }), {
          headers: { "Cache-Control": `max-age=${ttl}`, "Content-Type": "application/json" },
        }),
      ),
    );
    return token;
  })().finally(() => inflightToken.delete(TOKEN_CACHE_URL));

  inflightToken.set(TOKEN_CACHE_URL, p);
  return p;
}

export function invalidateVideoToken(ctx: BackgroundContext): void {
  tokenGeneration += 1;
  inflightToken.delete(TOKEN_CACHE_URL);
  ctx.waitUntil(caches.default.delete(new Request(TOKEN_CACHE_URL)));
}

// ---- Redirects ---------------------------------------------------------------
// `isAllowedUpstream` checks only the first address; an automatic follow would
// let an allowed host send this Worker anywhere. The real chain has no
// redirect at all (cbiz and cvideo answer 200/206 directly, playlist lines are
// relative), so redirects are followed by hand, a few at most, each one
// checked like the first address.

export const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** Where a redirect may go: an allowed Yanhekt host, never from https down to http. */
export function allowedRedirect(from: string, location: string | null): string | null {
  if (!location) return null;
  let next: URL;
  try {
    next = new URL(location, from);
  } catch {
    return null;
  }
  if (new URL(from).protocol === "https:" && next.protocol !== "https:") return null;
  return isAllowedUpstream(next.href) ? next.href : null;
}

const refusedRedirect = (why: string): Response =>
  new Response(`Upstream redirect refused: ${why}`, { status: 502, headers: { "Content-Type": "text/plain" } });

async function fetchAllowedHops(url: string, headers: Record<string, string>): Promise<Response> {
  let current = url;
  for (let hop = 0; ; hop++) {
    const res = await fetch(current, { headers, redirect: "manual" });
    if (!REDIRECT_STATUSES.has(res.status)) return res;
    // Nothing of a redirect body is passed on.
    await res.body?.cancel();
    if (hop >= MAX_REDIRECTS) return refusedRedirect("too many redirects");
    const next = allowedRedirect(current, res.headers.get("Location"));
    if (!next) return refusedRedirect("not a Yanhekt address");
    current = next;
  }
}

// ---- Signed media fetch with 403 re-mint retry -------------------------------

export async function fetchSignedMedia(rawUrl: string, ctx: BackgroundContext, range: string | null): Promise<Response> {
  const maxAttempts = 3;
  let token = await getVideoToken(ctx);
  let last: Response | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) {
      // The previous attempt was a 403: mint a fresh token, then re-sign.
      invalidateVideoToken(ctx);
      token = await getVideoToken(ctx, true);
    }
    const headers: Record<string, string> = { ...MEDIA_HEADERS };
    if (range) headers.Range = range;
    const res = await fetchAllowedHops(signMediaUrl(rawUrl, token), headers);
    if (res.status !== 403) return res;
    // Only the final 403 is passed on; an earlier one is read no further.
    if (attempt < maxAttempts - 1) await res.body?.cancel().catch(() => undefined);
    last = res;
  }
  return last as Response; // exhausted: surface the final 403
}

// ---- Raw m3u8 cache ------------------------------------------------------------
// The raw upstream playlist is identical whoever asked for it (segment lines
// are relative and viewer-independent; signing happens per segment fetch), so
// it is cached by URL alone and rewritten per request. That keeps the slow
// "mint + round trip to Beijing" off all but the first open of a recording
// per PoP.

const VOD_TTL = 21600; // 6 h: recorded lectures never change once processed
/** Segments declared larger than this stream through uncached. */
export const MAX_CACHED_SEGMENT_BYTES = 64 * 1024 * 1024;

const inflightM3u8 = new Map<string, Promise<string>>();

export type PlaylistRead = { status: number; body: string };

/**
 * A playlist body as text, or null when it is longer than the playlist limit.
 * A non-200 body is never read: its status is enough.
 */
export async function readPlaylist(res: Response): Promise<PlaylistRead | null> {
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => undefined);
    return { status: res.status, body: `Upstream answered HTTP ${res.status}` };
  }
  const text = await readTextLimited(res, BODY_LIMITS.playlist);
  return text === null ? null : { status: 200, body: text };
}

const TOO_LARGE: PlaylistRead = { status: 502, body: "The upstream playlist is too large" };

export async function getRawPlaylist(rawUrl: string, ctx: BackgroundContext, noCache: boolean): Promise<PlaylistRead> {
  if (noCache) {
    return (await readPlaylist(await fetchSignedMedia(rawUrl, ctx, null))) ?? TOO_LARGE;
  }

  const key = `${CACHE_ORIGIN}/m3u8/${md5(rawUrl)}`;
  const req = new Request(key);
  const cache = caches.default;

  const cached = await cache.match(req);
  if (cached) return { status: 200, body: await cached.text() };

  // Coalesce concurrent cold fetches of one playlist within this isolate, so a
  // burst of viewers costs a single mint + upstream round trip.
  const existing = inflightM3u8.get(key);
  if (existing) return { status: 200, body: await existing };

  const p = (async () => {
    const read = (await readPlaylist(await fetchSignedMedia(rawUrl, ctx, null))) ?? TOO_LARGE;
    // Upstream failures are surfaced without caching them.
    if (read.status !== 200) throw read;
    ctx.waitUntil(
      cache.put(
        req,
        new Response(read.body, {
          headers: { "Cache-Control": `max-age=${VOD_TTL}`, "Content-Type": "application/vnd.apple.mpegurl" },
        }),
      ),
    );
    return read.body;
  })().finally(() => inflightM3u8.delete(key));

  inflightM3u8.set(key, p);
  // A cold open can outlast the player's manifest timeout. If the player gives
  // up and retries, the fetch still finishes and fills the cache in the
  // background, so the retry (and every later viewer) finds it warm.
  ctx.waitUntil(p.catch(() => {}));
  try {
    return { status: 200, body: await p };
  } catch (err) {
    if (err && typeof err === "object" && "status" in err) return err as PlaylistRead;
    throw err;
  }
}

// ---- Segment cache -------------------------------------------------------------
// Same sharing argument as the playlist: full 200 bodies keyed by upstream URL
// alone. A Range request is served from a cached full body by the Cache API
// itself (match answers 206); a ranged cold miss streams through uncached
// (put refuses partial responses).

function segmentCacheKey(rawUrl: string, range: string | null): Request {
  return new Request(`${CACHE_ORIGIN}/seg/${md5(rawUrl)}`, range ? { headers: { Range: range } } : undefined);
}

export async function getSegment(
  rawUrl: string,
  ctx: BackgroundContext,
  range: string | null,
  noCache: boolean,
): Promise<Response> {
  const cache = caches.default;

  if (!noCache) {
    const cached = await cache.match(segmentCacheKey(rawUrl, range));
    if (cached) return cached;
  }

  const res = await fetchSignedMedia(rawUrl, ctx, range);
  if (noCache || res.status !== 200 || !res.body) return res;
  // A body declared larger than any segment streams through uncached. (One
  // without a length is still cached: the CDN serves static files.)
  const length = Number(res.headers.get("Content-Length") ?? "");
  if (Number.isFinite(length) && length > MAX_CACHED_SEGMENT_BYTES) return res;

  // Stream to the viewer and the cache at once; put() finishes in the
  // background even if the viewer disconnects mid-segment.
  const [toClient, toCache] = res.body.tee();
  const cacheHeaders = new Headers({ "Cache-Control": `max-age=${VOD_TTL}` });
  for (const h of ["Content-Type", "Content-Length"]) {
    const v = res.headers.get(h);
    if (v) cacheHeaders.set(h, v);
  }
  ctx.waitUntil(cache.put(segmentCacheKey(rawUrl, null), new Response(toCache, { headers: cacheHeaders })).catch(() => {}));
  return new Response(toClient, { status: res.status, headers: res.headers });
}

// ---- Watch progress --------------------------------------------------------------
// Yanhekt keeps a per-account playhead for each recorded session and the
// official player PUTs it every 5 seconds. From the browser that would cost one
// Worker request per heartbeat (~1000 for a 90-minute lecture), but the browser
// already asks for a segment every ~20 s and a fetch inside a Worker is a
// subrequest, which is not billed as a request. So the heartbeat rides along:
// the player appends the session as `sid=` and its true playhead as `p=` to the
// segment URLs it fetches while playing (the playhead cannot be inferred here:
// hls.js fetches up to a full buffer ahead), with the viewer's login token as
// `Authorization: Bearer` on those requests only, and it is forwarded in the
// background while the segment streams. That Bearer is the one the progress
// API requires; it never appears in a media URL or a cache key.

// Collapses the burst of fragment fetches hls.js issues at one playhead on open
// into a single PUT. Per isolate and best-effort; missing costs one redundant PUT.
const lastProgress = new Map<string, number>();

export async function reportProgress(sessionId: string, seconds: number, loginToken: string): Promise<void> {
  const key = `${loginToken}:${sessionId}`;
  if (lastProgress.get(key) === seconds) return;
  // The map is a dedupe hint; unbounded growth would outlive any use.
  if (lastProgress.size > 500) lastProgress.clear();
  lastProgress.set(key, seconds);

  try {
    await fetch(PROGRESS_ENDPOINT, {
      method: "PUT",
      headers: { ...upstreamHeaders(loginToken), "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: sessionId, seconds }),
    });
  } catch {
    // A dropped heartbeat costs nothing: the next segment is ~20 s away.
  }
}

// ---- Paths ---------------------------------------------------------------------
// `/hls/<path>` streams `https://cvideo.yanhekt.cn/<path>`: the path below the
// prefix IS the recording's path on the CDN. Every recording lives under
// `/vod/` or a `/vod-<name>/` sibling (`/vod-lxx/`, `/vod-yhkt/`), so
// nothing else is fetched; the gate runs before any cache lookup or upstream
// fetch, so junk cannot ride the shared cache.

/** Where the router is mounted. */
export const HLS_PREFIX = "/hls";
export const MEDIA_ORIGIN = "https://cvideo.yanhekt.cn";
/** The only CDN folders recordings use: `/vod/` and its `/vod-<name>/` siblings. */
const ALLOWED_PREFIX_RE = /^\/vod(?:-[a-z0-9]+)?\//;
/** One path segment: URL-safe characters only, so no `%` escape (an encoded `/` or `\`) gets through. */
const SEGMENT_RE = /^[A-Za-z0-9._~!$&'()*+,;=:@-]+$/;

/**
 * The CDN path for a path under the prefix (`/vod/…`, `/vod-lxx/…`), or null when it is not
 * a plain recording path: no empty, `.` or `..` segments, no escapes, and
 * under one of the allowed prefixes.
 */
export function mediaPath(path: string): string | null {
  if (!ALLOWED_PREFIX_RE.test(path)) return null;
  const segments = path.slice(1).split("/");
  for (const segment of segments) {
    if (!SEGMENT_RE.test(segment) || segment === "." || segment === "..") return null;
  }
  return path;
}

/** Playlists are told apart from segments (and keys) by extension. */
export function isPlaylistPath(path: string): boolean {
  return path.toLowerCase().endsWith(".m3u8");
}

/** The upstream address for an allowed CDN path. */
export function upstreamUrl(path: string): string {
  return `${MEDIA_ORIGIN}${path}`;
}

// ---- m3u8 rewriting ------------------------------------------------------------------

/** A playlist line pointing somewhere this Worker does not stream. */
export class ForeignPlaylistEntry extends Error {
  constructor() {
    super("The playlist points outside the recording host");
  }
}

/** A URI line written relative to its playlist's folder (no scheme, no leading `/`). */
function isPathRelative(uri: string): boolean {
  return !/^[a-z][a-z0-9+.-]*:/i.test(uri) && !uri.startsWith("/");
}

/**
 * Point every child line (variants, segments, `#EXT-X-KEY` URIs) at this
 * origin's `/hls/`. A path-relative line already resolves under `/hls/…`
 * because the path below the prefix is the CDN path, so it is left as it is;
 * a root-relative or absolute `cvideo.yanhekt.cn` address becomes
 * `/hls/<path>`, root-relative so the same playlist works on any host this
 * Worker answers on (and behind the Vite dev proxy). Anything that resolves to
 * another host, or outside the recording paths, refuses the whole playlist
 * (`ForeignPlaylistEntry`): real recordings never do that, and a playlist with
 * holes in it would only fail later and less clearly. `nocache=1` rides into
 * every child URL. Safe to do per request: only the RAW upstream m3u8 is
 * cached.
 */
export function rewriteM3u8(content: string, baseUrl: string, noCache: boolean): string {
  const proxify = (rawUri: string): string => {
    const uri = rawUri.trim();
    const resolved = new URL(uri, baseUrl);
    if (resolved.origin !== MEDIA_ORIGIN || !mediaPath(resolved.pathname)) throw new ForeignPlaylistEntry();
    const out = isPathRelative(uri) ? uri : `${HLS_PREFIX}${resolved.pathname}`;
    if (!noCache) return out;
    return `${out}${out.includes("?") ? "&" : "?"}nocache=1`;
  };

  return content
    .split("\n")
    .map((line) => {
      if (line.startsWith("#")) {
        // Key URIs route through here too (defensive: recordings are not encrypted).
        if (line.startsWith("#EXT-X-KEY") && line.includes('URI="')) {
          return line.replace(/URI="([^"]+)"/, (_m, uri: string) => `URI="${proxify(uri)}"`);
        }
        return line;
      }
      if (line.trim() === "") return line;
      return proxify(line);
    })
    .join("\n");
}
