import { courseTermKey, getCourseDetailIfAvailable, getCourseList, isEarlierTermCourse } from "../lib/api";
import { plainEnrolled } from "../lib/enrolledList";
import type { TwinLookup } from "../lib/enrolledRefresh";
import { IndexError, searchIndex } from "../lib/indexApi";
import { findYanhe2CourseByCode } from "../lib/yanhe2Api";
import type { Yanhe2Course } from "../lib/yanhe2Courses";
import type { Yanhe2CourseKey } from "../lib/yanhe2Search";

// Shared by the enrolled list and Subscribed: a course's twin on the other
// site, both ways, and a thin row filled from Yanhekt's course detail.
//
// - Yanhe 2.0 → Yanhekt (`findTwin`): by registrar number through the Index.
// - Yanhekt → Yanhe 2.0 (`findYanhe2Twin`): by registrar number through aita's
//   course search, like the desktop app's `Yanhe2TwinResolver.findYanhe2Course`.

/** The card fields `fillDetail` fills. */
interface DetailRow {
  id: string;
  title: string;
  titleEn?: string;
  instructor?: string;
  professors?: string[];
  college_name?: string;
  imageUrl?: string;
  school_year?: string;
  semester?: string;
}

/** Fill a thin row in place from Yanhekt's course detail. */
export async function fillDetail(row: DetailRow, token: string): Promise<void> {
  const detail = await getCourseDetailIfAvailable(row.id, token, courseTermKey(row));
  row.title = row.title || detail.title;
  row.titleEn = row.titleEn || detail.title_en;
  row.professors = row.professors ?? detail.professors;
  row.instructor = row.instructor || detail.professors?.join(", ") || undefined;
  row.college_name = row.college_name || detail.college_name;
  row.imageUrl = row.imageUrl || detail.image_url;
}

/** The Yanhekt course with this registrar number in that term, from the Index. */
export async function findTwin(number: string, term: string, token: string, owner: string): Promise<TwinLookup> {
  try {
    const key = number.trim().toLowerCase();
    const { results } = await searchIndex(number.trim(), term);
    const matches = results.filter((r) => r.number !== null && r.number.trim().toLowerCase() === key);
    if (matches.length !== 1) return { kind: "missing" };
    const [hit] = matches;
    const [, schoolYear = "", semester = ""] = /^(\d{4}-\d{4})-([12])$/.exec(hit.term ?? term) ?? [];
    const row = plainEnrolled({
      id: String(hit.id),
      title: hit.name,
      number: hit.number ?? number,
      professors: [...hit.teachers],
      instructor: hit.teachers.join(", ") || undefined,
      school_year: schoolYear || undefined,
      semester: semester || undefined,
      owner,
    });
    try {
      await fillDetail(row, token);
    } catch {
      // The Index row is enough to show.
    }
    return { kind: "found", course: row };
  } catch (error) {
    // No answer is asked again later; any other refusal means no such course.
    return error instanceof IndexError && error.code !== "network" ? { kind: "missing" } : { kind: "unknown" };
  }
}


/** What a Yanhekt course row may already know of itself. */
export interface Yanhe2TwinSource {
  id: string;
  title?: string;
  number?: string | number | null;
  professors?: string[];
  school_year?: string | number | null;
  semester?: string | number | null;
}

export type Yanhe2TwinLookup = { kind: "found"; course: Yanhe2Course } | { kind: "missing" } | { kind: "unknown" };

const numberOf = (value: unknown): string => (value === undefined || value === null ? "" : String(value).trim());

/**
 * The number, name, teachers and term aita is searched by. From the row when
 * it has them all; else the Index by id (every term, no sign-in), then
 * Yanhekt's list by id, only for a course not known to be from an earlier term
 * (the lists hold the current term only). Null when none of them has a number
 * for it; `unknown` when nothing could be asked.
 */
async function yanhe2KeyOf(row: Yanhe2TwinSource, token: string): Promise<Yanhe2CourseKey | null | "unknown"> {
  const term = courseTermKey(row);
  const number = numberOf(row.number);
  if (number && row.title && term) {
    return { courseCode: number, title: row.title, teachers: row.professors ?? [], termName: term };
  }
  const id = String(row.id);
  let asked = false;
  try {
    const { results } = await searchIndex(id, null);
    asked = true;
    const hit = results.find((r) => String(r.id) === id);
    if (hit?.number) return { courseCode: hit.number.trim(), title: hit.name, teachers: [...hit.teachers], termName: hit.term ?? term ?? "" };
  } catch (error) {
    // An Index refusal is an answer (not there); only no answer at all is not.
    if (error instanceof IndexError && error.code !== "network") asked = true;
  }
  if (await isEarlierTermCourse(id, token, term)) return asked ? null : "unknown";
  try {
    const listed = await getCourseList(token, { keyword: id, semesters: [], page: 1, pageSize: 16 });
    asked = true;
    const hit = (listed.data ?? []).find((r) => String(r.id) === id);
    const code = numberOf(hit?.number);
    if (hit && code) {
      return {
        courseCode: code,
        title: hit.name_zh,
        teachers: hit.professors ?? [],
        termName: courseTermKey(hit) ?? "",
      };
    }
  } catch {
    // Counted below.
  }
  return asked ? null : "unknown";
}

/**
 * Yanhekt → Yanhe 2.0: the Yanhe 2.0 course with this Yanhekt course's
 * registrar number. `missing` is an answer (no number, or aita has no such
 * course); `unknown` is no answer, to ask again later. A refused aita session
 * is `unknown` too: the caller decides whether the session is still good.
 */
export async function findYanhe2Twin(row: Yanhe2TwinSource, token: string, jwt: string): Promise<Yanhe2TwinLookup> {
  const key = await yanhe2KeyOf(row, token);
  if (key === "unknown") return { kind: "unknown" };
  if (!key) return { kind: "missing" };
  const found = await findYanhe2CourseByCode(jwt, key);
  if (found.kind !== "ok") return { kind: "unknown" };
  return found.data ? { kind: "found", course: found.data } : { kind: "missing" };
}
