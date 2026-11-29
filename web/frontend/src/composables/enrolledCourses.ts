import { courseCloudStore } from "./subscribedCourses";
import {
  getAvailableSemesters,
  getPersonalCourseList,
  type CourseData,
} from "../lib/api";
import { getYanhe2Course, getYanhe2MyCourses, type Yanhe2Fetched } from "../lib/yanhe2Api";
import {
  plainEnrolled,
  readEnrolledSync,
  replaceOwnRows,
  type EnrolledCourse,
  type EnrolledSync,
} from "../lib/enrolledList";
import { refreshEnrolled, type EnrolledRefreshDeps, type Yanhe2Read } from "../lib/enrolledRefresh";
import { fillDetail, findTwin } from "./courseTwins";
import { authStore } from "../stores/authStore";
import { readJSON, writeJSON } from "../stores/storage";
import { createLogger } from "../lib/logger";
import { transformCourseDataToCourse, type Course } from "./useCourseList";

const log = createLogger("enrolledCourses");

// The Recorded page's enrolled courses, every term, newest term first
// (`lib/enrolledRefresh.ts`). Stored per account on this browser, like the
// desktop app's `enrolledCourses` + `enrolledSync`:
// - `autoslides.enrolledCourses`: rows of every account, each with `owner`;
// - `autoslides.enrolledSync`: per account, when My Courses was read and the
//   Yanhe 2.0 → Yanhekt twins found, so a course is looked up once.
// A visit within REFRESH_MAX_AGE_MS of the last refresh sends nothing.

const ROWS_KEY = "autoslides.enrolledCourses";
const SYNC_KEY = "autoslides.enrolledSync";
const PAGE_SIZE = 50;
const MAX_PAGES = 20;
/** A visit refreshes at most this often per account; the stored list shows meanwhile. */
const REFRESH_MAX_AGE_MS = 10 * 60 * 1000;

interface StoredRows {
  v: 1;
  courses: EnrolledCourse[];
}

interface StoredSync {
  v: 1;
  accounts: Record<string, unknown>;
}

const readAll = (): EnrolledCourse[] => {
  const stored = readJSON<Partial<StoredRows> | null>(ROWS_KEY, null);
  if (stored?.v !== 1 || !Array.isArray(stored.courses)) return [];
  return stored.courses.filter((c) => c && c.id && c.owner).map(plainEnrolled);
};

const readOwn = (owner: string): EnrolledCourse[] => readAll().filter((c) => c.owner === owner);

function writeOwn(owner: string, courses: EnrolledCourse[]): void {
  const next = replaceOwnRows(readAll(), owner, courses);
  if (next) writeJSON(ROWS_KEY, { v: 1, courses: next } satisfies StoredRows);
}

const readSyncAll = (): Record<string, unknown> => {
  const stored = readJSON<Partial<StoredSync> | null>(SYNC_KEY, null);
  return stored?.v === 1 && stored.accounts && typeof stored.accounts === "object" ? stored.accounts : {};
};

const writeSync = (owner: string, sync: EnrolledSync): void =>
  writeJSON(SYNC_KEY, { v: 1, accounts: { ...readSyncAll(), [owner]: sync } } satisfies StoredSync);

/** The stored row as a Course card. */
const toCourse = (c: EnrolledCourse): Course => ({
  id: c.id,
  title: c.title,
  titleEn: c.titleEn,
  instructor: c.instructor ?? "",
  time: c.time ?? "",
  classrooms: c.classrooms,
  participant_count: c.participant_count,
  college_name: c.college_name,
  professors: c.professors,
  school_year: c.school_year,
  semester: c.semester,
  imageUrl: c.imageUrl,
});

function rowOf(data: CourseData, owner: string): EnrolledCourse {
  const c = transformCourseDataToCourse(data);
  const number = data.number != null ? String(data.number).trim() : "";
  return plainEnrolled({
    id: String(c.id),
    title: c.title,
    titleEn: c.titleEn,
    number: number || undefined,
    instructor: c.instructor,
    time: c.time,
    classrooms: c.classrooms,
    participant_count: c.participant_count,
    college_name: c.college_name,
    professors: c.professors,
    school_year: c.school_year,
    semester: c.semester,
    imageUrl: c.imageUrl,
    owner,
  });
}

/** The stored list of `owner`, as cards. Empty without an owner. */
export function storedEnrolledCourses(owner: string): Course[] {
  return owner ? readOwn(owner).map(toCourse) : [];
}

/** What the stored enrolled list knows of a course's Yanhe 2.0 twin. */
export function storedEnrolledTwin(owner: string, id: string): { yanhe2Id?: string; number?: string } | null {
  const row = owner ? readOwn(owner).find((c) => c.id === String(id)) : undefined;
  return row ? { yanhe2Id: row.yanhe2Id, number: row.number } : null;
}

async function fetchCurrent(token: string, owner: string): Promise<EnrolledCourse[] | null> {
  try {
    const rows: EnrolledCourse[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const result = await getPersonalCourseList(token, { page, pageSize: PAGE_SIZE });
      rows.push(...(result?.data ?? []).map((data) => rowOf(data, owner)));
      if (page >= (Number(result?.last_page) || 1)) break;
    }
    return rows;
  } catch (error) {
    log.warn("Enrolled list not read:", error);
    return null;
  }
}

const asRead = <T>(fetched: Yanhe2Fetched<T>): Yanhe2Read<T> => fetched;

const lastRefresh = new Map<string, number>();
const running = new Map<string, Promise<EnrolledRefresh>>();
const filled = new Set<string>();

export interface EnrolledRefresh {
  /** False when Yanhekt's list could not be read. */
  ok: boolean;
  courses: Course[];
  /** Earlier terms still filling in from Yanhe 2.0; resolves with the list then. */
  later: Promise<Course[]>;
}

/**
 * Refresh the account's enrolled list, at most once per REFRESH_MAX_AGE_MS;
 * a call while one runs joins it. Without an owner (the badge is not known
 * yet) the list is built but nothing is stored.
 */
export function refreshEnrolledCourses(token: string, owner: string): Promise<EnrolledRefresh> {
  const key = owner || token;
  const inFlight = running.get(key);
  if (inFlight) return inFlight;
  const last = lastRefresh.get(key);
  if (owner && last && Date.now() - last < REFRESH_MAX_AGE_MS) {
    const courses = storedEnrolledCourses(owner);
    return Promise.resolve({ ok: true, courses, later: Promise.resolve(courses) });
  }

  // Yanhe 2.0 only for the session of this same account.
  const session = authStore.yanhe2Session.value;
  const jwt = owner && session?.account === owner && session.expiresAt > Date.now() ? session.jwt : null;
  let memoryRows: EnrolledCourse[] = [];
  let memorySync = readEnrolledSync(null);
  const deps: EnrolledRefreshDeps = {
    fetchCurrent: () => fetchCurrent(token, owner),
    currentTerm: () => getAvailableSemesters(token).then((terms) => terms[0]?.key ?? null, () => null),
    readNotes: () => courseCloudStore.read(token, "enrolled"),
    writeNotes: owner
      ? async (wanted, snapshot) => {
          await courseCloudStore.reconcile(token, "enrolled", wanted, snapshot);
        }
      : undefined,
    fillDetail: (row) => fillDetail(row, token),
    yanhe2: jwt
      ? {
          myCourses: async () => asRead(await getYanhe2MyCourses(jwt)),
          course: async (courseId) => asRead(await getYanhe2Course(jwt, courseId)),
          findTwin: (number, term) => findTwin(number, term, token, owner),
        }
      : undefined,
    readRows: () => (owner ? readOwn(owner) : memoryRows),
    writeRows: (rows) => {
      if (authStore.token.value !== token) return;
      if (owner) writeOwn(owner, rows);
      else memoryRows = rows;
    },
    readSync: () => (owner ? readEnrolledSync(readSyncAll()[owner]) : memorySync),
    writeSync: (sync) => {
      if (authStore.token.value !== token) return;
      if (owner) writeSync(owner, sync);
      else memorySync = sync;
    },
    now: () => Date.now(),
    filled,
  };

  const run = refreshEnrolled(owner, deps).then((result) => {
    if (result.ok) lastRefresh.set(key, Date.now());
    const later = result.done
      .catch((error: unknown) => log.warn("Enrolled list not finished:", error))
      .then(() => (owner ? storedEnrolledCourses(owner) : result.courses.map(toCourse)));
    return { ok: result.ok, courses: result.courses.map(toCourse), later };
  });
  running.set(key, run);
  // Joined until the whole run is over, so a second visit does not start another.
  void run
    .then((r) => r.later)
    .catch(() => undefined)
    .finally(() => running.delete(key));
  return run;
}
