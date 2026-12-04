/**
 * The registrar's course number of a Yanhekt course, by course id.
 *
 * Slide metadata keeps the number (Yanhekt `number`, Yanhe 2.0 `kcwybm`) for every
 * extraction, but the player only holds the course id, so the metadata writer
 * asks here and adds it afterwards. A current-term course: one list call
 * (`/v2/course/list?keyword=<id>`), the id checked on the row. The course
 * lists hold the current term only, so an earlier term's course (or one the
 * list does not give) is read from the Index by id. Answers are remembered for
 * the page's lifetime.
 */
import { getCourseList, isEarlierTermCourse, type CourseListResponse } from "./api";
import { searchIndex, type IndexSearchResponse } from "./indexApi";
import { createLogger } from "./logger";

const log = createLogger("CourseNumber");

type ListCourses = (token: string, keyword: string) => Promise<Pick<CourseListResponse, "data">>;
type SearchIndexById = (id: string) => Promise<Pick<IndexSearchResponse, "results">>;
type IsEarlier = (courseId: string, token: string, term?: string | null) => Promise<boolean>;

const listByKeyword: ListCourses = (token, keyword) =>
  getCourseList(token, { keyword, page: 1, pageSize: 16 });

const indexById: SearchIndexById = (id) => searchIndex(id, null);

export function createCourseNumberLookup(
  listCourses: ListCourses = listByKeyword,
  searchById: SearchIndexById = indexById,
  isEarlier: IsEarlier = isEarlierTermCourse,
) {
  /** Course id → its number ('' when there is none). Failures are not kept. */
  const known = new Map<string, Promise<string>>();

  const text = (value: unknown): string => (value === undefined || value === null ? "" : String(value).trim());

  const fromIndex = async (courseId: string): Promise<string> => {
    const { results } = await searchById(courseId);
    return text(results.find((course) => String(course.id) === courseId)?.number);
  };

  const ask = async (token: string, courseId: string, term: string | null): Promise<string> => {
    if (await isEarlier(courseId, token, term)) return fromIndex(courseId);
    // The keyword also matches numbers, codes and teacher badges, so the id is checked.
    const listed = await listCourses(token, courseId);
    const row = (listed.data ?? []).find((course) => String(course.id) === courseId);
    // Not listed: an earlier term's course whose term was not known.
    return row ? text(row.number) : fromIndex(courseId);
  };

  /**
   * The number, or null when it cannot be had now (no sign-in, no answer, no
   * such course). `term` is the course's term key when the caller knows it.
   */
  return async function numberOf(courseId: string, token: string | null, term: string | null = null): Promise<string | null> {
    if (!/^\d{1,12}$/.test(courseId) || !token) return null;
    let pending = known.get(courseId);
    if (!pending) {
      pending = ask(token, courseId, term);
      known.set(courseId, pending);
      pending.catch(() => known.delete(courseId));
    }
    try {
      return (await pending) || null;
    } catch (error) {
      log.debug("Course number lookup failed:", error instanceof Error ? error.message : error);
      return null;
    }
  };
}

export const courseNumberOf = createCourseNumberLookup();
