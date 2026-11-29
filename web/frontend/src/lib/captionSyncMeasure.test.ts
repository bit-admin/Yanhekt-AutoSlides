import { describe, expect, it } from 'vitest';
import { SYNC_PCM_RATE } from './captionSync';
import { measureCaptionDelay, type CaptionSyncDeps } from './captionSyncMeasure';
import type { Yanhe2TranscriptLine } from './yanhe2Transcript';

const SECONDS = 2400;
const DELAY = -12;

/** Sentences and pauses, the same every run. */
const lines: Yanhe2TranscriptLine[] = (() => {
  const out: Yanhe2TranscriptLine[] = [];
  let state = 7;
  const random = () => (state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296;
  for (let at = 20; at < SECONDS - 20; ) {
    const length = 3 + Math.floor(random() * 6);
    out.push({ begin: at, end: at + length, text: 'x' });
    at += length + (random() < 0.3 ? 2 + Math.floor(random() * 8) : 0);
  }
  return out;
})();

/** One ADTS frame (32 kHz, 32 ms) whose body says which second it is. */
function frame(second: number): number[] {
  const length = 7 + 4;
  return [0xff, 0xf1, 0x54, 0x80, length >> 3, ((length & 7) << 5) | 0x1f, 0xfc, 0, second >> 8, second & 0xff, 0];
}

const FRAMES = Math.floor((SECONDS * 32000) / 1024);
const file = Uint8Array.from(Array.from({ length: FRAMES }, (_, i) => frame(Math.floor((i * 1024) / 32000))).flat());

/** A stand-in decoder: loud wherever the lecture (on the recording's clock) is speaking. */
function decoder(speaks: boolean): CaptionSyncDeps['decode'] {
  return async (adts) => {
    const frames = Math.floor(adts.length / 11);
    const first = (adts[8] << 8) | adts[9];
    const pcm = new Int16Array(Math.floor((frames * 1024 * SYNC_PCM_RATE) / 32000));
    for (let i = 0; i < pcm.length; i++) {
      const at = first + i / SYNC_PCM_RATE - DELAY;
      const spoken = speaks && lines.some((line) => at >= line.begin && at < line.end);
      pcm[i] = (i % 2 ? 1 : -1) * (spoken ? 8000 : 20);
    }
    return pcm;
  };
}

function server(asked: string[]): CaptionSyncDeps['fetch'] {
  return async (url, init) => {
    asked.push(`${init.method ?? 'GET'} ${url}`);
    if (url.endsWith('.m3u8')) return new Response('', { status: 404 });
    if (init.method === 'HEAD') return new Response(null, { headers: { 'Content-Length': String(file.length) } });
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(new Headers(init.headers).get('Range') ?? '') ?? [];
    return new Response(file.slice(Number(from), Number(to) + 1), { status: 206 });
  };
}

const input = () => ({
  lines,
  micUrl: 'https://media.test/mic.aac',
  playlistUrl: 'https://relay.test/screen.m3u8',
  signal: new AbortController().signal,
});

describe('measureCaptionDelay', () => {
  it('measures from the mic file and leaves the stream alone', async () => {
    const asked: string[] = [];
    const outcome = await measureCaptionDelay({ fetch: server(asked), decode: decoder(true) }, input());
    expect(outcome.kind).toBe('ok');
    if (outcome.kind === 'ok') expect(Math.abs(outcome.delay - DELAY)).toBeLessThanOrEqual(1);
    expect(asked.some((line) => line.includes('relay.test'))).toBe(false);
  }, 30_000);

  it('goes to the stream when the mic is dead, and says failed when that cannot be fetched', async () => {
    const asked: string[] = [];
    const outcome = await measureCaptionDelay({ fetch: server(asked), decode: decoder(false) }, input());
    expect(outcome).toEqual({ kind: 'failed' });
    expect(asked.some((line) => line.includes('relay.test'))).toBe(true);
  }, 30_000);

  it('rejects when aborted', async () => {
    const abort = new AbortController();
    abort.abort();
    await expect(
      measureCaptionDelay({ fetch: server([]), decode: decoder(true) }, { ...input(), signal: abort.signal }),
    ).rejects.toThrow();
  });
});
