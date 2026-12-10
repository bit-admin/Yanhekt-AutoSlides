/**
 * Lecture details for a slide share (`/api/share/get`, `/api/share/meta`): course
 * and session titles, teachers, college, term. Read from Yanhekt without an
 * account; when Yanhekt no longer describes the course (an earlier term), the
 * Index's own row stands in.
 *
 * Metadata only: no video token, no stream addresses.
 */

import { upstreamHeaders } from './yanhekt';
import { UPSTREAM_TIMEOUTS_MS, fetchUpstream } from './upstream';
import type { IndexDb } from './courseIndex/d1';

const CBIZ = 'https://cbiz.yanhekt.cn';

interface YanhektEnvelope<T> {
  code?: unknown;
  message?: string;
  data?: T;
}

async function getJson<T>(pathAndQuery: string): Promise<T | null> {
  try {
    const res = await fetchUpstream(
      (signal) => fetch(`${CBIZ}${pathAndQuery}`, { headers: { ...upstreamHeaders(null), Accept: 'application/json' }, signal }),
      { timeoutMs: UPSTREAM_TIMEOUTS_MS.index },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as YanhektEnvelope<T>;
    if (body.code !== 0 && String(body.code) !== '0') return null;
    return (body.data ?? null) as T | null;
  } catch {
    return null;
  }
}

export interface YanhektCourse {
  id?: string | number;
  name_zh?: string;
  name_en?: string;
  college_name?: string;
  college?: { name?: string };
  school_year?: string | number;
  semester?: string | number;
  professors?: Array<string | { name?: string }>;
  instructor?: string;
}

export interface YanhektSession {
  id?: string | number;
  title?: string;
  week_number?: number;
  day?: number | string;
  started_at?: string;
  ended_at?: string;
  location?: string;
  course?: YanhektCourse;
}

export interface LectureMeta {
  courseId: string;
  sessionId?: string;
  liveId?: string;
  courseTitle: string;
  sessionTitle: string;
  instructor: string;
  professors: string[];
  college: string;
  schoolYear: string;
  semester: string;
  weekNumber?: number;
  day?: number;
  location?: string;
}

function asString(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function professorNames(course: YanhektCourse | undefined): string[] {
  if (!course) return [];
  const raw = course.professors ?? [];
  const names = raw
    .map((p) => (typeof p === 'string' ? p : p?.name ?? ''))
    .map((n) => n.trim())
    .filter(Boolean);
  if (names.length === 0 && course.instructor) names.push(course.instructor.trim());
  return names;
}

export function courseFromYanhekt(course: YanhektCourse | undefined, fallbackId?: string): Partial<LectureMeta> {
  const professors = professorNames(course);
  return {
    courseId: asString(course?.id) || fallbackId || '',
    courseTitle: asString(course?.name_zh) || asString(course?.name_en),
    instructor: professors[0] ?? '',
    professors,
    college: asString(course?.college_name) || asString(course?.college?.name),
    schoolYear: asString(course?.school_year),
    semester: asString(course?.semester),
  };
}

export function metaFromSession(
  session: YanhektSession | undefined,
  courseId: string,
  sessionId: string,
): LectureMeta {
  const course = courseFromYanhekt(session?.course, courseId);
  const dayRaw = session?.day;
  const day = typeof dayRaw === 'number' ? dayRaw : dayRaw ? Number(dayRaw) : undefined;
  return {
    courseId: course.courseId || courseId,
    sessionId,
    courseTitle: course.courseTitle ?? '',
    sessionTitle: asString(session?.title),
    instructor: course.instructor ?? '',
    professors: course.professors ?? [],
    college: course.college ?? '',
    schoolYear: course.schoolYear ?? '',
    semester: course.semester ?? '',
    weekNumber: session?.week_number,
    day: Number.isFinite(day) ? day : undefined,
    location: asString(session?.location) || undefined,
  };
}

export async function fetchCourse(courseId: string): Promise<YanhektCourse | null> {
  return getJson<YanhektCourse>(`/v1/course?id=${encodeURIComponent(courseId)}&with_professor_badges=true`);
}

export async function fetchSession(sessionId: string): Promise<YanhektSession | null> {
  return getJson<YanhektSession>(
    `/v1/course/session?session_id=${encodeURIComponent(sessionId)}&with_video=true`,
  );
}

function indexedSessionNumber(sessionIds: string, sessionId?: string): number | undefined {
  if (!sessionId || !/^\d{1,12}$/.test(sessionId)) return undefined;
  try {
    // The indexer stores unique session IDs in ascending numeric order.
    const ids: unknown = JSON.parse(sessionIds);
    const index = Array.isArray(ids) ? ids.indexOf(Number(sessionId)) : -1;
    return index < 0 ? undefined : index + 1;
  } catch {
    return undefined;
  }
}

/**
 * One Index row stands in when Yanhekt won't return the course. The session
 * number is its position among the course's indexed sessions, not a week number.
 */
async function indexedCourse(
  db: IndexDb | undefined,
  courseId: string,
  sessionId?: string,
): Promise<{ course: YanhektCourse; sessionNumber?: number } | null> {
  if (!db || !/^\d{1,12}$/.test(courseId)) return null;
  try {
    const row = await db
      .prepare('SELECT name, teachers, term, session_ids FROM courses WHERE id = ?')
      .bind(Number(courseId))
      .first<{ name: string; teachers: string | null; term: string | null; session_ids: string }>();
    if (!row) return null;
    const teachers = JSON.parse(row.teachers ?? '[]') as unknown;
    const [, schoolYear, semester] = /^(\d{4}-\d{4})-(\d)$/.exec(row.term ?? '') ?? [];
    return {
      course: {
        id: courseId,
        name_zh: row.name,
        professors: Array.isArray(teachers) ? teachers.map(String) : [],
        school_year: schoolYear,
        semester,
      },
      sessionNumber: indexedSessionNumber(row.session_ids, sessionId),
    };
  } catch {
    return null;
  }
}

/**
 * Look up session and course details in parallel. Used by /api/share/meta and /api/share/get.
 * When Yanhekt gives no course, the Index's copy stands in and can label a
 * session by position if Yanhekt didn't supply its title.
 */
export async function fetchLectureMeta(courseId: string, sessionId?: string, db?: IndexDb): Promise<LectureMeta | null> {
  const cid = courseId.trim();
  const sid = sessionId?.trim();
  if (!cid && !sid) return null;

  if (sid) {
    const [session, fetched] = await Promise.all([fetchSession(sid), cid ? fetchCourse(cid) : Promise.resolve(null)]);
    const indexed = !fetched && !session?.course && cid ? await indexedCourse(db, cid, sid) : null;
    const course = fetched ?? indexed?.course;
    if (!session && !course) return null;
    const fromSession = metaFromSession(session ?? undefined, cid || asString(session?.course?.id), sid);
    if (course) {
      const fromCourse = courseFromYanhekt(course, cid);
      const sessionNumber = indexed?.sessionNumber;
      return {
        ...fromSession,
        sessionTitle: fromSession.sessionTitle || (sessionNumber === undefined ? '' : `第${sessionNumber}次课`),
        courseTitle: fromCourse.courseTitle || fromSession.courseTitle,
        instructor: fromCourse.instructor || fromSession.instructor,
        professors: fromCourse.professors?.length ? fromCourse.professors : fromSession.professors,
        college: fromCourse.college || fromSession.college,
        schoolYear: fromCourse.schoolYear || fromSession.schoolYear,
        semester: fromCourse.semester || fromSession.semester,
      };
    }
    return fromSession;
  }

  const course = (await fetchCourse(cid)) ?? (await indexedCourse(db, cid))?.course;
  if (!course) return null;
  const fromCourse = courseFromYanhekt(course, cid);
  return {
    courseId: fromCourse.courseId || cid,
    courseTitle: fromCourse.courseTitle ?? '',
    sessionTitle: '',
    instructor: fromCourse.instructor ?? '',
    professors: fromCourse.professors ?? [],
    college: fromCourse.college ?? '',
    schoolYear: fromCourse.schoolYear ?? '',
    semester: fromCourse.semester ?? '',
  };
}
