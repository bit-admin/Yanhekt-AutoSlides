/**
 * Builds the PlaybackData stream map the video player consumes (same shape as
 * the desktop app's videoProxyService.getVideoPlaybackUrls /
 * getLiveStreamUrls results).
 *
 * Recorded streams go through a relay that signs Yanhekt's anti-hotlink
 * scheme and rewrites the playlist so any HLS player can stream it. Empty
 * `configStore.relayEndpoint` (the default) is this origin's own
 * `/hls/playlist.m3u8`, which the web Worker answers itself. A custom endpoint
 * (another deployment, or a local `wrangler dev`) always wins. The generated URL
 * embeds the login token — treat it as a secret (never log it or surface it in
 * shareable UI; use original_url for that).
 *
 * Live streams are unsigned and their CDN is CORS-open, so they play
 * directly from the raw m3u8.
 */
import type { LiveStream, SessionData } from "./api";
import { configStore } from "../stores/configStore";

export interface VideoStream {
  type: "camera" | "screen";
  name: string;
  url: string;
  original_url: string;
}

export interface PlaybackData {
  streams: Record<string, VideoStream>;
  /** Classroom mic AAC, when present. Kept out of `streams` — it is not a video. */
  audioUrl?: string;
}

/** Origin to prefix relay paths with (no trailing slash), or "" for this origin. */
export function getRelayBase(): string {
  return (configStore.relayEndpoint || "").trim().replace(/\/+$/, "");
}

/**
 * `reportSessionId` opts this stream into watch-progress reporting: the relay
 * carries `sid` into every segment URL it emits, and each segment request then
 * PUTs the playhead the player appended as `p=`. Omitting it is the off switch
 * — an older relay simply ignores the param, so nothing breaks either way.
 */
function relayPlaylistUrl(m3u8Url: string, loginToken: string, reportSessionId?: string): string {
  const sid = reportSessionId ? `&sid=${encodeURIComponent(reportSessionId)}` : "";
  const query = `/hls/playlist.m3u8?u=${encodeURIComponent(m3u8Url)}&t=${encodeURIComponent(loginToken)}${sid}`;
  const base = getRelayBase();
  return base ? `${base}${query}` : query;
}

/** Yanhekt sometimes JSON-escapes slashes in stream URLs (`https:\/\/...`). */
function fixUrlEscaping(url: string): string {
  return url.replace(/\\\//g, "/");
}

/** Recorded sessions: main_url = camera, vga_url = screen; keys match the desktop app. */
export function getRecordedPlaybackData(
  session: SessionData,
  loginToken: string,
  audioUrl?: string,
  reportSessionId?: string,
): PlaybackData {
  const streams: Record<string, VideoStream> = {};

  if (session.main_url) {
    const original = fixUrlEscaping(session.main_url);
    streams.main = {
      type: "camera",
      name: "Camera",
      url: relayPlaylistUrl(original, loginToken, reportSessionId),
      original_url: original,
    };
  }

  if (session.vga_url) {
    const original = fixUrlEscaping(session.vga_url);
    streams.vga = {
      type: "screen",
      name: "Screen",
      url: relayPlaylistUrl(original, loginToken, reportSessionId),
      original_url: original,
    };
  }

  return { streams, audioUrl: audioUrl || undefined };
}

/** Live streams: target = camera, target_vga = screen; played directly. */
export function getLivePlaybackData(stream: Pick<LiveStream, "target" | "target_vga">): PlaybackData {
  const streams: Record<string, VideoStream> = {};

  if (stream.target) {
    const original = fixUrlEscaping(stream.target);
    streams.camera = {
      type: "camera",
      name: "Camera",
      url: original,
      original_url: original,
    };
  }

  if (stream.target_vga) {
    const original = fixUrlEscaping(stream.target_vga);
    streams.screen = {
      type: "screen",
      name: "Screen",
      url: original,
      original_url: original,
    };
  }

  return { streams };
}
