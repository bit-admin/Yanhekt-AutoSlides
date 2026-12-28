/**
 * Builds the PlaybackData stream map the video player consumes (same shape as
 * the desktop app's videoProxyService.getVideoPlaybackUrls /
 * getLiveStreamUrls results).
 *
 * Recorded streams go through this origin's `/hls/`: `/hls/<path>` is
 * `https://cvideo.yanhekt.cn/<path>`, signed by the web Worker for Yanhekt's
 * anti-hotlink scheme and streamed from this origin so any HLS player can
 * play it. The URL carries nothing of the viewer (no login token).
 *
 * Live streams are unsigned and their CDN is CORS-open, so they play
 * directly from the raw m3u8.
 */
import type { LiveStream, SessionData } from "./api";

export interface VideoStream {
  type: "camera" | "screen";
  name: string;
  url: string;
  original_url: string;
  /** The relay's address, while `url` is another server's (the WebVPN edition). */
  relay_url?: string;
}

export interface PlaybackData {
  streams: Record<string, VideoStream>;
  /** Classroom mic AAC, when present. Kept out of `streams` — it is not a video. */
  audioUrl?: string;
  /** Yanhe 2.0's file for this lecture is of another date, so its slides and captions may be too. */
  otherRecordingOnYanhe2?: boolean;
}

/** Put every stream back on the relay. False when they already are. */
export function returnToRelay(streams: Record<string, VideoStream>): boolean {
  let moved = false;
  for (const stream of Object.values(streams)) {
    if (!stream.relay_url) continue;
    stream.url = stream.relay_url;
    delete stream.relay_url;
    moved = true;
  }
  return moved;
}

const MEDIA_HOST = "cvideo.yanhekt.cn";

/**
 * The `/hls/` address of a recorded playlist: the same path on this origin.
 * Anything that is not a cvideo address is returned as it is (the Worker
 * streams that host only).
 */
export function hlsPlaylistUrl(m3u8Url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(m3u8Url);
  } catch {
    return m3u8Url;
  }
  if (parsed.hostname.toLowerCase() !== MEDIA_HOST) return m3u8Url;
  return `/hls${parsed.pathname}`;
}

/** Yanhekt sometimes JSON-escapes slashes in stream URLs (`https:\/\/...`). */
function fixUrlEscaping(url: string): string {
  return url.replace(/\\\//g, "/");
}

/** Recorded sessions: main_url = camera, vga_url = screen; keys match the desktop app. */
export function getRecordedPlaybackData(session: SessionData, audioUrl?: string): PlaybackData {
  const streams: Record<string, VideoStream> = {};

  if (session.main_url) {
    const original = fixUrlEscaping(session.main_url);
    streams.main = {
      type: "camera",
      name: "Camera",
      url: hlsPlaylistUrl(original),
      original_url: original,
    };
  }

  if (session.vga_url) {
    const original = fixUrlEscaping(session.vga_url);
    streams.vga = {
      type: "screen",
      name: "Screen",
      url: hlsPlaylistUrl(original),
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
