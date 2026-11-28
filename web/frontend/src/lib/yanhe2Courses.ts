/**
 * Yanhe 2.0 course rows: My Courses (`account-profile/course`) and one course
 * (`get-course-detail`). Port of the parsers in the desktop app's
 * main/platform/yanhe2/yanhe2Curriculum.ts, without the sessions (the web
 * only needs a course's term and registrar number). Pure.
 *
 * Bodies carry teacher badges and more than this needs: only these fields
 * leave the module, and bodies are never logged.
 */

export interface Yanhe2Course {
  courseId: string;
  title: string;
  /** `2026-2027` and `1` / `2` when the row carried them. */
  schoolYear: string;
  semester: string;
  /** `kcwybm`, the key that links a course to its Yanhekt twin. */
  courseCode: string;
}

/** A Yanhe 2.0 session, as far as finding a Yanhekt lecture's twin needs it. */
export interface Yanhe2SessionTime {
  /** aita session id (`sub_id`). */
  subId: string;
  /** Scheduled start, epoch seconds; 0 when upstream gave none. */
  startAt: number;
}

export interface Yanhe2CoursePage {
  courses: Yanhe2Course[];
  /** How many rows the page held, parsed or not, so paging can tell the last page. */
  rows: number;
  total: number;
}

type Row = Record<string, unknown>;

const isRow = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): string =>
  typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";

/** `information` is a JSON string holding the term fields and `kcwybm`. */
function parseInformation(value: unknown): { schoolYear: string; semester: string; courseCode: string } {
  let info: unknown = value;
  if (typeof value === "string") {
    try {
      info = JSON.parse(value);
    } catch {
      info = null;
    }
  }
  if (!isRow(info)) return { schoolYear: "", semester: "", courseCode: "" };
  return { schoolYear: text(info.kkxn), semester: text(info.kkxq), courseCode: text(info.kcwybm) };
}

/**
 * The school year and semester of a course row. `information` names them on
 * most rows, but every 2025-2026-1 course carries only `{"zhiyuan_id"}` there,
 * so the term's own name (`2025-2026-1`) fills in what is missing.
 */
export function termFieldsOf(information: unknown, termName: unknown): ReturnType<typeof parseInformation> {
  const info = parseInformation(information);
  if (info.schoolYear && info.semester) return info;
  const named = /^(\d{4}-\d{4})-([12])$/.exec(text(termName));
  return named ? { ...info, schoolYear: named[1], semester: named[2] } : info;
}

/**
 * `{code:1000, params:{result:{data, total}}}`, rows in PascalCase. `Id` is a
 * number here and a string everywhere else, so it is stringified.
 */
export function parseCourseList(body: unknown): Yanhe2CoursePage | null {
  if (!isRow(body) || body.code !== 1000 || !isRow(body.params) || !isRow(body.params.result)) return null;
  const { data, total } = body.params.result;
  if (!Array.isArray(data)) return null;
  const courses: Yanhe2Course[] = [];
  for (const row of data) {
    if (!isRow(row)) continue;
    const courseId = text(row.Id);
    if (!/^\d{1,12}$/.test(courseId)) continue;
    courses.push({ courseId, title: text(row.Title), ...termFieldsOf(row.information, row.TermName) });
  }
  const count = Number(total);
  return { courses, rows: data.length, total: Number.isFinite(count) ? count : data.length };
}

/** `{code:0, data}`: the course itself, sessions left out. */
export function parseCourseDetail(body: unknown): Yanhe2Course | null {
  if (!isRow(body) || body.code !== 0 || !isRow(body.data)) return null;
  const data = body.data;
  const courseId = text(data.id);
  if (!courseId) return null;
  const info = termFieldsOf(data.information, data.term_name);
  return {
    courseId,
    title: text(data.title),
    schoolYear: info.schoolYear,
    semester: info.semester,
    // `course_code` on this call is a shortened form; `kcwybm` is the real key.
    courseCode: text(data.kcwybm) || info.courseCode,
  };
}

const seconds = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/**
 * `sub_list[year][month][week of that month] = [session, …]`, and `[]` for a
 * course with no sessions. Walked without trusting the depth: anything with a
 * session's `id` and `class_begin` is a session.
 */
function collectSessions(node: unknown, out: Row[], depth = 0): void {
  if (depth > 6) return;
  if (Array.isArray(node)) {
    for (const entry of node) collectSessions(entry, out, depth + 1);
  } else if (isRow(node)) {
    if ("class_begin" in node && "id" in node) out.push(node);
    else for (const entry of Object.values(node)) collectSessions(entry, out, depth + 1);
  }
}

/**
 * The sessions of a `get-course-detail` answer, oldest first. An empty
 * `sub_list` is a real answer (no meetings attached), not a failure.
 */
export function parseCourseSessions(body: unknown): Yanhe2SessionTime[] | null {
  if (!isRow(body) || body.code !== 0 || !isRow(body.data)) return null;
  const rows: Row[] = [];
  collectSessions(body.data.sub_list, rows);
  const sessions: Yanhe2SessionTime[] = [];
  for (const row of rows) {
    const subId = text(row.id);
    if (!/^\d{1,12}$/.test(subId)) continue;
    sessions.push({ subId, startAt: seconds(row.class_begin) });
  }
  return sessions.sort((a, b) => a.startAt - b.startAt || a.subId.localeCompare(b.subId));
}
