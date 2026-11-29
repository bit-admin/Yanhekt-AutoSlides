import { describe, expect, it } from 'vitest';
import { adtsFromTs, cutAdts, isDeadEnvelope } from './captionAudio';

/** One ADTS frame at 32 kHz with `body` bytes after the header. */
function frame(body: number, fill = 1): number[] {
  const length = 7 + body;
  return [0xff, 0xf1, 0x54, 0x80 | (length >> 11), (length >> 3) & 0xff, ((length & 7) << 5) | 0x1f, 0xfc, ...new Array(body).fill(fill)];
}

describe('cutAdts', () => {
  it('keeps the whole frames of a piece cut anywhere', () => {
    const frames = [...frame(20), ...frame(30), ...frame(25)];
    const piece = Uint8Array.from([9, 0xff, 0xf1, 9, 9, ...frames, ...frame(40).slice(0, 12)]);
    const cut = cutAdts(piece);
    expect(cut?.offset).toBe(5);
    expect(cut?.data.length).toBe(frames.length);
    expect(cut?.seconds).toBeCloseTo((3 * 1024) / 32000);
  });

  it('answers null for something else', () => {
    expect(cutAdts(new Uint8Array(100))).toBeNull();
  });
});

/** A 188-byte TS packet, padded with an adaptation field. */
function packet(pid: number, unitStart: boolean, payload: number[]): number[] {
  const stuffing = 184 - payload.length;
  const head = [0x47, (unitStart ? 0x40 : 0) | (pid >> 8), pid & 0xff, stuffing > 0 ? 0x30 : 0x10];
  if (stuffing === 0) return [...head, ...payload];
  const adaptation = stuffing === 1 ? [0] : [stuffing - 1, 0, ...new Array(stuffing - 2).fill(0xff)];
  return [...head, ...adaptation, ...payload];
}

const PAT = [0, 0x00, 0xb0, 13, 0, 1, 0xc1, 0, 0, 0, 1, 0xf0, 0x00, 1, 2, 3, 4];
/** Program map: H.264 on 0x100, AAC on 0x101. */
const PMT = [0, 0x02, 0xb0, 23, 0, 1, 0xc1, 0, 0, 0xe1, 0x00, 0xf0, 0, 0x1b, 0xe1, 0x00, 0xf0, 0, 0x0f, 0xe1, 0x01, 0xf0, 0, 1, 2, 3, 4];

describe('adtsFromTs', () => {
  it('takes the AAC stream out, without its PES headers', () => {
    const pes = [0, 0, 1, 0xc0, 0, 0, 0x80, 0x80, 5, 1, 2, 3, 4, 5];
    const ts = Uint8Array.from([
      ...packet(0, true, PAT),
      ...packet(0x1000, true, PMT),
      ...packet(0x100, true, [7, 7, 7]),
      ...packet(0x101, true, [...pes, 10, 11]),
      ...packet(0x101, false, [12, 13]),
    ]);
    expect([...(adtsFromTs(ts) ?? [])]).toEqual([10, 11, 12, 13]);
  });

  it('answers null without an AAC stream or for something that is not TS', () => {
    expect(adtsFromTs(Uint8Array.from(packet(0, true, PAT)))).toBeNull();
    expect(adtsFromTs(new Uint8Array(376))).toBeNull();
  });
});

describe('isDeadEnvelope', () => {
  const of = (quiet: number, loud: number) => Float32Array.from({ length: 100 }, (_, i) => (i % 2 ? loud : quiet));

  it('is about movement, not level', () => {
    expect(isDeadEnvelope(of(-50, -48))).toBe(true);
    expect(isDeadEnvelope(of(-80, -65))).toBe(true);
    expect(isDeadEnvelope(of(-55, -30))).toBe(false);
  });
});
