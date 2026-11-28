/**
 * Yanhe 2.0 server slides: the list aita detects on a lecture's screen
 * recording (`search-ppt`), and the Yanhe 2.0 session a Yanhekt lecture is.
 * Port of the desktop app's main/platform/yanhe2/yanhe2Slides.ts, plus the
 * start-time join from its yanhe2Twin.ts, turned around (the web starts from
 * a Yanhekt session). Pure.
 *
 * The call ignores `page` / `per_page` and answers with every row, so it is
 * made once and never looped on `total`. A lecture with no slides answers
 * `list: []` with `code` 0, which is a real answer.
 *
 * The JPEGs under aita's `/ai-nginx/` tree are public (no signature, no
 * Referer, no bearer), so the page shows them straight from aita.
 */

const YANHE2_ORIGIN = "https://aita.yanhekt.cn";

/** One change aita saw on the screen recording, and the frame at that moment. */
export interface Yanhe2Slide {
  /** When the slide appeared, in seconds on the screen recording's clock. */
  seconds: number;
  /** The 1280×720 JPEG on aita. */
  url: string;
}

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);

/** A slide image the page may show: a JPEG or PNG in aita's own `/ai-nginx/` tree. */
export function isYanhe2SlideImageUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return (
    url.origin === YANHE2_ORIGIN
    && url.pathname.startsWith("/ai-nginx/")
    && !url.pathname.includes("..")
    && /\.(jpe?g|png)$/i.test(url.pathname)
  );
}

/** `content` is a JSON string holding the image URL and the time. */
function parseContent(value: unknown): Row | null {
  if (typeof value !== "string") return isRow(value) ? value : null;
  try {
    const parsed: unknown = JSON.parse(value);
    return isRow(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** `{code:0, total, list}`, rows in time order. Rows without a usable image are dropped. */
export function parseYanhe2Slides(body: unknown): Yanhe2Slide[] | null {
  if (!isRow(body) || body.code !== 0) return null;
  if (!Array.isArray(body.list)) return [];
  const slides: Yanhe2Slide[] = [];
  for (const item of body.list) {
    if (!isRow(item)) continue;
    const content = parseContent(item.content);
    if (!content) continue;
    const url = typeof content.pptimgurl === "string" ? content.pptimgurl.trim() : "";
    if (!isYanhe2SlideImageUrl(url)) continue;
    // The same number twice: `content.created` and the row's `created_sec`.
    const time = Number(content.created ?? item.created_sec);
    slides.push({ seconds: Number.isFinite(time) && time > 0 ? Math.floor(time) : 0, url });
  }
  return slides.sort((a, b) => a.seconds - b.seconds);
}

/** `2026-09-21 08:00:00`, Beijing wall clock → epoch seconds. Null for any other shape. */
export function yanhektStartSeconds(startedAt: unknown): number | null {
  if (typeof startedAt !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(startedAt.trim());
  if (!m) return null;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) - 8, Number(m[5]), Number(m[6] ?? 0));
  return Number.isFinite(utc) ? Math.floor(utc / 1000) : null;
}

/**
 * The Yanhe 2.0 session a Yanhekt lecture is: both sites schedule it at the
 * same second. Two at that second is not a match.
 */
export function pickYanhe2Session<T extends { startAt: number }>(sessions: T[], yanhektStartedAt: unknown): T | null {
  const startAt = yanhektStartSeconds(yanhektStartedAt);
  if (!startAt) return null;
  const matches = sessions.filter((session) => session.startAt === startAt);
  return matches.length === 1 ? matches[0] : null;
}
