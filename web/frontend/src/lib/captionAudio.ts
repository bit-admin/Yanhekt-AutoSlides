/**
 * The audio side of caption sync, without a decoder: cutting a piece of the
 * classroom mic's AAC file into whole frames, and taking the AAC out of the
 * screen recording's MPEG-TS segments. Both give ADTS, which the browser's
 * `decodeAudioData` reads; it does not read MPEG-TS itself. Pure.
 */

const SAMPLE_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
const SAMPLES_PER_FRAME = 1024;

/** The ADTS frame starting at `at`, or null when none does. */
function frameAt(bytes: Uint8Array, at: number): { length: number; rate: number } | null {
  if (at + 7 > bytes.length || bytes[at] !== 0xff || (bytes[at + 1] & 0xf6) !== 0xf0) return null;
  const rate = SAMPLE_RATES[(bytes[at + 2] >> 2) & 15];
  const length = ((bytes[at + 3] & 3) << 11) | (bytes[at + 4] << 3) | (bytes[at + 5] >> 5);
  return rate && length > 7 ? { length, rate } : null;
}

export interface AdtsCut {
  /** Whole frames only. */
  data: Uint8Array;
  /** Where `data` starts in what was given. */
  offset: number;
  /** Seconds of sound in `data`. */
  seconds: number;
}

/**
 * The whole frames in a piece cut anywhere out of an ADTS file. The start is
 * taken only where three frames follow one another, since the two sync bytes
 * also turn up inside a frame. Null when there are none.
 */
export function cutAdts(bytes: Uint8Array): AdtsCut | null {
  let start = -1;
  for (let at = 0; at + 7 <= bytes.length && start < 0; at++) {
    let next = at;
    let count = 0;
    for (; count < 3; count++) {
      const frame = frameAt(bytes, next);
      if (!frame) break;
      next += frame.length;
    }
    if (count === 3) start = at;
  }
  if (start < 0) return null;
  let end = start;
  let seconds = 0;
  for (let frame = frameAt(bytes, end); frame && end + frame.length <= bytes.length; frame = frameAt(bytes, end)) {
    end += frame.length;
    seconds += SAMPLES_PER_FRAME / frame.rate;
  }
  return seconds > 0 ? { data: bytes.subarray(start, end), offset: start, seconds } : null;
}

const TS_PACKET = 188;
const TS_SYNC = 0x47;
/** PMT stream type of AAC in ADTS. */
const STREAM_TYPE_ADTS = 0x0f;

/** Where a TS packet's payload starts, or -1 when it has none. */
function payloadStart(ts: Uint8Array, at: number): number {
  const control = (ts[at + 3] >> 4) & 3;
  if (control === 0 || control === 2) return -1;
  const start = control === 3 ? at + 5 + ts[at + 4] : at + 4;
  return start < at + TS_PACKET ? start : -1;
}

/**
 * The AAC (ADTS) audio inside an MPEG-TS stream: the first AAC stream the
 * program table names, its PES headers removed. Segments of one stream may be
 * given joined end to end. Null when there is no AAC.
 */
export function adtsFromTs(ts: Uint8Array): Uint8Array | null {
  let pmtPid = -1;
  let audioPid = -1;
  const parts: Uint8Array[] = [];
  let total = 0;
  for (let at = 0; at + TS_PACKET <= ts.length; at += TS_PACKET) {
    if (ts[at] !== TS_SYNC) return null;
    const pid = ((ts[at + 1] & 0x1f) << 8) | ts[at + 2];
    const unitStart = (ts[at + 1] & 0x40) !== 0;
    let from = payloadStart(ts, at);
    if (from < 0) continue;
    const end = at + TS_PACKET;

    if (pid === 0 && unitStart && pmtPid < 0) {
      // PAT: past the pointer field and the 8-byte header, (program, PID) pairs.
      const table = from + 1 + ts[from];
      const sectionEnd = Math.min(end, table + 3 + (((ts[table + 1] & 0x0f) << 8) | ts[table + 2]) - 4);
      for (let row = table + 8; row + 4 <= sectionEnd; row += 4) {
        if (((ts[row] << 8) | ts[row + 1]) !== 0) {
          pmtPid = ((ts[row + 2] & 0x1f) << 8) | ts[row + 3];
          break;
        }
      }
    } else if (pid === pmtPid && unitStart && audioPid < 0) {
      const table = from + 1 + ts[from];
      const sectionEnd = Math.min(end, table + 3 + (((ts[table + 1] & 0x0f) << 8) | ts[table + 2]) - 4);
      let row = table + 12 + (((ts[table + 10] & 0x0f) << 8) | ts[table + 11]);
      while (row + 5 <= sectionEnd) {
        if (ts[row] === STREAM_TYPE_ADTS) {
          audioPid = ((ts[row + 1] & 0x1f) << 8) | ts[row + 2];
          break;
        }
        row += 5 + (((ts[row + 3] & 0x0f) << 8) | ts[row + 4]);
      }
    } else if (pid === audioPid) {
      // A unit start is a PES header: 9 bytes plus as many as the ninth says.
      if (unitStart && ts[from] === 0 && ts[from + 1] === 0 && ts[from + 2] === 1) from += 9 + ts[from + 8];
      if (from >= end) continue;
      parts.push(ts.subarray(from, end));
      total += end - from;
    }
  }
  if (total === 0) return null;
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** Below this swing between quiet and loud a track carries no speech. */
const MIN_SWING_DB = 8;
/** The loud end must reach at least this. */
const MIN_LOUD_DB = -60;

/**
 * Whether a loudness envelope (dB per 100 ms) is a dead microphone: flat or
 * near silent. The same rule as the desktop app's micAudioProbe — never a
 * plain level threshold, a steady hiss is louder than a quiet room.
 */
export function isDeadEnvelope(envelope: Float32Array): boolean {
  if (envelope.length === 0) return true;
  const sorted = Float32Array.from(envelope).sort();
  const at = (fraction: number) => sorted[Math.min(sorted.length - 1, Math.floor(fraction * sorted.length))];
  const loud = at(0.95);
  return loud - at(0.05) < MIN_SWING_DB || loud <= MIN_LOUD_DB;
}
