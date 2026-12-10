/**
 * Recorded-lecture HLS under `/hls/`, signed and streamed from this origin
 * (see lib/recordedMedia.ts):
 *
 *   GET /hls/<path>.m3u8   https://cvideo.yanhekt.cn/<path>.m3u8, rewritten
 *   GET /hls/<path>        any other file there (segment, key), streamed
 *
 * e.g. `/hls/vod/2025/09/16/46531323/0/Video1/Video1.m3u8`. The path must be a
 * plain recording path (`mediaPath`), checked before any cache lookup or
 * upstream fetch; anything else under `/hls/` is a plain-text 404. Only GET.
 *
 * Of the query only three keys are read; the rest is ignored and never
 * reaches the CDN. `nocache=1` bypasses the shared VOD cache (read and write),
 * and a playlist carries it into the URLs it emits. A segment request with
 * `sid=<session id>&p=<seconds>` and the viewer's login token as
 * `Authorization: Bearer` reports that playhead in the background (watch
 * progress); without all three it is an ordinary segment request.
 *
 * Same-origin only: no CORS headers and no preflight answer, so another site's
 * page cannot read these responses.
 */
import { Hono } from "hono";
import type { Env } from "../env";
import { LOGIN_TOKEN_RE } from "../lib/yanhekt";
import {
  ForeignPlaylistEntry,
  HLS_PREFIX,
  getRawPlaylist,
  getSegment,
  isPlaylistPath,
  mediaPath,
  parseSeconds,
  parseSessionId,
  reportProgress,
  rewriteM3u8,
  upstreamUrl,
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

/** The login token on a heartbeat request, when it is one (32 hex). */
function bearerToken(header: string | undefined): string | null {
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return LOGIN_TOKEN_RE.test(token) ? token : null;
}

recordedMediaRouter.all("*", async (c) => {
  if (c.req.method !== "GET") return text("Method not allowed", 405);

  const url = new URL(c.req.url);
  const path = mediaPath(url.pathname.slice(HLS_PREFIX.length));
  if (!path) return text("Not found", 404);
  const upstream = upstreamUrl(path);
  const noCache = url.searchParams.get("nocache") === "1";
  const ctx = c.executionCtx;

  try {
    if (isPlaylistPath(path)) {
      const raw = await getRawPlaylist(upstream, ctx, noCache);
      if (raw.status !== 200) {
        return text(`Upstream playlist request failed with status ${raw.status}`, raw.status === 403 ? 403 : 502);
      }
      return text(rewriteM3u8(raw.body, upstream, noCache), 200, "application/vnd.apple.mpegurl");
    }

    const res = await getSegment(upstream, ctx, c.req.header("Range") ?? null, noCache);
    // Optional, and never fatal: a bad value just means "don't report".
    const sid = parseSessionId(url.searchParams.get("sid"));
    const seconds = parseSeconds(url.searchParams.get("p"));
    const token = sid && seconds !== null ? bearerToken(c.req.header("Authorization")) : null;
    // Only for media that reached the viewer, and in the background so the
    // segment is never held up by the heartbeat.
    if (sid && seconds !== null && token && res.status < 400) {
      ctx.waitUntil(reportProgress(sid, seconds, token));
    }
    return streamMedia(res);
  } catch (err) {
    if (err instanceof ForeignPlaylistEntry) return text(err.message, 502);
    return text(`Proxy error: ${err instanceof Error ? err.message : String(err)}`, 502);
  }
});
