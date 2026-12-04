// Recover list-only course fields (classrooms, participant_count) by id.
//
// Ported from the desktop app's features/course/lookupCourseById.ts.
// `getCourseInfo` never returns those fields — they exist only on
// `/v2/course/list`. Keyword search with the numeric course id across all
// semesters returns the exact row (no dedicated by-id list endpoint).
//
// The course lists hold the current term only: an earlier term's course is on
// none of them, so for one known to be earlier nothing is asked (no endpoint
// gives its classrooms or participant count).

import { getCourseList, isEarlierTermCourse, type CourseData, type CourseListResponse } from "../lib/api";
import type { Course } from "./useCourseList";
import { createLogger } from "../lib/logger";

const log = createLogger("lookupCourseById");

// In-flight dedupe: Session page + subscribe upgrade + concurrent routes share
// one request per id.
const inflight = new Map<string, Promise<Course | null>>();

export type CourseListFetcher = (
  token: string,
  options: { semesters?: number[]; page?: number; pageSize?: number; keyword?: string },
) => Promise<CourseListResponse>;

/**
 * True when the in-hand course is missing list-only classrooms. Classrooms drive
 * adaptive SSIM; if they are already present we skip the list round-trip.
 */
export function needsListHydration(
  course: { classrooms?: { name: string }[] | null } | null | undefined,
): boolean {
  return !(course && Array.isArray(course.classrooms) && course.classrooms.length > 0);
}

/**
 * Map a list/search row to Course. Local copy of useCourseList's
 * `transformCourseDataToCourse` so this module does not import the composable
 * (and its navigation side effects). Keep field mapping in lockstep.
 */
function courseFromListRow(courseData: CourseData): Course {
  const professors = courseData.professors ? courseData.professors.join(", ") : "Unknown";
  const semesterText = courseData.semester === "1" ? "Fall" : "Spring";
  const imageUrl = courseData.image_url?.trim() || undefined;
  return {
    id: String(courseData.id),
    title: courseData.name_zh,
    titleEn: courseData.name_en,
    instructor: professors,
    time: `${courseData.school_year} ${semesterText}`,
    professors: courseData.professors,
    classrooms: courseData.classrooms,
    school_year: courseData.school_year,
    semester: courseData.semester,
    college_name: courseData.college_name,
    participant_count: courseData.participant_count,
    imageUrl,
  };
}

/** Exact-id match on a list page. Keyword search can return extras. */
export function pickCourseFromList(
  courseId: string,
  rows: CourseData[] | null | undefined,
): Course | null {
  const want = String(courseId);
  const hit = (rows ?? []).find((row) => String(row.id) === want);
  return hit ? courseFromListRow(hit) : null;
}

export interface LookupCourseOptions {
  /** The course's term key when the caller knows it (`courseTermKey`). */
  term?: string | null;
  fetchList?: CourseListFetcher;
  /** Tests inject it; the default is `api.ts`'s earlier-term rule (term, or an expiry seen on this page). */
  isEarlier?: (courseId: string, token: string, term?: string | null) => Promise<boolean>;
}

/**
 * Look up the full list-shaped course for `courseId` via
 * `GET /v2/course/list?keyword=<id>` with no semester filter (all semesters).
 * Soft-fails to `null` on network/API errors or no exact match, and is `null`
 * without a request for a course known to be from an earlier term.
 */
export async function lookupCourseById(
  token: string,
  courseId: string | number | null | undefined,
  options: LookupCourseOptions = {},
): Promise<Course | null> {
  const id = courseId == null ? "" : String(courseId).trim();
  if (!token || !id) return null;
  const fetchList = options.fetchList ?? getCourseList;
  if (await (options.isEarlier ?? isEarlierTermCourse)(id, token, options.term)) return null;

  const existing = inflight.get(id);
  if (existing) return existing;

  const promise = (async (): Promise<Course | null> => {
    try {
      const response = await fetchList(token, {
        keyword: id,
        // Empty = all semesters.
        semesters: [],
        page: 1,
        pageSize: 16,
      });
      return pickCourseFromList(id, response.data);
    } catch (error) {
      log.warn("Course list lookup failed:", id, error);
      return null;
    } finally {
      inflight.delete(id);
    }
  })();

  inflight.set(id, promise);
  return promise;
}

/** Test-only: clear the in-flight map between cases. */
export function __resetLookupInflightForTests(): void {
  inflight.clear();
}
