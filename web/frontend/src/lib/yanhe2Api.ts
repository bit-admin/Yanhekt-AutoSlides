/**
 * Yanhe 2.0 (aita.yanhekt.cn) API client. The transport is a fetch to this
 * site's Worker proxy (/api/yanhe2/*), which forwards the JWT to aita; the
 * paths it may reach are the table in the Worker's `lib/yanhe2Endpoints.ts`.
 * Answers are judged like the desktop app's (`yanhe2Http.ts`): a 401/403 is a
 * refused session, anything else that is not JSON is a failure.
 *
 * Bodies carry names and phone numbers: parse them into the fields a caller
 * needs and never log them.
 */
import {
  buildYanhe2Session,
  decodeYanhe2Claims,
  parseInfoSimple,
  type Yanhe2Profile,
  type Yanhe2Session,
} from "../../../shared/yanhe2Session";
import { parseCourseDetail, parseCourseList, parseCourseSessions, type Yanhe2Course, type Yanhe2SessionTime } from "./yanhe2Courses";
import { parseYanhe2Slides, type Yanhe2Slide } from "./yanhe2Slides";
import { parseYanhe2Transcript, type Yanhe2TranscriptLine } from "./yanhe2Transcript";
import { parseBookmarkPage, parseBookmarkWrite, type Yanhe2Bookmark } from "./yanhe2Bookmarks";
import { identityKey } from "./identityKey";
import { workerFetch } from "./workerFetch";
import {
  findCourseByCode,
  parseCourseSearch,
  parseTerms,
  type Yanhe2CourseKey,
  type Yanhe2CourseSearchPage,
  type Yanhe2CourseSearchQuery,
  type Yanhe2Term,
} from "./yanhe2Search";

const PROXY_BASE = "/api/yanhe2";

export type Yanhe2Fetched<T> =
  | { kind: "ok"; data: T }
  /** 401/403: aita does not accept the session (or the proxy refused its shape). */
  | { kind: "rejected" }
  /** No answer: offline, or the Worker could not reach aita. */
  | { kind: "network" }
  | { kind: "failed" };

async function getYanhe2(jwt: string, path: string, params: Record<string, string> = {}): Promise<Yanhe2Fetched<unknown>> {
  const query = new URLSearchParams(params).toString();
  let response: Response;
  try {
    response = await workerFetch(`${PROXY_BASE}${path}${query ? `?${query}` : ""}`, {
      headers: { Authorization: `Bearer ${jwt}`, Accept: "application/json" },
      cache: "no-store",
    });
  } catch {
    return { kind: "network" };
  }
  if (response.status === 401 || response.status === 403) return { kind: "rejected" };
  if (response.status === 502 || response.status === 504) return { kind: "network" };
  if (!response.ok) return { kind: "failed" };
  try {
    const data: unknown = await response.json();
    return data && typeof data === "object" ? { kind: "ok", data } : { kind: "failed" };
  } catch {
    return { kind: "failed" };
  }
}

/** infosimple: whether aita accepts the session, and the ids later requests need. */
export async function getYanhe2Profile(jwt: string): Promise<Yanhe2Fetched<Yanhe2Profile>> {
  const result = await getYanhe2(jwt, "/userapi/v1/infosimple");
  if (result.kind !== "ok") return result;
  const profile = parseInfoSimple(result.data);
  // A 200 whose envelope says no is a refusal too.
  return profile ? { kind: "ok", data: profile } : { kind: "rejected" };
}

export type Yanhe2Verification =
  | { status: "verified"; session: Yanhe2Session }
  /** Not a JWT, or one without an account and expiry. */
  | { status: "unreadable" }
  | { status: "expired" }
  | { status: "rejected" }
  /** aita accepted it, but for another account than the Yanhekt sign-in. */
  | { status: "account_mismatch" }
  /** aita could not be asked, or answered with an error: nothing is known. */
  | { status: "unavailable" };

/**
 * Check a Yanhe 2.0 JWT with infosimple, for the Yanhekt account `badge`.
 * The JWT's `account` must be that badge, as in the campus sign-in.
 */
export async function verifyYanhe2(jwt: string, badge: Promise<string>, now = Date.now()): Promise<Yanhe2Verification> {
  const claims = decodeYanhe2Claims(jwt);
  if (!claims) return { status: "unreadable" };
  if (claims.expiresAt <= now) return { status: "expired" };
  // The Yanhekt check first: until it has answered, this visit has not
  // confirmed a sign-in, and the Yanhe 2.0 request should not go before it.
  const account = await badge;
  const profile = await getYanhe2Profile(jwt);
  if (profile.kind === "network" || profile.kind === "failed") return { status: "unavailable" };
  if (profile.kind === "rejected") return { status: "rejected" };
  if (!account || claims.account !== account) return { status: "account_mismatch" };
  const session = buildYanhe2Session(jwt, claims.account, claims.expiresAt, profile.data);
  return session ? { status: "verified", session } : { status: "expired" };
}

const MY_COURSES_PAGE_SIZE = 50;
/** Nobody is enrolled in a thousand courses; this only stops a server that never says "done". */
const MY_COURSES_MAX_PAGES = 20;

/** My Courses: every enrolled course, past terms included, in the server's order. */
export async function getYanhe2MyCourses(jwt: string): Promise<Yanhe2Fetched<Yanhe2Course[]>> {
  const courses: Yanhe2Course[] = [];
  const seen = new Set<string>();
  let rows = 0;
  for (let page = 1; page <= MY_COURSES_MAX_PAGES; page++) {
    // `force_mycourse=1` is what makes this the enrolled list: without it a
    // course whose player was merely opened is mixed in.
    const fetched = await getYanhe2(jwt, "/vlabpassportapi/v1/account-profile/course", {
      force_mycourse: "1",
      nowpage: String(page),
      "per-page": String(MY_COURSES_PAGE_SIZE),
    });
    if (fetched.kind !== "ok") return fetched;
    const parsed = parseCourseList(fetched.data);
    if (!parsed) return { kind: "failed" };
    for (const course of parsed.courses) {
      if (seen.has(course.courseId)) continue;
      seen.add(course.courseId);
      courses.push(course);
    }
    rows += parsed.rows;
    if (parsed.rows === 0 || rows >= parsed.total) break;
  }
  return { kind: "ok", data: courses };
}

/** One course, for its registrar number when My Courses left it out. */
export async function getYanhe2Course(jwt: string, courseId: string): Promise<Yanhe2Fetched<Yanhe2Course>> {
  const fetched = await getYanhe2(jwt, "/courseapi/v3/multi-search/get-course-detail", { course_id: courseId });
  if (fetched.kind !== "ok") return fetched;
  const course = parseCourseDetail(fetched.data);
  return course ? { kind: "ok", data: course } : { kind: "failed" };
}

/** One course's sessions, for the one a Yanhekt lecture is. Same call as `getYanhe2Course`. */
export async function getYanhe2CourseSessions(jwt: string, courseId: string): Promise<Yanhe2Fetched<Yanhe2SessionTime[]>> {
  const fetched = await getYanhe2(jwt, "/courseapi/v3/multi-search/get-course-detail", { course_id: courseId });
  if (fetched.kind !== "ok") return fetched;
  const sessions = parseCourseSessions(fetched.data);
  return sessions ? { kind: "ok", data: sessions } : { kind: "failed" };
}

/** The slides aita detected on one session's screen recording; empty when it has none. One call, every row. */
export async function getYanhe2Slides(jwt: string, courseId: string, subId: string): Promise<Yanhe2Fetched<Yanhe2Slide[]>> {
  const fetched = await getYanhe2(jwt, "/pptnote/v1/schedule/search-ppt", { course_id: courseId, sub_id: subId });
  if (fetched.kind !== "ok") return fetched;
  const slides = parseYanhe2Slides(fetched.data);
  return slides ? { kind: "ok", data: slides } : { kind: "failed" };
}

/** One session's speech transcript; empty when it has none (yet). */
export async function getYanhe2Transcript(jwt: string, subId: string): Promise<Yanhe2Fetched<Yanhe2TranscriptLine[]>> {
  const fetched = await getYanhe2(jwt, "/courseapi/v3/web-socket/search-trans-result", { sub_id: subId, format: "json" });
  if (fetched.kind !== "ok") return fetched;
  const lines = parseYanhe2Transcript(fetched.data);
  return lines ? { kind: "ok", data: lines } : { kind: "failed" };
}

const BOOKMARK_PAGE_SIZE = 50;
const BOOKMARK_MAX_PAGES = 20;

/** 「我的收藏」: every bookmarked course, all pages. */
export async function getYanhe2Bookmarks(jwt: string): Promise<Yanhe2Fetched<Yanhe2Bookmark[]>> {
  const all: Yanhe2Bookmark[] = [];
  let seen = 0;
  for (let page = 1; page <= BOOKMARK_MAX_PAGES; page++) {
    const fetched = await getYanhe2(jwt, "/courseapi/v3/course-collect/lists", {
      course_title: "",
      page: String(page),
      "per-page": String(BOOKMARK_PAGE_SIZE),
    });
    if (fetched.kind !== "ok") return fetched;
    const parsed = parseBookmarkPage(fetched.data);
    if (!parsed) return { kind: "failed" };
    all.push(...parsed.rows);
    seen += parsed.count;
    if (parsed.count < BOOKMARK_PAGE_SIZE || seen >= parsed.total) break;
  }
  return { kind: "ok", data: all };
}

/** Bookmark a course (`on`) or remove its bookmark. A GET that writes. */
export async function setYanhe2Bookmark(jwt: string, courseId: string, on: boolean): Promise<Yanhe2Fetched<true>> {
  const params: Record<string, string> = { course_id: courseId };
  if (!on) params.cancel = "1";
  const fetched = await getYanhe2(jwt, "/courseapi/v3/course-collect/down", params);
  if (fetched.kind !== "ok") return fetched;
  return parseBookmarkWrite(fetched.data) ? { kind: "ok", data: true } : { kind: "failed" };
}

/** aita's tenant, as a query parameter; the Worker sends the same one as the `tenant-id` header. */
const AITA_TENANT = "21";
/** The term list changes twice a year; one read serves a whole sync. */
const TERMS_TTL_MS = 10 * 60 * 1000;
const termsRead = new Map<string, { at: number; data: Yanhe2Term[] }>();

/** The terms aita knows (fall and spring only). Kept for a while per session; failures are not kept. */
export async function getYanhe2Terms(jwt: string, now = Date.now()): Promise<Yanhe2Fetched<Yanhe2Term[]>> {
  const key = identityKey(jwt);
  const kept = termsRead.get(key);
  if (kept && now - kept.at < TERMS_TTL_MS) return { kind: "ok", data: kept.data };
  const fetched = await getYanhe2(jwt, "/courseapi/v2/schedule/search-term", { tenant: AITA_TENANT });
  if (fetched.kind !== "ok") return fetched;
  const data = parseTerms(fetched.data);
  if (!data) return { kind: "failed" };
  termsRead.set(key, { at: now, data });
  return { kind: "ok", data };
}

/** One page of aita's catalogue by course or teacher name, in one term or every term. */
export async function searchYanhe2Courses(
  jwt: string,
  query: Yanhe2CourseSearchQuery,
  pageSize: number,
): Promise<Yanhe2Fetched<Yanhe2CourseSearchPage>> {
  const params: Record<string, string> = {
    tenant: AITA_TENANT,
    // Matches course names and teacher names; empty lists everything.
    title: query.keyword,
    page: String(query.page),
    per_page: String(pageSize),
  };
  // The bare id. The `_42_` form a course row stores matches nothing.
  if (query.termId !== null) params.term = String(query.termId);
  const fetched = await getYanhe2(jwt, "/courseapi/v3/multi-search/get-course-list", params);
  if (fetched.kind !== "ok") return fetched;
  const data = parseCourseSearch(fetched.data);
  return data ? { kind: "ok", data } : { kind: "failed" };
}

/** The Yanhe 2.0 course with this registrar number (null: aita has none). See `findCourseByCode`. */
export function findYanhe2CourseByCode(jwt: string, key: Yanhe2CourseKey): Promise<Yanhe2Fetched<Yanhe2Course | null>> {
  return findCourseByCode(
    {
      terms: () => getYanhe2Terms(jwt),
      search: (query, pageSize) => searchYanhe2Courses(jwt, query, pageSize),
    },
    key,
  );
}

/** Test hook: forget the kept term lists. */
export function clearYanhe2TermsForTests(): void {
  termsRead.clear();
}
