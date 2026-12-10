/**
 * Share-link codec, web Notes side.
 *
 * Ported from CANONICAL `autoslides/src/shared/shareLink.ts` (drift group
 * `shareLink`, scripts/check-drift.mjs) so the web Notes client mints the same
 * links without importing across the Electron tree (vite root is `frontend/`;
 * third-party clones of `web/` must stay self-contained). Port every change.
 * `timelineDeltaFromUnknown` is the web port of
 * `@common/shareTimeline.shareTimelineDeltaFromNote` and imports `notesContent`
 * for filename order; the rest stays dependency-free and runnable in any
 * modern JS runtime —
 * it relies only on `TextEncoder`/`TextDecoder` and `btoa`/`atob`, which all of
 * those provide.
 *
 * A share link points at the public web viewer and carries, in its URL
 * #fragment, course/session (or live) ids plus the full md5 of every slide
 * image. A slide's public URL is built from its `YYYY/M` folder and md5 alone,
 * so opening a link needs no lookup on the image host. Images are world-readable.
 *
 * Fragment: `<header>.<hashes>`, both base64url. The header is the JSON of
 * {@link ShareHeader}; the hashes are the raw 16-byte md5s, concatenated in
 * slide order.
 */

import { exportSlideFilenames } from './notesContent';

export const SHARE_ORIGIN = 'https://share.yanhekt.org';

export const SHARE_PATH = '/v1';

/** Public host of the COSS `images` bucket that holds shared slides. */
export const COSS_HOST = 'https://coss.yanhekt.cn';

/** The only payload version there is. */
export const SHARE_PAYLOAD_VERSION = 4;

/** Image extension when a slide has no `e` entry. */
const DEFAULT_EXT = 'png';

const MD5_BYTES = 16;
const PREFIX_RE = /^\d{4}\/\d{1,2}$/;
const EXT_RE = /^[a-z0-9]{1,5}$/;

/** What the fragment's JSON header holds: everything but the hashes. */
interface ShareHeader {
  v: typeof SHARE_PAYLOAD_VERSION;
  /** Course id (digits). */
  c?: string;
  /** Session id (digits). Recorded lectures. */
  s?: string;
  /** Live broadcast id (digits). Live watch notes. */
  l?: string;
  /** Default `YYYY/M` folder, e.g. "2026/6". */
  p: string;
  /** Sparse override: slide index (as string) → folder, when it differs from `p`. */
  o?: Record<string, string>;
  /** Sparse override: slide index (as string) → extension, when it is not `png`. */
  e?: Record<string, string>;
  /**
   * Optional slide timeline: `idx:delta,idx:delta,…` where `idx` is the
   * 0-based image index and `delta` is integer seconds since the previous cue
   * (the first delta is the absolute start). Reappearances reuse `idx`.
   */
  t?: string;
}

/** A decoded share link. */
export interface SharePayload extends ShareHeader {
  /** Full lowercase md5 hex of every image, in slide order. */
  h: string[];
}

/** One coalesced chapter: [slideIndex, startTimeSeconds]. */
export type ShareTimelineCue = [number, number];

/**
 * Encode coalesced (slideIndex, startSeconds) cues as a delta-string.
 * Times are rounded to integer seconds; deltas are non-negative.
 */
export function encodeShareTimeline(cues: ReadonlyArray<readonly [number, number]>): string {
  let prev = 0;
  const parts: string[] = [];
  for (const [idx, start] of cues) {
    if (!Number.isFinite(idx) || idx < 0 || !Number.isInteger(idx)) continue;
    const abs = Math.round(start);
    if (!Number.isFinite(abs) || abs < prev) continue;
    parts.push(`${idx}:${abs - prev}`);
    prev = abs;
  }
  return parts.join(',');
}

/**
 * Decode a delta-string back to absolute [slideIndex, startSeconds] cues.
 * Returns null when the string is empty or malformed.
 */
export function decodeShareTimeline(t: string): ShareTimelineCue[] | null {
  if (typeof t !== 'string' || t.length === 0) return null;
  const parts = t.split(',');
  const out: ShareTimelineCue[] = [];
  let abs = 0;
  for (const part of parts) {
    const m = /^(\d+):(\d+)$/.exec(part);
    if (!m) return null;
    const idx = Number(m[1]);
    const delta = Number(m[2]);
    abs += delta;
    out.push([idx, abs]);
  }
  return out.length > 0 ? out : null;
}

/** True when the payload carries a usable slide timeline. */
export function payloadHasTimeline(payload: SharePayload): boolean {
  return typeof payload.t === 'string' && payload.t.length > 0;
}

type EventLike = { id?: unknown; changeAt?: unknown; initialFile?: unknown };
type ResLike = { state?: unknown; file?: unknown; duplicateOf?: unknown };
type TimelineLike = { events: EventLike[]; resolutions: Record<string, ResLike> };

function asTimeline(raw: unknown): TimelineLike | null {
  if (!raw || typeof raw !== 'object') return null;
  const events = (raw as { events?: unknown }).events;
  const resolutions = (raw as { resolutions?: unknown }).resolutions;
  if (!Array.isArray(events) || !resolutions || typeof resolutions !== 'object') return null;
  return { events: events as EventLike[], resolutions: resolutions as Record<string, ResLike> };
}

function basenameOf(filename: string): string {
  const parts = filename.split(/[/\\]/);
  return parts[parts.length - 1] ?? '';
}

/**
 * Duck-typed port of Electron `resolveCanonicalFile` (shareTimeline / deriveCues).
 * Follows duplicateOf chains to a canonical file; gaps / cycles → null.
 */
function resolveCanonicalFile(
  tl: TimelineLike,
  targetFilename: string | undefined,
  seen: Set<string> = new Set(),
): string | null {
  if (!targetFilename) return null;
  if (seen.has(targetFilename)) return null;
  seen.add(targetFilename);

  for (const event of tl.events) {
    if (event.initialFile !== targetFilename) continue;
    const id = typeof event.id === 'string' ? event.id : '';
    const res = tl.resolutions[id];
    if (!res) return null;
    if (res.state === 'canonical' && typeof res.file === 'string') return res.file;
    if (res.state === 'duplicate') {
      return resolveCanonicalFile(
        tl,
        typeof res.duplicateOf === 'string' ? res.duplicateOf : undefined,
        seen,
      );
    }
    return null;
  }

  for (const res of Object.values(tl.resolutions)) {
    if (res.state === 'canonical' && res.file === targetFilename && typeof res.file === 'string') {
      return res.file;
    }
  }
  return null;
}

/** Resolved on-screen file for one event, or null for a gap. */
function cueFile(tl: TimelineLike, event: EventLike): string | null {
  const id = typeof event.id === 'string' ? event.id : '';
  const res = tl.resolutions[id];
  if (!res || res.state === 'gap') return null;
  if (res.state === 'canonical') return typeof res.file === 'string' ? res.file : null;
  if (res.state === 'duplicate') {
    return resolveCanonicalFile(tl, typeof res.duplicateOf === 'string' ? res.duplicateOf : undefined);
  }
  return null;
}

/**
 * Duck-typed port of Electron `shareTimelineDeltaFromNote`: coalesce resolved
 * slide cues and key them by `exportSlideFilenames(imageCount, timeline)` so
 * indices match share image order (`h`). Unmappable cues are skipped (so a
 * count mismatch cannot drop the whole `t` the way first-appearance indexing
 * did). Returns undefined when there is no timeline or no mappable cue.
 */
export function timelineDeltaFromUnknown(raw: unknown, imageCount?: number): string | undefined {
  const tl = asTimeline(raw);
  if (!tl?.events.length || imageCount == null || imageCount <= 0) return undefined;

  const filenames = exportSlideFilenames(imageCount, raw);
  if (filenames.length === 0) return undefined;

  const indexOf = new Map<string, number>();
  filenames.forEach((name, i) => {
    const base = basenameOf(name);
    if (base && !indexOf.has(base)) indexOf.set(base, i);
  });

  const sorted = [...tl.events]
    .filter((e): e is EventLike => !!e && typeof e === 'object')
    .sort((a, b) => Number(a.changeAt) - Number(b.changeAt));

  const pairs: Array<[number, number]> = [];
  let lastFile: string | null = null;
  for (const event of sorted) {
    const file = cueFile(tl, event);
    if (!file) {
      lastFile = null;
      continue;
    }
    if (file === lastFile) continue;
    lastFile = file;
    const idx = indexOf.get(basenameOf(file));
    if (idx === undefined) continue;
    const start = Math.round(Number(event.changeAt));
    if (!Number.isFinite(start)) continue;
    pairs.push([idx, start]);
  }
  return pairs.length > 0 ? encodeShareTimeline(pairs) : undefined;
}

/** Ids recorded in a share payload. Kept local so this file stays dependency-free. */
export interface ShareIdentity {
  courseId?: string | number | null;
  sessionId?: string | number | null;
  liveId?: string | number | null;
}

function digitId(value: string | number | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const text = String(value).trim();
  return /^\d+$/.test(text) ? text : undefined;
}

/** A parsed coss image URL. */
export interface CossImageRef {
  prefix: string;
  hash: string;
  ext: string;
}

/** One slide of a payload, with its public URL. */
export interface ShareImage {
  index: number;
  prefix: string;
  hash: string;
  ext: string;
  url: string;
}

// ── base64url ──────────────────────────────────────────────────────────────

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('not base64url');
  let b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function hexToBytes(hex: string, out: Uint8Array, offset: number): void {
  for (let i = 0; i < MD5_BYTES; i += 1) out[offset + i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
}

function bytesToHex(bytes: Uint8Array, offset: number): string {
  let hex = '';
  for (let i = 0; i < MD5_BYTES; i += 1) hex += bytes[offset + i].toString(16).padStart(2, '0');
  return hex;
}

// ── encode / decode ────────────────────────────────────────────────────────

/** Encode a payload to the fragment (no leading `#`). */
export function encodeSharePayload(payload: SharePayload): string {
  const { h, ...header } = payload;
  const hashes = new Uint8Array(h.length * MD5_BYTES);
  h.forEach((hex, i) => hexToBytes(hex, hashes, i * MD5_BYTES));
  const json = new TextEncoder().encode(JSON.stringify(header));
  return `${bytesToBase64Url(json)}.${bytesToBase64Url(hashes)}`;
}

/** A sparse index → value map whose keys are slide indexes and values pass `valid`. */
function sparseMap(raw: unknown, count: number, valid: RegExp): Record<string, string> | null | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+$/.test(key) || Number(key) >= count) return null;
    if (typeof value !== 'string' || !valid.test(value)) return null;
    out[key] = value;
  }
  return out;
}

/** Decode a fragment (with or without a leading `#`) back to a payload, or null if invalid. */
export function decodeSharePayload(fragment: string): SharePayload | null {
  try {
    const frag = fragment.startsWith('#') ? fragment.slice(1) : fragment;
    const parts = frag.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

    const hashes = base64UrlToBytes(parts[1]);
    if (hashes.length === 0 || hashes.length % MD5_BYTES !== 0) return null;
    const count = hashes.length / MD5_BYTES;
    const h: string[] = [];
    for (let i = 0; i < count; i += 1) h.push(bytesToHex(hashes, i * MD5_BYTES));

    const obj = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0]))) as Partial<ShareHeader>;
    if (!obj || obj.v !== SHARE_PAYLOAD_VERSION || typeof obj.p !== 'string' || !PREFIX_RE.test(obj.p)) {
      return null;
    }

    const c = obj.c === undefined ? undefined : digitId(obj.c);
    const s = obj.s === undefined ? undefined : digitId(obj.s);
    const l = obj.l === undefined ? undefined : digitId(obj.l);
    if (obj.c !== undefined && !c) return null;
    if (obj.s !== undefined && !s) return null;
    if (obj.l !== undefined && !l) return null;

    const o = sparseMap(obj.o, count, PREFIX_RE);
    const e = sparseMap(obj.e, count, EXT_RE);
    if (o === null || e === null) return null;

    let t: string | undefined;
    if (obj.t !== undefined) {
      if (typeof obj.t !== 'string') return null;
      const cues = decodeShareTimeline(obj.t);
      if (!cues || cues.some(([idx]) => idx >= count)) return null;
      t = obj.t;
    }

    const payload: SharePayload = { v: SHARE_PAYLOAD_VERSION, p: obj.p, h };
    if (c) payload.c = c;
    if (s) payload.s = s;
    if (l) payload.l = l;
    if (o && Object.keys(o).length > 0) payload.o = o;
    if (e && Object.keys(e).length > 0) payload.e = e;
    if (t) payload.t = t;
    return payload;
  } catch {
    return null;
  }
}

/** Full share URL (long, self-contained form) for a payload. */
export function buildShareUrl(payload: SharePayload): string {
  return `${SHARE_ORIGIN}${SHARE_PATH}#${encodeSharePayload(payload)}`;
}

/** A pasted share link, parsed into exactly one of its two forms. */
export interface ParsedShareLink {
  /** Long-link payload fragment (no leading `#`). */
  fragment?: string;
  /** Short-link id (the `<id>` in `/v1/s/<id>`). */
  shortId?: string;
}

const SHORT_PATH_RE = /^\/v1\/s\/([A-Za-z0-9]+)\/?$/;
const BARE_FRAGMENT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/**
 * Parse a pasted share link into its fragment (long form) or short id. Accepts
 * a link on {@link SHARE_ORIGIN} (`/v1#<fragment>` or `/v1/s/<id>`) or a bare
 * fragment pasted on its own. Returns null for anything else, including links
 * on other hosts.
 */
export function parseShareLink(input: string): ParsedShareLink | null {
  const raw = input.trim();
  if (!raw) return null;
  if (BARE_FRAGMENT_RE.test(raw)) return { fragment: raw };

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.origin !== SHARE_ORIGIN) return null;
  const fragment = url.hash.slice(1).trim();
  if (fragment && (url.pathname === SHARE_PATH || url.pathname === `${SHARE_PATH}/`)) return { fragment };
  const m = SHORT_PATH_RE.exec(url.pathname);
  if (m && !fragment) return { shortId: m[1] };
  return null;
}

// ── helpers ────────────────────────────────────────────────────────────────

/** Parse a coss image URL into prefix/hash/ext, or null if it isn't one. */
export function parseCossImageUrl(url: string): CossImageRef | null {
  if (!url.startsWith(`${COSS_HOST}/images/`)) return null;
  const m = url.match(/\/images\/(\d{4}\/\d{1,2})\/([0-9a-f]{32})\.([a-z0-9]{1,5})(?:[?#].*)?$/i);
  if (!m) return null;
  return { prefix: m[1], hash: m[2].toLowerCase(), ext: m[3].toLowerCase() };
}

/**
 * Build a payload from slide image URLs (in slide order). Picks the most
 * common folder as the default `p`; images in another folder get a sparse `o`
 * entry, images that are not PNG an `e` entry. Non-coss URLs are skipped, and
 * timeline indexes count the kept images only.
 */
export function buildSharePayload(
  identity: ShareIdentity,
  urls: string[],
  opts?: { t?: string },
): SharePayload {
  const refs = urls
    .map(parseCossImageUrl)
    .filter((r): r is CossImageRef => r !== null);

  const counts = new Map<string, number>();
  for (const r of refs) counts.set(r.prefix, (counts.get(r.prefix) ?? 0) + 1);
  let p = refs[0]?.prefix ?? '';
  let best = -1;
  for (const [pref, c] of counts) {
    if (c > best) {
      best = c;
      p = pref;
    }
  }

  const o: Record<string, string> = {};
  const e: Record<string, string> = {};
  refs.forEach((r, i) => {
    if (r.prefix !== p) o[String(i)] = r.prefix;
    if (r.ext !== DEFAULT_EXT) e[String(i)] = r.ext;
  });

  const payload: SharePayload = { v: SHARE_PAYLOAD_VERSION, p, h: refs.map((r) => r.hash) };
  const courseId = digitId(identity.courseId);
  const liveId = digitId(identity.liveId);
  const sessionId = courseId ? digitId(identity.sessionId) : undefined;
  if (courseId) payload.c = courseId;
  if (sessionId) payload.s = sessionId;
  if (liveId) payload.l = liveId;
  if (Object.keys(o).length > 0) payload.o = o;
  if (Object.keys(e).length > 0) payload.e = e;

  const delta = opts?.t;
  if (delta) {
    const cues = decodeShareTimeline(delta);
    if (cues && cues.length > 0 && cues.every(([idx]) => idx < refs.length)) payload.t = delta;
  }
  return payload;
}

/** Every slide of a payload with its public URL, in slide order. */
export function shareImages(payload: SharePayload): ShareImage[] {
  return payload.h.map((hash, index) => {
    const prefix = payload.o?.[String(index)] ?? payload.p;
    const ext = payload.e?.[String(index)] ?? DEFAULT_EXT;
    return { index, prefix, hash, ext, url: `${COSS_HOST}/images/${prefix}/${hash}.${ext}` };
  });
}
