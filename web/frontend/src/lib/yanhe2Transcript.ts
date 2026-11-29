/**
 * Yanhe 2.0 transcript — the speech recognition aita runs on a lecture after
 * class (`search-trans-result`): sentence-sized lines, Chinese, with many
 * misheard words; a lecture may have none. Port of the desktop app's
 * `@common/yanhe2Transcript` and its parser in
 * main/platform/yanhe2/yanhe2Transcript.ts. Pure.
 *
 * A lecture without one answers HTTP 200 `{code:10002}`, a real answer that
 * comes back as an empty list. `all_content` is the array; `trans_content` is
 * the same array again as a string and is not read.
 */

export interface Yanhe2TranscriptLine {
  /** Whole seconds into the recording. `end` is always after `begin`. */
  begin: number;
  end: number;
  text: string;
}

/**
 * The index of the last line that has begun by `seconds`, or -1 before the
 * first. `lines` is in time order (the parser sorts it). It stays on a line
 * through the pause after it, which is what a reader following along wants.
 */
export function transcriptIndexAt(lines: Yanhe2TranscriptLine[], seconds: number): number {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].begin <= seconds) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found;
}

/**
 * The line being spoken at `seconds`, or null between lines. When two
 * overlap, the later one wins.
 */
export function transcriptLineAt(lines: Yanhe2TranscriptLine[], seconds: number): Yanhe2TranscriptLine | null {
  const found = transcriptIndexAt(lines, seconds);
  if (found < 0) return null;
  return seconds < lines[found].end ? lines[found] : null;
}

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);

/** `未查询到语音数据`: the lecture has no transcript. */
const NO_TRANSCRIPT = 10002;

export function parseYanhe2Transcript(body: unknown): Yanhe2TranscriptLine[] | null {
  if (!isRow(body)) return null;
  if (body.code === NO_TRANSCRIPT) return [];
  if (body.code !== 0) return null;
  const first = Array.isArray(body.list) ? body.list[0] : null;
  const content = isRow(first) && Array.isArray(first.all_content) ? first.all_content : [];
  const lines: Yanhe2TranscriptLine[] = [];
  for (const item of content) {
    if (!isRow(item)) continue;
    const text = typeof item.Text === 'string' ? item.Text.trim() : '';
    const begin = Number(item.BeginSec);
    if (!text || !Number.isFinite(begin) || begin < 0) continue;
    const end = Number(item.EndSec);
    // Times are whole seconds, so a short line can end where it begins.
    lines.push({ begin, end: Number.isFinite(end) && end > begin ? end : begin + 1, text });
  }
  return lines.sort((a, b) => a.begin - b.begin);
}
