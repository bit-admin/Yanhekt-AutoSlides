/**
 * One lecture's caption delay, measured in the browser: the audio is fetched a
 * few five-minute windows at a time and fitted to the transcript
 * (`captionSync.ts`).
 *
 * The classroom mic file first. The browser reads it straight from Yanhekt's
 * media host (unsigned, CORS `*`, byte ranges), about 5 MB a window and not
 * through any relay. Its bytes run at a steady rate, so a byte position is a
 * time: checked on three lectures against the screen recording, 0.0 to 1.2 s
 * apart over 2.5 hours.
 *
 * The screen recording only when the mic file cannot be used (absent,
 * unreadable, or a dead microphone): its segments come through the relay and a
 * window is 30–60 MB. A live mic that gives no clear answer is the answer —
 * the screen recording heard the same room.
 */
import {
  SYNC_PCM_RATE,
  SYNC_WINDOW_SECONDS,
  fitSyncWindow,
  judgeCaptionSync,
  loudnessEnvelope,
  parseHlsSegments,
  pickSyncWindows,
  type HlsSegment,
  type SyncWindowFit,
} from "./captionSync";
import { adtsFromTs, cutAdts, isDeadEnvelope } from "./captionAudio";
import type { Yanhe2TranscriptLine } from "./yanhe2Transcript";

/** Segments in flight at once; the player shares the same connection. */
const CONCURRENCY = 4;
const ATTEMPTS = 3;
/** Enough of the file's start to know its byte rate. */
const HEAD_BYTES = 256 * 1024;

export interface CaptionSyncDeps {
  /** `fetch`, without credentials. */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** ADTS → 16-bit mono PCM at `SYNC_PCM_RATE`; rejects on what it cannot read. */
  decode: (adts: Uint8Array) => Promise<Int16Array>;
}

export interface CaptionSyncInput {
  lines: Yanhe2TranscriptLine[];
  /** The classroom mic AAC, or null. */
  micUrl: string | null;
  /** The screen recording's relay playlist (else the camera's), or null. Absolute. */
  playlistUrl: string | null;
  signal: AbortSignal;
  /** 0–1 of the work expected to be needed. */
  onProgress?: (fraction: number) => void;
}

export type CaptionSyncOutcome =
  /** Hold every line back by `delay` seconds (negative brings them forward). */
  | { kind: "ok"; delay: number }
  /** The audio was heard and does not say. */
  | { kind: "unknown" }
  /** The audio could not be fetched; nothing is known. */
  | { kind: "failed" };

/** The source cannot be used at all; try the next. */
class Unusable extends Error {}

async function request(deps: CaptionSyncDeps, url: string, init: RequestInit, signal: AbortSignal): Promise<Response> {
  let last: unknown = new Error("no answer");
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    signal.throwIfAborted();
    try {
      const response = await deps.fetch(url, { ...init, signal });
      if (response.ok) return response;
      await response.body?.cancel();
      last = new Error(`HTTP ${response.status}`);
      // A refusal will not change on a second try.
      if (response.status >= 400 && response.status < 500 && response.status !== 429) break;
    } catch (error) {
      last = error;
    }
  }
  signal.throwIfAborted();
  throw last;
}

/** A byte range of the mic file. A server that would send the whole file is refused. */
async function range(deps: CaptionSyncDeps, url: string, from: number, to: number, signal: AbortSignal): Promise<Uint8Array> {
  const response = await request(deps, url, { headers: { Range: `bytes=${from}-${to}` } }, signal);
  if (response.status !== 206) {
    await response.body?.cancel();
    throw new Unusable("no byte ranges");
  }
  return new Uint8Array(await response.arrayBuffer());
}

/** Fit up to three windows, stopping once two agree. */
async function fitWindows(
  lines: Yanhe2TranscriptLine[],
  duration: number,
  hear: (start: number, index: number, count: number) => Promise<SyncWindowFit | null>,
): Promise<number | null> {
  const starts = pickSyncWindows(lines, duration);
  const fits: SyncWindowFit[] = [];
  for (let index = 0; index < starts.length; index++) {
    // Two are expected to be enough; a third is only for when they disagree.
    const fit = await hear(starts[index], index, Math.max(Math.min(2, starts.length), index + 1));
    if (fit) fits.push(fit);
    if (fits.length >= 2 && judgeCaptionSync(fits) !== null) break;
  }
  return judgeCaptionSync(fits);
}

/** Null delay = heard and unclear. Throws `Unusable` for a dead microphone. */
async function listenToMic(deps: CaptionSyncDeps, input: CaptionSyncInput, url: string): Promise<number | null> {
  const { lines, signal } = input;
  // `Content-Length` of a HEAD is readable across origins; `Content-Range` is not.
  const head = await request(deps, url, { method: "HEAD" }, signal);
  const size = Number(head.headers.get("Content-Length"));
  if (!Number.isFinite(size) || size <= HEAD_BYTES) throw new Unusable("no size");
  const first = cutAdts(await range(deps, url, 0, HEAD_BYTES - 1, signal));
  if (!first) throw new Unusable("not AAC");
  const bytesPerSecond = first.data.length / first.seconds;

  let heardSpeech = false;
  const delay = await fitWindows(lines, size / bytesPerSecond, async (start, index, count) => {
    const from = Math.floor(start * bytesPerSecond);
    const to = Math.min(size, Math.ceil((start + SYNC_WINDOW_SECONDS) * bytesPerSecond)) - 1;
    const piece = cutAdts(await range(deps, url, from, to, signal));
    if (!piece) throw new Unusable("not AAC");
    const pcm = await deps.decode(piece.data);
    const envelope = loudnessEnvelope(pcm);
    input.onProgress?.((index + 1) / count);
    if (isDeadEnvelope(envelope)) return null;
    heardSpeech = true;
    return fitSyncWindow(lines, (from + piece.offset) / bytesPerSecond, envelope);
  });
  if (!heardSpeech) throw new Unusable("silent microphone");
  return delay;
}

async function listenToStream(deps: CaptionSyncDeps, input: CaptionSyncInput, playlistUrl: string): Promise<number | null> {
  const { lines, signal } = input;
  const playlist = await (await request(deps, playlistUrl, {}, signal)).text();
  const segments = parseHlsSegments(playlist);
  const last = segments[segments.length - 1];
  if (!last) throw new Unusable("empty playlist");

  return fitWindows(lines, last.start + last.duration, async (start, index, count) => {
    const chosen: HlsSegment[] = segments.filter(
      (segment) => segment.start + segment.duration > start && segment.start < start + SYNC_WINDOW_SECONDS,
    );
    if (chosen.length === 0) return null;
    // Only the audio is kept of each segment: the video is most of its bytes.
    const parts = new Array<Uint8Array>(chosen.length);
    let next = 0;
    let done = 0;
    const worker = async () => {
      while (next < chosen.length) {
        const at = next++;
        try {
          const response = await request(deps, new URL(chosen[at].uri, playlistUrl).href, {}, signal);
          const audio = adtsFromTs(new Uint8Array(await response.arrayBuffer()));
          if (!audio) throw new Unusable("no AAC in the segment");
          parts[at] = audio;
        } catch (error) {
          // The window is lost: the other workers fetch nothing more.
          next = chosen.length;
          throw error;
        }
        done++;
        input.onProgress?.((index + done / chosen.length) / count);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, chosen.length) }, worker));
    const joined = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
    parts.reduce((at, part) => (joined.set(part, at), at + part.length), 0);
    return fitSyncWindow(lines, chosen[0].start, loudnessEnvelope(await deps.decode(joined)));
  });
}

/** Rejects only when `signal` is aborted. */
export async function measureCaptionDelay(deps: CaptionSyncDeps, input: CaptionSyncInput): Promise<CaptionSyncOutcome> {
  const answer = (delay: number | null): CaptionSyncOutcome =>
    delay === null ? { kind: "unknown" } : { kind: "ok", delay };
  const { micUrl, playlistUrl, signal } = input;
  if (micUrl) {
    try {
      return answer(await listenToMic(deps, input, micUrl));
    } catch {
      signal.throwIfAborted();
    }
  }
  if (!playlistUrl) return { kind: "failed" };
  input.onProgress?.(0);
  try {
    return answer(await listenToStream(deps, input, playlistUrl));
  } catch {
    signal.throwIfAborted();
    return { kind: "failed" };
  }
}

/** `deps.decode` on the browser's own decoder, resampled while decoding. */
export async function decodeWithWebAudio(adts: Uint8Array): Promise<Int16Array> {
  const context = new OfflineAudioContext(1, 1, SYNC_PCM_RATE);
  // A copy: `decodeAudioData` takes the buffer away from its owner.
  const buffer = await context.decodeAudioData(adts.slice().buffer);
  const pcm = new Int16Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < samples.length; i++) {
      pcm[i] += (Math.max(-1, Math.min(1, samples[i])) * 32767) / buffer.numberOfChannels;
    }
  }
  return pcm;
}
