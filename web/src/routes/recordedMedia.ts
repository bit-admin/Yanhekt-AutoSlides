/**
 * Recorded-lecture HLS under `/hls/`, signed and streamed from this origin
 * (see lib/recordedMedia.ts):
 *
 *   GET /hls/playlist.m3u8?u=<m3u8>&t=<token>   a rewritten playlist
 *   GET /hls/segment?u=<url>&t=<token>          a segment (or key), streamed
 *
 * Any other path under `/hls/` is a plain-text 404. Both accept `&nocache=1`
 * to bypass the shared VOD cache (read and write); the playlist carries it
 * into the URLs it emits. Optional `&sid=` opts into watch progress: the
 * playlist carries it into every segment URL, and a segment request with
 * `&p=<seconds>` then reports that playhead in the background.
 *
 * `t=` must be a well-formed login token (32 hex) and `u=` a Yanhekt address,
 * checked before any cache lookup or upstream fetch, so junk cannot ride the
 * shared cache. The token check is a format check only: `t=` is not sent to
 * the CDN and does not mint the video token. Generated URLs embed it, so treat
 * them as secrets.
 *
 * Same-origin only: no CORS headers and no preflight answer, so another site's
 * page cannot read these responses.
 */
import { Hono } from "hono";
import type { Env } from "../env";
import { LOGIN_TOKEN_RE } from "../lib/yanhekt";
import {
  getRawPlaylist,
  HLS_PREFIX,
  PLAYLIST_PATH,
  SEGMENT_PATH,
  getSegment,
  isAllowedUpstream,
  parseSeconds,
  parseSessionId,
  reportProgress,
  rewriteM3u8,
} from "../lib/recordedMedia";

export const recordedMediaRouter = new Hono<{ Bindings: Env }>();

function text(body: string, status: number, type = "text/plain; charset=utf-8"): Response {
  return new Response(body, { status, headers: { "Content-Type": type } });
}

function streamMedia(res: Response): Response {
  const headers = new Headers();
  for (const h of ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"]) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  if (!headers.has("Accept-Ranges")) headers.set("Accept-Ranges", "bytes");
  return new Response(res.body, { status: res.status, headers });
}

for (const path of [PLAYLIST_PATH, SEGMENT_PATH] as const) {
  recordedMediaRouter.all(path, async (c) => {
    if (c.req.method !== "GET") return text("Method not allowed", 405);

    const url = new URL(c.req.url);
    const u = url.searchParams.get("u");
    const t = url.searchParams.get("t");
    if (!u || !t) return text("Missing required params: u (media url) and t (login token)", 400);
    if (!LOGIN_TOKEN_RE.test(t)) return text("Invalid login token", 403);
    if (!isAllowedUpstream(u)) return text("Upstream host not allowed", 403);
    const noCache = url.searchParams.get("nocache") === "1";
    // Optional, and never fatal: a bad value just means "don't report".
    const sid = parseSessionId(url.searchParams.get("sid"));
    const ctx = c.executionCtx;

    try {
      if (path === PLAYLIST_PATH) {
        const raw = await getRawPlaylist(u, ctx, noCache);
        if (raw.status !== 200) {
          return text(`Upstream playlist request failed with status ${raw.status}`, raw.status === 403 ? 403 : 502);
        }
        return text(rewriteM3u8(raw.body, u, t, noCache, sid), 200, "application/vnd.apple.mpegurl");
      }

      const res = await getSegment(u, ctx, c.req.header("Range") ?? null, noCache);
      const seconds = parseSeconds(url.searchParams.get("p"));
      // Only for media that reached the viewer, and in the background so the
      // segment is never held up by the heartbeat.
      if (sid && seconds !== null && res.status < 400) {
        ctx.waitUntil(reportProgress(sid, seconds, t));
      }
      return streamMedia(res);
    } catch (err) {
      return text(`Proxy error: ${err instanceof Error ? err.message : String(err)}`, 502);
    }
  });
}

// Anything else under the prefix: a plain 404, never the SPA shell.
recordedMediaRouter.all("*", () => text(`Not found: ${HLS_PREFIX}${PLAYLIST_PATH} and ${HLS_PREFIX}${SEGMENT_PATH} only`, 404));
