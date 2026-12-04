// Recover list-only course fields (classrooms, participant_count) by id.
//
// `getCourseInfo` (/v1/course + session list) never returns those fields — they
// exist only on `/v2/course/list`. There is no by-id list endpoint, but keyword
// search with the numeric course id across all semesters returns the exact row.
// That is the recovery path for thin pins, cold opens, and live rows that only
// carry `session.course_id`.
//
// The course lists hold the current term only: an earlier term's course is on
// none of them, so with its term known nothing is asked (no endpoint gives its
// classrooms or participant count).

import { ApiClient, type CourseData, type CourseListResponse } from '@shared/services/apiClient'
import { termKeyOfOption } from '@common/termOptions'
import type { Course } from './useCourseList'
import { courseNumberOf } from './courseNumber'
import { createLogger } from '@shared/utils/logger'

const log = createLogger('lookupCourseById')

const apiClient = new ApiClient()

// In-flight dedupe: Session page + pin upgrade + concurrent tabs share one request.
const inflight = new Map<string, Promise<Course | null>>()

export type CourseListFetcher = (
  token: string,
  options: { semesters?: number[]; page?: number; pageSize?: number; keyword?: string },
) => Promise<CourseListResponse>

/**
 * True when the in-hand course is missing list-only classrooms. Classrooms drive
 * adaptive SSIM (综教/理教/研楼 → loose); if they are already present we skip
 * the list round-trip even when other fields are thin.
 */
export function needsListHydration(
  course: { classrooms?: { name: string }[] | null } | null | undefined,
): boolean {
  return !(course && Array.isArray(course.classrooms) && course.classrooms.length > 0)
}

/**
 * Map a list/search row to Course. Kept local (instead of importing
 * `transformCourseDataToCourse`) so this module stays free of the
 * useCourseList → courseSelection import chain and the app stores it loads,
 * which node-env unit tests cannot run.
 * Field mapping must stay in lockstep with useCourseList.
 */
function courseFromListRow(courseData: CourseData): Course {
  const professors = courseData.professors ? courseData.professors.join(', ') : 'Unknown'
  const semesterText = courseData.semester === '1' ? 'Fall' : 'Spring'
  const imageUrl = courseData.image_url?.trim() || undefined
  return {
    id: String(courseData.id),
    title: courseData.name_zh,
    titleEn: courseData.name_en,
    number: courseNumberOf(courseData.number),
    instructor: professors,
    time: `${courseData.school_year} ${semesterText}`,
    professors: courseData.professors,
    classrooms: courseData.classrooms,
    school_year: courseData.school_year,
    semester: courseData.semester,
    college_name: courseData.college_name,
    participant_count: courseData.participant_count,
    imageUrl,
  }
}

/** Exact-id match on a list page. Keyword search can return extras — never take first hit. */
export function pickCourseFromList(courseId: string, rows: CourseData[] | null | undefined): Course | null {
  const want = String(courseId)
  const hit = (rows ?? []).find((row) => String(row.id) === want)
  return hit ? courseFromListRow(hit) : null
}

/** The current term's key (`2026-2027-1`), or null when it cannot be read. */
async function currentTermKey(): Promise<string | null> {
  try {
    const [current] = await apiClient.getAvailableSemesters()
    return current ? termKeyOfOption(current) : null
  } catch {
    return null
  }
}

export interface LookupCourseOptions {
  /** The course's term key when the caller knows it (`courseTermKey`); an earlier term asks nothing. */
  term?: string | null
  fetchList?: CourseListFetcher
  /** The current term's key; tests inject it. */
  currentTerm?: () => Promise<string | null>
}

/**
 * Look up the full list-shaped course for `courseId` via
 * `GET /v2/course/list?keyword=<id>` with no semester filter (all semesters).
 * Soft-fails to `null` on network/API errors or no exact match, and is `null`
 * without a request for a course whose `term` is before the current one.
 * An unknown term (or current term) asks.
 */
export async function lookupCourseById(
  token: string,
  courseId: string | number | null | undefined,
  options: LookupCourseOptions = {},
): Promise<Course | null> {
  const id = courseId == null ? '' : String(courseId).trim()
  if (!token || !id) return null
  const fetchList = options.fetchList ?? ((t, o) => apiClient.getCourseList(t, o))

  if (options.term) {
    const current = await (options.currentTerm ?? currentTermKey)()
    if (current !== null && options.term < current) return null
  }

  const existing = inflight.get(id)
  if (existing) return existing

  const promise = (async (): Promise<Course | null> => {
    try {
      const response = await fetchList(token, {
        keyword: id,
        // Empty = all semesters (Search page documents the same semantics).
        semesters: [],
        page: 1,
        pageSize: 16,
      })
      return pickCourseFromList(id, response.data)
    } catch (error) {
      log.warn('Course list lookup failed:', id, error)
      return null
    } finally {
      inflight.delete(id)
    }
  })()

  inflight.set(id, promise)
  return promise
}

/** Test-only: clear the in-flight map between cases. */
export function __resetLookupInflightForTests(): void {
  inflight.clear()
}
