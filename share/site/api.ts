/**
 * The Index API (`/api/index/*`) as the site uses it. Same origin: the site's
 * hostname routes those paths to the web Worker, so relative URLs. Yanhekt's
 * own details for a course page come through the same API
 * (`/api/index/courses/{id}/yanhekt…`); the browser never calls Yanhekt.
 */

export interface CourseResult {
  id: number;
  name: string;
  number: string | null;
  term: string | null;
  teachers: string[];
  sessionCount: number;
  match: { fields: Array<'name' | 'teacher' | 'number' | 'id'> };
}

export interface SearchResponse {
  query: { q: string; term: string | null };
  total: number;
  truncated: boolean;
  results: CourseResult[];
}

export interface TermsResponse {
  /** The last upload (ms), or null. */
  updatedAt: number | null;
  /** Term keys the site offers, newest first. */
  terms: string[];
}

export interface SessionsResponse {
  course: number;
  sessions: number[];
}

/** Yanhekt's details for a course (`GET /api/index/courses/{id}/yanhekt`). */
export interface YanhektCourse {
  id: number;
  nameZh: string;
  nameEn: string | null;
  code: string | null;
  /** `本科` / `研究生` as Yanhekt names it, or null. */
  level: string | null;
  college: string | null;
  collegeEn: string | null;
  image: string | null;
  teachers: string[];
  /** Yanhekt no longer describes this (earlier-term) course; only name and teachers are given. */
  expired?: true;
}

/** One session as Yanhekt lists it. Times are China time, `YYYY-MM-DD HH:MM:SS`. */
export interface YanhektSession {
  id: number;
  title: string | null;
  week: number | null;
  day: number | null;
  startedAt: string | null;
  endedAt: string | null;
  room: string | null;
  recorded: boolean;
}

export type YanhektSessionRow = YanhektSession | { id: number; error: 'gone' | 'expired' | 'unavailable' };

export interface YanhektSessionsPage {
  course: number;
  total: number;
  from: number;
  next: number | null;
  sessions: YanhektSessionRow[];
}

/** An API error code, or `network` when no JSON came back (offline, or the campus WAF challenge page). */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError('network', 0, String(err));
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new ApiError('network', res.status, `HTTP ${res.status}, not JSON`);
  }
  if (!res.ok) {
    const e = body as { error?: string; message?: string };
    throw new ApiError(e.error ?? 'internal', res.status, e.message ?? `HTTP ${res.status}`);
  }
  return body as T;
}

export function search(q: string, term: string | null, signal?: AbortSignal): Promise<SearchResponse> {
  const qs = new URLSearchParams({ q });
  if (term) qs.set('term', term);
  return get(`/api/index/search?${qs}`, signal);
}

export function courseSessions(id: number, signal?: AbortSignal): Promise<SessionsResponse> {
  return get(`/api/index/courses/${id}/sessions`, signal);
}

export function yanhektCourse(id: number, signal?: AbortSignal): Promise<{ course: YanhektCourse }> {
  return get(`/api/index/courses/${id}/yanhekt`, signal);
}

export function yanhektSessions(id: number, from: number, signal?: AbortSignal): Promise<YanhektSessionsPage> {
  return get(`/api/index/courses/${id}/yanhekt/sessions?from=${from}`, signal);
}

let termsPromise: Promise<TermsResponse> | null = null;

/** Fetched once per page load. */
export function terms(): Promise<TermsResponse> {
  termsPromise ??= get<TermsResponse>('/api/index/terms').catch((err) => {
    termsPromise = null;
    throw err;
  });
  return termsPromise;
}

export const yanhektCourseUrl = (id: number) => `https://www.yanhekt.cn/course/${id}`;
export const yanhektSessionUrl = (id: number) => `https://www.yanhekt.cn/session/${id}`;

/** AutoSlides Web (web/frontend router: /recorded/:courseId, /player/recorded/:courseId/:sessionId). */
const WEB = 'https://learn.ruc.edu.kg';
export const webCourseUrl = (id: number) => `${WEB}/recorded/${id}`;
export const webSessionUrl = (courseId: number, sessionId: number) => `${WEB}/player/recorded/${courseId}/${sessionId}`;
/** Where to get the desktop app. */
export const APPS_URL = `${WEB}/apps`;

/** AutoSlides Desktop links (autoslides/src/shared/deepLink.ts), from 5.2.0. */
export const appCourseUrl = (id: number) => `autoslides://course/${id}`;
export const appSessionUrl = (id: number) => `autoslides://session/${id}`;
