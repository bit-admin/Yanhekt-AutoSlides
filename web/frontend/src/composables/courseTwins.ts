import { courseTermKey, getCourseDetailIfAvailable } from "../lib/api";
import { plainEnrolled } from "../lib/enrolledList";
import type { TwinLookup } from "../lib/enrolledRefresh";
import { IndexError, searchIndex } from "../lib/indexApi";

// Shared by the enrolled list and Subscribed: a Yanhe 2.0 course's Yanhekt
// twin, by registrar number through the Index, and a thin row filled from
// Yanhekt's course detail.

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

