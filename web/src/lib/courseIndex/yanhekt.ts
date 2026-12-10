/**
 * Live Yanhekt details for a course the Index holds: `/api/index/courses/{id}/yanhekt`
 * and `/api/index/courses/{id}/yanhekt/sessions`.
 *
 * Both reads answer without an account, so no Authorization is sent; the
 * signed headers are the same ones the `/api/yanhekt` proxy sends.
 *
 * Only ids the Index holds are read (a course in D1, and that course's own
 * session ids), so this is not an open proxy onto Yanhekt. Answers are trimmed
 * to what the course page shows: no stream addresses, no watch progress.
 */

import { upstreamHeaders } from '../yanhekt';
import { UPSTREAM_TIMEOUTS_MS, fetchUpstream } from '../upstream';
import type { IndexDb } from './d1';
import { courseSessions } from './search';

const CBIZ = 'https://cbiz.yanhekt.cn';

/**
 * Sessions per `/yanhekt/sessions` call, one Yanhekt fetch each. On the Workers Free plan one request
 * may make at most 50 external subrequests, and Cache API calls count against the same quota (this
 * route makes up to two), so a page stays well under that.
 */
export const SESSION_BATCH = 40;
const CONCURRENCY = 6;

export interface CourseDetails {
  id: number;
  nameZh: string;
  nameEn: string | null;
  /** The subject's course code, shared by every class of it (`1000001`); not the registrar code. */
  code: string | null;
  /** Yanhekt's level tag as it names it: `本科` or `研究生`, or null. */
  level: string | null;
  college: string | null;
  collegeEn: string | null;
  /** Course or college picture on Yanhekt's image host, or null. */
  image: string | null;
  /** Teacher names Yanhekt lists for the course; often empty. */
  teachers: string[];
  /**
   * Present (true) when Yanhekt no longer describes the course (an earlier
   * term, 课程已过期 since 2026-11-02): then only the Index's own name and
   * teachers are given, and every other field is null.
   */
  expired?: true;
}

export interface SessionDetails {
  id: number;
  title: string | null;
  week: number | null;
  /** 1 = Monday … 7 = Sunday. */
  day: number | null;
  /** China time as Yanhekt gives it, `YYYY-MM-DD HH:MM:SS`. */
  startedAt: string | null;
  endedAt: string | null;
  /** The classroom, from the session's broadcast record. */
  room: string | null;
  /** Yanhekt lists a recording for it (it may still be processing). */
  recorded: boolean;
}

/**
 * A session id the Index lists that Yanhekt did not answer for: `gone`
 * (deleted, or moved to another course), `expired` (an earlier term's session,
 * which Yanhekt no longer serves by id; it still exists) or `unavailable`
 * (failed; retry later).
 */
export interface SessionMissing {
  id: number;
  error: 'gone' | 'expired' | 'unavailable';
}

export interface SessionsPage {
  course: number;
  /** All session ids the Index holds for the course. */
  total: number;
  from: number;
  /** `from` for the next call, or null after the last. */
  next: number | null;
  sessions: Array<SessionDetails | SessionMissing>;
}

export type Failure = { error: 'not-found' | 'yanhekt-unavailable'; message: string };

type Read<T> = { ok: true; data: T } | { ok: false; gone: boolean; expired?: true };

/**
 * Envelope codes that mean Yanhekt failed, not that the record is missing. `99151011` is its gateway's
 * "failed to invoke service" (`displayable: false`, `module: "frame_client_request"`): the backend
 * behind it is down, so every read answers with it until it comes back.
 */
const OUTAGE_CODES = new Set(['99151011']);

/**
 * The codes that mean the record does not exist, one per resource (the same
 * ones the indexer relies on). Only these, or code 0 with no record, are
 * `gone`; any other non-zero code is Yanhekt failing and reads as unavailable,
 * so a passing fault never shows a course as missing or a session as deleted.
 */
const MISSING_CODES = { course: '12111010', session: '12121010' } as const;

/** 课程已过期: earlier terms' courses and sessions, refused to everyone since 2026-11-02. */
const EXPIRED_CODE = '12121028';

/** One anonymous GET to Yanhekt. `gone`: Yanhekt says the record does not exist. */
async function readYanhekt<T>(pathAndQuery: string, missingCode: string): Promise<Read<T>> {
  try {
    const res = await fetchUpstream(
      (signal) => fetch(`${CBIZ}${pathAndQuery}`, { headers: { ...upstreamHeaders(null), Accept: 'application/json' }, signal }),
      { timeoutMs: UPSTREAM_TIMEOUTS_MS.index },
    );
    if (!res.ok) return { ok: false, gone: false };
    const body = (await res.json()) as { code?: unknown; data?: T };
    if (OUTAGE_CODES.has(String(body.code))) return { ok: false, gone: false };
    if (String(body.code) === EXPIRED_CODE) return { ok: false, gone: false, expired: true };
    if (String(body.code) === missingCode) return { ok: false, gone: true };
    if (String(body.code) !== '0') return { ok: false, gone: false };
    return body.data == null ? { ok: false, gone: true } : { ok: true, data: body.data };
  } catch {
    return { ok: false, gone: false };
  }
}

const text = (v: unknown): string => (v == null ? '' : String(v).trim());
const textOrNull = (v: unknown): string | null => text(v) || null;
const intOrNull = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : v == null || v === '' ? NaN : Number(v);
  return Number.isInteger(n) ? n : null;
};

interface RawCourse {
  id?: unknown;
  name_zh?: unknown;
  name_en?: unknown;
  college_name?: unknown;
  college?: { name?: unknown; name_en?: unknown; image_url?: unknown } | null;
  image_url?: unknown;
  professors?: Array<string | { name?: unknown }> | null;
  code?: unknown;
  type_name?: unknown;
  tags?: Array<{ param?: unknown; name?: unknown }> | null;
}

export function courseFromRaw(id: number, raw: RawCourse): CourseDetails {
  const teachers = (raw.professors ?? [])
    .map((p) => text(typeof p === 'string' ? p : p?.name))
    .filter(Boolean);
  return {
    id,
    nameZh: text(raw.name_zh),
    nameEn: textOrNull(raw.name_en),
    code: textOrNull(raw.code),
    level: levelOf(raw),
    college: textOrNull(raw.college_name) ?? textOrNull(raw.college?.name),
    collegeEn: textOrNull(raw.college?.name_en),
    image: httpsOrNull(raw.image_url) ?? httpsOrNull(raw.college?.image_url),
    teachers: [...new Set(teachers)],
  };
}

/** The `degrees` tag (`本科` / `研究生`); else `type_name` (`本科课程`) without its 课程. */
function levelOf(raw: RawCourse): string | null {
  const tag = (raw.tags ?? []).find((t) => text(t?.param) === 'degrees');
  return textOrNull(tag?.name) ?? textOrNull(text(raw.type_name).replace(/课程$/, ''));
}

function httpsOrNull(v: unknown): string | null {
  const s = text(v);
  return /^https:\/\/[^\s"'<>]+$/.test(s) ? s : null;
}

interface RawSession {
  id?: unknown;
  course_id?: unknown;
  title?: unknown;
  week_number?: unknown;
  day?: unknown;
  started_at?: unknown;
  ended_at?: unknown;
  video_ids?: unknown[] | null;
  live?: { subtitle?: unknown } | null;
}

const TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/;

export function sessionFromRaw(id: number, raw: RawSession): SessionDetails {
  const time = (v: unknown) => (TIME.test(text(v)) ? text(v) : null);
  const day = intOrNull(raw.day);
  return {
    id,
    title: textOrNull(raw.title),
    week: intOrNull(raw.week_number),
    day: day !== null && day >= 1 && day <= 7 ? day : null,
    startedAt: time(raw.started_at),
    endedAt: time(raw.ended_at),
    room: textOrNull(raw.live?.subtitle),
    recorded: Array.isArray(raw.video_ids) && raw.video_ids.length > 0,
  };
}

const unavailable: Failure = { error: 'yanhekt-unavailable', message: 'Yanhekt did not answer; try again later' };
const notIndexed = (id: number): Failure => ({ error: 'not-found', message: `no course ${id} in the index` });

/** `GET /api/courses/{id}/yanhekt`. */
export async function courseDetails(db: IndexDb, id: number): Promise<CourseDetails | Failure> {
  if (!(await courseSessions(db, id))) return notIndexed(id);
  const read = await readYanhekt<RawCourse>(`/v1/course?id=${id}`, MISSING_CODES.course);
  if (!read.ok && read.expired) return expiredCourse(db, id);
  if (!read.ok) return read.gone ? { error: 'not-found', message: `Yanhekt has no course ${id}` } : unavailable;
  return courseFromRaw(id, read.data);
}

/** An expired course: what the Index itself holds (one row read; the course is known to be indexed). */
async function expiredCourse(db: IndexDb, id: number): Promise<CourseDetails> {
  const row = await db.prepare('SELECT name, teachers FROM courses WHERE id = ?')
    .bind(id)
    .first<{ name: string; teachers: string | null }>();
  let teachers: unknown = [];
  try {
    teachers = JSON.parse(row?.teachers ?? '[]');
  } catch {
    /* none */
  }
  return {
    ...courseFromRaw(id, { name_zh: row?.name ?? '', professors: Array.isArray(teachers) ? teachers.map(String) : [] }),
    expired: true,
  };
}

/** `GET /api/courses/{id}/yanhekt/sessions?from=`: up to SESSION_BATCH sessions, in the Index's order. */
export async function sessionDetails(db: IndexDb, id: number, from: number): Promise<SessionsPage | Failure> {
  const listed = await courseSessions(db, id);
  if (!listed) return notIndexed(id);
  const ids = listed.sessions.slice(from, from + SESSION_BATCH);
  const out: Array<SessionDetails | SessionMissing> = new Array(ids.length);
  const missing = (sid: number, read: Read<RawSession>): SessionMissing => ({
    id: sid,
    error: read.ok || read.gone ? 'gone' : read.expired ? 'expired' : 'unavailable',
  });
  const readOne = async (i: number) => {
    const sid = ids[i];
    const read = await readYanhekt<RawSession>(`/v1/course/session?session_id=${sid}&with_video=true`, MISSING_CODES.session);
    out[i] = read.ok && text(read.data.course_id) === String(id) ? sessionFromRaw(sid, read.data) : missing(sid, read);
  };
  // Expiry is per course: when the first session is expired, so is the rest
  // of the page, and the other reads would only spend subrequests.
  let next = 0;
  if (ids.length > 0) {
    await readOne(0);
    next = 1;
    const first = out[0];
    if ('error' in first && first.error === 'expired') {
      for (let i = 1; i < ids.length; i++) out[i] = { id: ids[i], error: 'expired' };
      next = ids.length;
    }
  }
  const worker = async () => {
    while (next < ids.length) await readOne(next++);
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length - next) }, worker));
  // Every read failing is an outage, not a page of "unavailable" rows.
  if (ids.length > 0 && out.every((s) => 'error' in s && s.error === 'unavailable')) return unavailable;
  const end = from + ids.length;
  return { course: id, total: listed.sessions.length, from, next: end < listed.sessions.length ? end : null, sessions: out };
}

export function isFailure(v: object): v is Failure {
  return 'error' in v && 'message' in v;
}

export function failureStatus(f: Failure): number {
  return f.error === 'not-found' ? 404 : 502;
}

/** True when a page holds a session that failed to load and is worth asking for again. */
export function hasUnavailable(page: SessionsPage): boolean {
  return page.sessions.some((s) => 'error' in s && s.error === 'unavailable');
}
