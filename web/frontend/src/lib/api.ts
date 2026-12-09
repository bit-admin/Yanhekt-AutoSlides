/**
 * Yanhekt data API client. Ported from the AutoSlides desktop app
 * (autoslides/src/main/platform/apiClient.ts); the transport is a fetch to
 * this site's Worker proxy (/api/yanhekt/*), which injects the signature
 * headers and forwards to cbiz.yanhekt.cn.
 */
import type { LoginResponse, YanhektUser } from "../../../shared/login";
import { parseUserProgress, progressBucket, resumePositionFor } from "./watchProgress";
import { cached, invalidate } from "./requestCache";
import { indexSessionIds } from "./indexApi";
import { identityKey } from "./identityKey";
import { workerFetch } from "./workerFetch";


export type UserData = YanhektUser;

export interface TokenVerificationResult {
  valid: boolean;
  userData: UserData | null;
  networkError?: boolean;
}

export interface LiveStream {
  // The BROADCAST id (what /live/<id> refers to), not a course id.
  id: string;
  live_id?: string;
  title: string;
  subtitle?: string;
  status: number; // 0=ended, 1=live, 2=upcoming
  schedule_started_at: string;
  schedule_ended_at: string;
  participant_count?: number;
  // Cover art from the live list. Prefer `img`; nested course.image_url is a
  // secondary source and is often "".
  img?: string;
  course?: {
    id?: number | string;
    image_url?: string;
    /** Only on `GET /v1/live?id=` detail — list rows carry no classrooms at
     *  all, and their `course` object has no `id` either. */
    classrooms?: Array<{ name: string }>;
    /** Also detail-only. This is the single source of an English title for a
     *  live broadcast; list rows have no `name_en` anywhere. Display only. */
    name_en?: string;
  };
  session?: {
    /** The session id. Only on `GET /v1/live?id=` detail; list rows lack it. */
    id?: number | string;
    // The real course id behind this broadcast (present on every sampled live
    // row, unlike the partial sibling `course` object).
    course_id?: number | string;
    professor?: {
      name: string;
    };
    section_group_title?: string;
  };
  target?: string; // Camera stream URL
  target_vga?: string; // Screen stream URL
}

export interface LiveListResponse {
  data: LiveStream[];
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
}

export interface CourseData {
  id: string;
  name_zh: string;
  /** English course name. Present on /v2/course/list and /v1/course; often absent.
   *  Display only — never let it reach a folder key, note title, or slide metadata. */
  name_en?: string;
  professors: string[];
  classrooms: { name: string }[];
  school_year: string;
  semester: string;
  college_name: string;
  participant_count: number;
  /** Course cover from Yanhekt (college banner or custom). Empty string = missing. */
  image_url?: string;
  /** Registrar's course number (Yanhe 2.0 `kcwybm`); kept in slide metadata. */
  number?: string | number | null;
}

export interface CourseListResponse {
  data: CourseData[];
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
}

/** Raw row from GET /v1/course/subscription/list (professors may be objects). */
export interface SubscriptionCourseRow {
  id: number | string;
  name_zh: string;
  /** English course name. Present on /v2/course/list and /v1/course; often absent.
   *  Display only — never let it reach a folder key, note title, or slide metadata. */
  name_en?: string;
  /** Registrar number (`kcwybm`), which links a course to its Yanhe 2.0 twin. */
  number?: string | number | null;
  professor_names?: string[];
  professors?: Array<{ name?: string } | string>;
  classrooms?: Array<{ name: string }>;
  participant_count?: number;
  college_name?: string;
  college?: { name?: string; image_url?: string };
  school_year?: string | number;
  semester?: string | number;
  image_url?: string;
}

export interface SubscriptionListResponse {
  data: SubscriptionCourseRow[];
  current_page: number;
  last_page: number;
  per_page: number | string;
  total: number;
}

export interface SessionData {
  id: string;
  session_id: string;
  video_id: string;
  title: string;
  duration: number;
  week_number: number;
  day: number;
  started_at: string;
  ended_at: string;
  main_url?: string;
  vga_url?: string;
  /** This account's saved position, from `/v1` list rows' `user_progress`. */
  watched_seconds?: number;
}

export interface CourseInfoResponse {
  course_id: string;
  /** Chinese course name (name_zh). The canonical title — the IndexedDB folder key,
   *  slide metadata and managed note titles all derive from this one. */
  title: string;
  /** English course name (name_en), when the API supplied one. Display only. */
  title_en?: string;
  professor: string;
  professors?: string[];
  college_name?: string;
  school_year?: string;
  semester?: number | string;
  /** Cover from /v1/course; empty string treated as missing by callers. */
  image_url?: string;
  videos: SessionData[];
}

export interface SemesterOption {
  /** Our term key, e.g. `2025-2026-1` (school year start-end, semester 1 = autumn). */
  key: string;
  /**
   * Yanhekt's semester tag id. Only the current term has one: it is searched on
   * Yanhekt, every earlier term on the Index.
   */
  tagId: number | null;
  label: string;
  labelEn: string;
  schoolYear: number;
  semester: number;
}

/**
 * The oldest term the picker offers: autumn 2023, when this year's
 * fourth-year students started. The Index does not go further back.
 */
export const FIRST_TERM = { schoolYear: 2023, semester: 1 } as const;

export function termKey(schoolYear: number, semester: number): string {
  return `${schoolYear}-${schoolYear + 1}-${semester}`;
}

function termOption(schoolYear: number, semester: number, tagId: number | null): SemesterOption {
  return {
    key: termKey(schoolYear, semester),
    tagId,
    label: `${schoolYear}-${schoolYear + 1} ${semester === 1 ? "第一学期" : "第二学期"}`,
    labelEn: semester === 1 ? `${schoolYear} Fall` : `${schoolYear + 1} Spring`,
    schoolYear,
    semester,
  };
}

/** The current term (with its Yanhekt tag id) followed by every earlier one back to FIRST_TERM, newest first. */
export function termsThrough(current: { schoolYear: number; semester: number }, tagId: number): SemesterOption[] {
  const out = [termOption(current.schoolYear, current.semester, tagId)];
  let { schoolYear, semester } = current;
  for (;;) {
    if (semester === 2) semester = 1;
    else {
      schoolYear -= 1;
      semester = 2;
    }
    if (schoolYear < FIRST_TERM.schoolYear || (schoolYear === FIRST_TERM.schoolYear && semester < FIRST_TERM.semester)) break;
    out.push(termOption(schoolYear, semester, null));
  }
  return out;
}

/** A row of the Yanhekt tag tree; `/v1/tag/semester/default` returns one. */
interface SemesterTag {
  id: number;
  parent_id: number;
  name: string;
  param: string;
  sort: number;
}

interface BaseApiResponse {
  code: number | string;
  message: string;
}

interface CourseInfoApiResponse extends BaseApiResponse {
  data: {
    name_zh: string;
    // English course name, when the teacher filled it in. Frequently absent or a
    // placeholder — callers must fall back to name_zh.
    name_en?: string;
    professors: Array<{ name: string }>;
    school_year?: string;
    semester?: number | string;
    // Often empty ("") even when the nested college object is populated —
    // verified against the live API. NO classrooms / participant_count here;
    // those exist only in the course list/search responses (recover via
    // `lookupCourseById` — keyword = course id; current term only, the lists
    // never hold an earlier term's course).
    college_name?: string;
    college?: { name?: string; image_url?: string };
    image_url?: string;
  };
}

interface SessionListApiResponse extends BaseApiResponse {
  data: Array<{
    id: string;
    title: string;
    week_number: number;
    day: number;
    started_at: string;
    ended_at: string;
    /** `/v1` rows only: `[]` until this account has watched. */
    user_progress?: unknown;
    videos: Array<{
      id: string;
      duration: string;
      main: string;
      vga: string;
      /** Classroom mic `.aac`; present on `/v1` rows when the room recorded one. */
      audio?: string;
    }>;
  }>;
}

type SessionListRow = SessionListApiResponse["data"][number];

const PROXY_BASE = "/api/yanhekt";

/**
 * `12121028` 课程已过期 (since 2026-11-02, number or string): earlier terms'
 * course detail, session detail, `/v1/video` and `/v2` session list refuse
 * with it, signed in or not. The signed-in `/v1` session list still answers,
 * with playback URLs.
 */
class CourseExpiredError extends Error {}

/**
 * A course's term key (`2025-2026-1`) from its `school_year` (`2025-2026`, or
 * the start year) and `semester`, or null when either is missing.
 */
export function courseTermKey(course: { school_year?: string | number | null; semester?: string | number | null } | null | undefined): string | null {
  const year = Number(String(course?.school_year ?? "").slice(0, 4));
  const semester = Number(course?.semester);
  if (!Number.isInteger(year) || year < 2000 || (semester !== 1 && semester !== 2)) return null;
  return termKey(year, semester);
}

/**
 * The course a session or video belongs to, as the caller knows it (same
 * shape as the desktop's `CourseRef`). With `term` an earlier term's course
 * goes straight to its `/v1` list, without a request Yanhekt refuses: the web
 * has no local course index to look the term up in.
 */
export interface CourseRef {
  courseId?: string | null;
  /** A term key (`2025-2026-1`), from {@link courseTermKey}; null when unknown. */
  term?: string | null;
}

/** The current term's key (stored, see {@link getAvailableSemesters}); null when it cannot be read. */
async function currentTermKey(token: string): Promise<string | null> {
  try {
    return (await getAvailableSemesters(token))[0]?.key ?? null;
  } catch {
    return null;
  }
}

/**
 * Courses known to be from an earlier term on this page: a term before the
 * current one, or an expiry answer. Yanhekt refuses such a course's detail,
 * its `/v2` session list, its sessions by id and their `/v1/video`
 * (`12121028`), so none of those are asked; the signed-in `/v1` session list
 * is the one that answers.
 */
const earlierTermCourses = new Set<string>();

/** Whether a course is from an earlier term. `term` is the caller's term key when it knows it. */
export async function isEarlierTermCourse(courseId: string, token: string, term?: string | null): Promise<boolean> {
  const id = String(courseId);
  if (earlierTermCourses.has(id)) return true;
  if (!term) return false;
  const current = await currentTermKey(token);
  if (current === null || term >= current) return false;
  earlierTermCourses.add(id);
  return true;
}

/** Tests only: forget what earlier tests learned. */
export function forgetEarlierTermCourses(): void {
  earlierTermCourses.clear();
}

function noteExpired(courseId: string | undefined, error: unknown): void {
  if (courseId && error instanceof CourseExpiredError) earlierTermCourses.add(String(courseId));
}

function unwrapEnvelope<T>(data: BaseApiResponse & { data: T }): T {
  if (data.code !== 0 && data.code !== "0") {
    if (String(data.code) === "12121028") {
      throw new CourseExpiredError(`API error: ${data.message} (code: ${data.code})`);
    }
    switch (data.code) {
      case 13001001:
        throw new Error("Authentication failed, please check if token is valid");
      case 99151011:
        throw new Error("Remote server error or is temporarily down, please try again later");
      case 12111010:
        throw new Error("Course not found, please check if course ID is correct");
      default:
        throw new Error(`API error: ${data.message} (code: ${data.code})`);
    }
  }
  return data.data;
}

/**
 * How long a resolved GET may be reused, by upstream path prefix. Every entry
 * here is a Worker invocation saved: the proxy answers `no-store`, so without
 * this a nav ping-pong between two sidebar tabs re-fetches both lists each time.
 *
 * TTLs are deliberately short and per-endpoint rather than one global number —
 * the current term changes twice a year, a live list is not. Paths with no entry
 * (`/v1/user`, `/v1/video`) are never memoized; they still coalesce.
 */
const GET_TTL_MS: ReadonlyArray<readonly [prefix: string, ttlMs: number]> = [
  ["/v1/tag/semester/default", 60 * 60 * 1000],
  // Course detail is static within a session. This is what collapses the three
  // getCourseInfo runs a single lecture open used to make (session page, then
  // PlayerRoute, then PlaybackPage) into one.
  ["/v2/course/session/list", 5 * 60 * 1000],
  // The list the app reads. Must stay above /v1/course/session.
  ["/v1/course/session/list", 5 * 60 * 1000],
  ["/v1/course/subscription/list", 60 * 1000],
  ["/v2/course/private/list", 60 * 1000],
  ["/v2/course/list", 60 * 1000],
  // Never memoize: this hop carries `user_progress`, the account's live watch
  // position. A memo would resurrect a stale playhead when a lecture is
  // reopened. First match wins, so this must stay above the /v1/course rule.
  ["/v1/course/session", 0],
  ["/v1/course", 5 * 60 * 1000],
  // Live status genuinely changes while the user is looking at it.
  ["/v2/live/list", 30 * 1000],
  ["/v1/live", 30 * 1000],
];

/** First matching prefix wins, so ordering in GET_TTL_MS is load-bearing.
 *  Exported for api.test.ts. */
export function ttlFor(path: string): number {
  const hit = GET_TTL_MS.find(([prefix]) => path.startsWith(prefix));
  return hit ? hit[1] : 0;
}

/**
 * Cache key for a GET. The account rides in it (`identityKey`: a number per
 * token, never the token's text) so one account can never be served
 * another's data; sign-out additionally clears the whole cache.
 */
function cacheKey(path: string, token: string | null): string {
  return `GET ${path}|${identityKey(token)}`;
}

/**
 * Fetch through the Worker proxy and unwrap the {code, message, data} envelope.
 *
 * GETs are coalesced (a repeat click joins the in-flight request instead of
 * issuing a second one) and, where GET_TTL_MS allows, briefly memoized.
 */
async function request<T>(path: string, token: string | null): Promise<T> {
  return cached(cacheKey(path, token), ttlFor(path), () =>
    requestMethod<T>("GET", path, token),
  );
}

/** Method+body variant (POST/DELETE) — same envelope/error handling as GET. */
async function requestMethod<T>(
  method: string,
  path: string,
  token: string | null,
  body?: Record<string, unknown>,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  const response = await workerFetch(`${PROXY_BASE}${path}`, init);
  if (response.status === 403) {
    throw new Error("Authentication failed, please check if token is valid");
  }
  const data = (await response.json()) as BaseApiResponse & { data: T };
  const unwrapped = unwrapEnvelope(data);
  // A write invalidates every cached read, because a subscribe/unsubscribe
  // changes both the subscription list and the course lists that mirror it.
  if (method !== "GET") invalidate("GET ");
  return unwrapped;
}

/** An uncached call for one account's token (course notes). */
export const sendYanhektRequest = requestMethod;

export async function verifyToken(token: string): Promise<TokenVerificationResult> {
  try {
    const response = await fetch(`${PROXY_BASE}/v1/user`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await response.json()) as BaseApiResponse & { data?: UserData };

    if (data.code === 0 || data.code === "0") {
      return {
        valid: true,
        userData: {
          badge: data.data?.badge || "",
          nickname: data.data?.nickname || "",
          gender: data.data?.gender || 3,
          phone: data.data?.phone || "",
        },
      };
    }
    return { valid: false, userData: null };
  } catch (error) {
    console.error("Token verification error:", error);
    return { valid: false, userData: null, networkError: true };
  }
}

/**
 * Best-effort server-side session revoke via the Worker proxy. Callers
 * fire-and-forget this so local sign-out never waits on the network.
 */
export async function revokeToken(token: string): Promise<void> {
  if (!token) return;
  try {
    await fetch(`${PROXY_BASE}/v1/cas/logout`, {
      headers: { Authorization: `Bearer ${token}` },
      // Survives the page going away (Clear All Data reloads right after).
      keepalive: true,
    });
  } catch {
    // best-effort — ignore network failures
  }
}

export async function getLiveList(
  token: string,
  page = 1,
  pageSize = 16,
  userRelationshipType = 0,
): Promise<LiveListResponse> {
  return request<LiveListResponse>(
    `/v2/live/list?page=${page}&page_size=${pageSize}&user_relationship_type=${userRelationshipType}`,
    token,
  );
}

export async function getPersonalLiveList(token: string, page = 1, pageSize = 16): Promise<LiveListResponse> {
  return getLiveList(token, page, pageSize, 1);
}

export async function searchLiveList(
  token: string,
  keyword: string,
  page = 1,
  pageSize = 16,
): Promise<LiveListResponse> {
  return request<LiveListResponse>(
    `/v2/live/list?page=${page}&page_size=${pageSize}&keyword=${encodeURIComponent(keyword)}`,
    token,
  );
}

/**
 * One live broadcast by its id.
 *
 * There is no by-id endpoint on the live *list*, so a cold deep link to
 * /player/live/:id used to page the personal list and then the public list
 * (up to 10 requests) hunting for a matching row. This is the official SPA's
 * own call and answers in one.
 *
 * Both `with_*` flags are required — dropping either answers `61101114
 * 系统繁忙`, not a partial payload. Anonymous-ok (the Worker strips the Bearer).
 *
 * Returns a payload shaped like a live-list row so `transformLiveStreamToCourse`
 * consumes it unchanged. It is strictly richer than a list row except for
 * `participant_count`, which this endpoint does not carry (it reports
 * `looking_count`, a live viewer count — a different number, so it is
 * deliberately not mapped onto it).
 */
export async function getLiveById(liveId: string, token: string): Promise<LiveStream> {
  const id = String(liveId || "").trim();
  return request<LiveStream>(
    `/v1/live?id=${encodeURIComponent(id)}&with_session=true&with_course=true`,
    token,
  );
}

/**
 * Course names only, from the single `/v1/course?id=` hop.
 *
 * Deliberately not {@link getCourseInfo}, which also pages the session list and
 * **throws** when a course has none — the case for a course that has only ever
 * been broadcast live. Live rows carry no `name_en`, so this is how a live
 * player title becomes English. Anonymous-ok (the Worker strips the Bearer).
 *
 * Resolves null instead of throwing: a missing English title never justifies
 * failing a render.
 */
export async function getCourseNames(
  courseId: string,
  token: string,
): Promise<{ nameZh: string; nameEn?: string } | null> {
  try {
    const data = await request<{ name_zh?: string; name_en?: string }>(
      `/v1/course?id=${encodeURIComponent(courseId)}`,
      token,
    );
    const nameZh = data?.name_zh?.trim() ?? "";
    const nameEn = data?.name_en?.trim() || undefined;
    return nameZh || nameEn ? { nameZh, nameEn } : null;
  } catch (error) {
    console.warn("Failed to read course names:", error);
    return null;
  }
}

export async function getCourseList(
  token: string,
  options: { semesters?: number[]; page?: number; pageSize?: number; keyword?: string } = {},
): Promise<CourseListResponse> {
  const { semesters = [], page = 1, pageSize = 16, keyword = "" } = options;

  const params = new URLSearchParams();
  semesters.forEach((semesterId) => params.append("semesters[]", semesterId.toString()));
  params.append("page", page.toString());
  params.append("page_size", pageSize.toString());
  if (keyword && keyword.trim()) params.append("keyword", keyword.trim());

  return request<CourseListResponse>(`/v2/course/list?${params.toString()}`, token);
}

export async function getPersonalCourseList(
  token: string,
  options: { page?: number; pageSize?: number } = {},
): Promise<CourseListResponse> {
  const { page = 1, pageSize = 16 } = options;

  const params = new URLSearchParams();
  params.append("page", page.toString());
  params.append("page_size", pageSize.toString());
  params.append("user_relationship_type", "1");
  params.append("with_introduction", "true");

  return request<CourseListResponse>(`/v2/course/private/list?${params.toString()}`, token);
}

/**
 * Page size for every subscription-list read. Upstream defaults to 4 when
 * omitted, and 100 covers typical accounts in one page. The launch sync and the
 * Subscriptions grid both use it on purpose: equal URLs share one cache entry,
 * so a cold load of /subscriptions makes one request instead of two.
 */
export const SUBSCRIPTION_PAGE_SIZE = 100;

/** One page of the account's Yanhekt course subscriptions; paginate on last_page. */
export async function getSubscriptionList(
  token: string,
  options: { page?: number } = {},
): Promise<SubscriptionListResponse> {
  const { page = 1 } = options;
  const pageSize = SUBSCRIPTION_PAGE_SIZE;
  const params = new URLSearchParams();
  params.append("page", page.toString());
  params.append("page_size", pageSize.toString());
  return request<SubscriptionListResponse>(
    `/v1/course/subscription/list?${params.toString()}`,
    token,
  );
}

export async function subscribeCourse(token: string, courseId: string): Promise<void> {
  await requestMethod<unknown>("POST", "/v1/course/subscription", token, {
    course_id: String(courseId),
  });
}

export async function unsubscribeCourse(token: string, courseId: string): Promise<void> {
  await requestMethod<unknown>("DELETE", "/v1/course/subscription", token, {
    course_id: String(courseId),
  });
}

export type CourseDetail = Omit<CourseInfoResponse, "videos">;

/**
 * Course facts from `/v1/course` alone (anonymous upstream), without the
 * session list. An earlier term's course (see {@link isEarlierTermCourse};
 * `term` is the caller's term key when it knows it) is refused with
 * `CourseExpiredError` without asking, as Yanhekt would.
 */
export async function getCourseDetail(courseId: string, token: string, term?: string | null): Promise<CourseDetail> {
  if (await isEarlierTermCourse(courseId, token, term)) {
    throw new CourseExpiredError(`Course ${courseId} is from an earlier term`);
  }
  let courseData: CourseInfoApiResponse["data"];
  try {
    courseData = await request<CourseInfoApiResponse["data"]>(
      `/v1/course?id=${courseId}&with_professor_badges=true`,
      token,
    );
  } catch (error) {
    noteExpired(courseId, error);
    throw error;
  }
  const professorNames = (courseData.professors || [])
    .map((p) => p.name?.trim())
    .filter((n): n is string => !!n);
  return {
    course_id: String(courseId),
    title: courseData.name_zh.trim(),
    title_en: courseData.name_en?.trim() || undefined,
    professor: professorNames[0] || "Unknown Teacher",
    professors: professorNames,
    college_name: courseData.college_name || courseData.college?.name,
    school_year: courseData.school_year,
    semester: courseData.semester,
    image_url: courseData.image_url || courseData.college?.image_url || undefined,
  };
}

/**
 * {@link getCourseDetail}, or empty facts for an expired course (its
 * recordings still play). Empty, not a placeholder: callers keep a title they
 * already have. Other failures still throw.
 */
export async function getCourseDetailIfAvailable(courseId: string, token: string, term?: string | null): Promise<CourseDetail> {
  try {
    return await getCourseDetail(courseId, token, term);
  } catch (error) {
    if (!(error instanceof CourseExpiredError)) throw error;
    return { course_id: String(courseId), title: "", professor: "" };
  }
}

interface SessionDetailData {
  id: number | string;
  course_id: number | string;
  title: string;
  week_number: number;
  day: number;
  started_at: string;
  ended_at: string;
  video_ids?: Array<number | string>;
  /** The broadcast this session had; `subtitle` is the classroom name (e.g. 明理楼A302). */
  live?: { subtitle?: string } | null;
}

interface VideoPlaybackData {
  id: number | string;
  main?: string;
  vga?: string;
  duration?: string;
}

/** Upstream codes for an id that does not exist: session (12121010), video (13121010). */
const MISSING_ID = /\(code: (12121010|13121010)\)/;

export type SessionLookup =
  | { kind: "found"; courseId: string; session: SessionData }
  | { kind: "missing" }
  | { kind: "no-recording"; courseId: string }
  /** An expired course's session that its course's signed-in list does not give. */
  | { kind: "expired" };

/**
 * One recorded session by id, playable without the course's session list:
 * `/v1/course/session` gives the session and its `video_ids`, `/v1/video` the
 * stream URLs. Both are anonymous upstream, so this works for any course, not
 * only ones the account can list. A wrong id is `missing`, not an error.
 *
 * An expired course's session refuses both hops. Then, when the caller knows
 * the course (a player link carries it), the session comes from that course's
 * signed-in `/v1` list, matched by id here (the list ignores a `session_id`
 * filter); otherwise, or when the list does not give it, `expired`.
 */
export async function getSessionById(
  sessionId: string,
  token: string,
  knownCourseId?: string,
  term?: string | null,
): Promise<SessionLookup> {
  // An earlier term's session refuses by id: go straight to its course's list.
  if (knownCourseId && (await isEarlierTermCourse(knownCourseId, token, term))) {
    return expiredSessionById(sessionId, token, knownCourseId);
  }
  let detail: SessionDetailData;
  try {
    detail = await request<SessionDetailData>(
      `/v1/course/session?session_id=${encodeURIComponent(sessionId)}&with_video=true`,
      token,
    );
  } catch (error) {
    if (error instanceof Error && MISSING_ID.test(error.message)) return { kind: "missing" };
    noteExpired(knownCourseId, error);
    if (error instanceof CourseExpiredError) return expiredSessionById(sessionId, token, knownCourseId);
    throw error;
  }
  const courseId = String(detail.course_id);
  const videoId = detail.video_ids?.[0];
  if (videoId == null || videoId === "") return { kind: "no-recording", courseId };

  let video: VideoPlaybackData;
  try {
    video = await request<VideoPlaybackData>(`/v1/video?id=${encodeURIComponent(String(videoId))}`, token);
  } catch (error) {
    if (error instanceof Error && MISSING_ID.test(error.message)) return { kind: "no-recording", courseId };
    noteExpired(courseId, error);
    if (error instanceof CourseExpiredError) return expiredSessionById(sessionId, token, courseId);
    throw error;
  }
  if (!video?.main && !video?.vga) return { kind: "no-recording", courseId };

  const realVideoId = String(video.id ?? videoId);
  return {
    kind: "found",
    courseId,
    session: {
      session_id: String(detail.id),
      video_id: realVideoId,
      title: detail.title,
      duration: video.duration ? parseInt(video.duration) : 0,
      week_number: detail.week_number,
      day: detail.day,
      started_at: detail.started_at,
      ended_at: detail.ended_at,
      main_url: video.main || "",
      vga_url: video.vga || "",
      id: realVideoId,
    },
  };
}

/** {@link getSessionById} for an expired course's session, from the course's signed-in `/v1` list. */
async function expiredSessionById(sessionId: string, token: string, courseId: string | undefined): Promise<SessionLookup> {
  if (!courseId || !token) return { kind: "expired" };
  let rows: SessionListApiResponse["data"];
  try {
    rows = await fetchSessionRows("v1", courseId, token);
  } catch (error) {
    if (error instanceof CourseExpiredError) return { kind: "expired" };
    throw error;
  }
  const row = (rows ?? []).find((r) => String(r.id) === String(sessionId));
  if (!row) return { kind: "expired" };
  const session = sessionOfListRow(row);
  if (!session.main_url && !session.vga_url) return { kind: "no-recording", courseId };
  return { kind: "found", courseId, session };
}

/** One session-list row as the player's session (embedded URLs, ids as strings). */
function sessionOfListRow(video: SessionListRow): SessionData {
  const videoData = video.videos && video.videos.length > 0 ? video.videos[0] : null;
  // The API returns numeric ids at runtime despite the declared string
  // types (the Electron app String()s them at every use site). Normalize
  // here so router params and Map keys compare reliably.
  const realVideoId = videoData ? String(videoData.id) : "";
  return {
    session_id: String(video.id),
    video_id: realVideoId,
    title: video.title,
    duration: videoData ? parseInt(videoData.duration) : 0,
    week_number: video.week_number,
    day: video.day,
    started_at: video.started_at,
    ended_at: video.ended_at,
    main_url: videoData?.main?.trim() || "",
    vga_url: videoData?.vga?.trim() || "",
    watched_seconds: parseUserProgress(video.user_progress)?.current,
    id: realVideoId,
  };
}

/** Parallel session reads when the list comes from the Index. */
const INDEX_SESSION_CONCURRENCY = 6;

/**
 * A course's sessions from the Index's session ids, each read from
 * `/v1/course/session` (anonymous upstream). These rows carry no stream URLs
 * (that hop has none); the player resolves them by session id. A session with
 * no `video_ids` (future, or not recorded) is dropped, and so is a failed read; an Index failure gives `[]` (not memoized). Memoized as a whole,
 * because the per-session hop itself is never memoized (it carries
 * `user_progress`).
 */
async function sessionsFromIndex(courseId: string, token: string): Promise<SessionData[]> {
  try {
    return await readSessionsFromIndex(courseId, token);
  } catch (error) {
    // Not memoized (a rejection never is), so the next open asks again.
    console.warn("Index session list unavailable:", error);
    return [];
  }
}

function readSessionsFromIndex(courseId: string, token: string): Promise<SessionData[]> {
  return cached(`INDEX sessions ${courseId}|${identityKey(token)}`, 5 * 60 * 1000, async () => {
    const ids = await indexSessionIds(courseId);
    const rows: Array<SessionData | null> = new Array(ids.length).fill(null);
    let next = 0;
    const worker = async () => {
      while (next < ids.length) {
        const i = next++;
        try {
          const d = await request<SessionDetailData>(
            `/v1/course/session?session_id=${encodeURIComponent(ids[i])}&with_video=true`,
            token,
          );
          if (String(d.course_id) !== courseId) continue;
          // Only recorded sessions, as the Yanhekt lists give: the Index also
          // holds future ones, and the next step on a session page is to play.
          if (d.video_ids?.[0] == null) continue;
          const videoId = String(d.video_ids[0]);
          rows[i] = {
            session_id: String(d.id),
            video_id: videoId,
            title: d.title,
            duration: 0,
            week_number: d.week_number,
            day: d.day,
            started_at: d.started_at,
            ended_at: d.ended_at,
            main_url: "",
            vga_url: "",
            id: videoId,
          };
        } catch (error) {
          console.warn(`Session ${ids[i]} unavailable:`, error);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(INDEX_SESSION_CONCURRENCY, ids.length) }, worker));
    return rows.filter((r): r is SessionData => r !== null);
  });
}

/**
 * One course's raw session-list rows. The app asks `v1` only (it carries the
 * mic URLs and `user_progress`, and answers for earlier terms); `v2` stays
 * callable to compare the two again.
 */
function fetchSessionRows(
  version: "v1" | "v2",
  courseId: string,
  token: string,
): Promise<SessionListApiResponse["data"]> {
  return request<SessionListApiResponse["data"]>(
    `/${version}/course/session/list?course_id=${encodeURIComponent(courseId)}`,
    token,
  );
}

/**
 * A course's facts and recorded sessions. `term` is the caller's term key when
 * it knows it (else the detail's own term is used).
 *
 * The sessions come from the `/v1` list ({@link fetchSessionRows}).
 *
 * An earlier term's course (a term before the current one, or one Yanhekt
 * answered as expired) skips everything Yanhekt refuses for it: its detail
 * (empty facts instead) and the Index's per-id reads. The list's mic URLs
 * answer the mic question for its videos (`/v1/video` refuses too).
 */
export async function getCourseInfo(courseId: string, token: string, term?: string | null): Promise<CourseInfoResponse> {
  const detail = await getCourseDetailIfAvailable(courseId, token, term);
  const earlier = await isEarlierTermCourse(courseId, token, term ?? courseTermKey(detail));

  const videoList = await fetchSessionRows("v1", courseId, token);
  // Every `/v1` list answers the mic question for its rows (any term), so the
  // course page and the player ask no `/v1/video` for them.
  rememberListAudio(videoList ?? []);
  // Last: the Index's session ids, each read by id. The list is empty for a
  // course this account may not list, but its sessions still play by id. Not
  // for an earlier term's course: its sessions refuse by id too.
  if (!earlier && (!videoList || videoList.length === 0)) {
    const fromIndex = await sessionsFromIndex(String(courseId), token);
    if (fromIndex.length > 0) return { ...detail, videos: fromIndex };
  }

  // An empty list is an answer, not an error. Yanhekt sends `{code:0, data:[]}`
  // both for a course with no recordings and for one this account may not
  // watch (its own site says 暂无当前课程权限): the list carries no permission
  // code, so the two cannot be told apart here. A wrong id or a bad token is
  // a non-zero `code`, which `request` throws.

  const formattedVideos: SessionData[] = (videoList ?? []).map(sessionOfListRow);

  return { ...detail, videos: formattedVideos };
}

interface VideoDetailData {
  id: number | string;
  audio?: string;
}

const audioUrlCache = new Map<string, string | undefined>();

/**
 * A `/v1` list's rows answer the mic question for their videos, a row without
 * `audio` included (any term; `/v1/video` refuses an earlier term's videos).
 * Saves one billed Worker request per video on a course page.
 */
function rememberListAudio(rows: SessionListRow[]): void {
  for (const row of rows) {
    const video = row.videos?.[0];
    if (video?.id != null && video.id !== "") audioUrlCache.set(String(video.id), video.audio?.trim() || undefined);
  }
}

/**
 * Classroom mic sidecar for a recorded video (D6): a `/v1` list row already
 * read answers it; an earlier term's course (`course.term`, or an expiry seen
 * on this page) reads its list; otherwise GET /v1/video (anonymous upstream),
 * and an expiry there reads the list.
 * Memoised by video id, including known-absent, so a playback tab, a
 * stream switch and a re-open of the same lecture share one request.
 * Network failures are not cached.
 */
export async function getMicAudioUrl(videoId: string, token: string, course: CourseRef = {}): Promise<string | undefined> {
  const id = String(videoId || "").trim();
  if (!id) return undefined;
  if (audioUrlCache.has(id)) return audioUrlCache.get(id);
  const courseId = String(course.courseId ?? "").trim();
  const fromList = async (): Promise<string | undefined> => {
    rememberListAudio((await fetchSessionRows("v1", courseId, token)) ?? []);
    return audioUrlCache.get(id);
  };

  try {
    if (courseId && (await isEarlierTermCourse(courseId, token, course.term))) return await fromList();
    let data: VideoDetailData;
    try {
      data = await request<VideoDetailData>(`/v1/video?id=${encodeURIComponent(id)}`, token);
    } catch (error) {
      if (!(error instanceof CourseExpiredError) || !courseId) throw error;
      noteExpired(courseId, error);
      return await fromList();
    }
    const audioUrl = data?.audio?.trim() || undefined;
    audioUrlCache.set(id, audioUrl);
    return audioUrl;
  } catch (error) {
    console.error("Failed to get mic audio URL:", error);
    return undefined;
  }
}

/**
 * This account's saved watch position for a recorded session, as the second to
 * seek to — or null for "start at the beginning".
 *
 * The Worker keeps the Bearer on this hop deliberately: `user_progress` is the
 * one field on it that only exists for the account holding the token. Never
 * throws — an unwatched session, a logged-out account and a network failure are
 * all the same answer to the only caller that asks.
 *
 * A session of an expired course refuses by id (`12121028`); the signed-in
 * `/v1` session list still carries `user_progress` on each row, so with the
 * course id the position is read off that list instead. That read goes
 * straight to `requestMethod`, past the list's 5-minute memo: a memoized row
 * would resurrect a stale playhead when the lecture is reopened.
 */
export async function getResumePosition(
  sessionId: string,
  token: string,
  courseRef: CourseRef = {},
  durationSeconds?: number,
): Promise<number | null> {
  const id = String(sessionId || "").trim();
  if (!id || !token) return null;

  const course = String(courseRef.courseId ?? "").trim();
  // An earlier term's session refuses by id; its row on the course's `/v1` list
  // carries the same `user_progress`. Past the list's memo (see above).
  const readFromList = async (): Promise<unknown> => {
    const rows = await requestMethod<Array<{ id: number | string; user_progress?: unknown }>>(
      "GET",
      `/v1/course/session/list?course_id=${encodeURIComponent(course)}`,
      token,
    );
    return (rows ?? []).find((row) => String(row.id) === id)?.user_progress;
  };

  try {
    if (course && (await isEarlierTermCourse(course, token, courseRef.term))) {
      return resumePositionFor(parseUserProgress(await readFromList()), durationSeconds);
    }
    let raw: unknown;
    try {
      const data = await request<{ user_progress?: unknown }>(
        `/v1/course/session?session_id=${encodeURIComponent(id)}&with_video=true`,
        token,
      );
      raw = data?.user_progress;
    } catch (error) {
      if (!(error instanceof CourseExpiredError) || !course) throw error;
      noteExpired(course, error);
      raw = await readFromList();
    }
    return resumePositionFor(parseUserProgress(raw), durationSeconds);
  } catch (error) {
    console.warn("Failed to read server watch progress:", error);
    return null;
  }
}

/**
 * Report the playhead directly. This is the *only* billed report the client
 * makes, and it fires just at the edges — on pause and on close — because that
 * is when segment fetches, and with them the free relay-side heartbeat, stop.
 * There is deliberately no wall-clock fallback for browsers that cannot
 * piggyback. `seconds` is expected on the 5-second grid the official player uses.
 *
 * `keepalive` so a report fired from `pagehide` survives the page going away.
 * Never throws — a dropped heartbeat costs nothing.
 */
export async function reportWatchProgress(sessionId: string, seconds: number, token: string): Promise<void> {
  const id = String(sessionId || "").trim();
  if (!id || !token || !(seconds > 0)) return;

  try {
    await workerFetch(`${PROXY_BASE}/v1/course/session/user/progress`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ session_id: id, seconds: progressBucket(seconds) }),
      keepalive: true,
    });
  } catch (error) {
    console.warn("Failed to report watch progress:", error);
  }
}

function parseSemesterName(name: string): { schoolYear: number; semester: number } {
  // Parse format like "2025-2026 第一学期" or "2024-2025 第二学期"
  const match = name.match(/(\d{4})-(\d{4})\s+(第[一二]学期)/);
  if (!match) return { schoolYear: 0, semester: 1 };
  return { schoolYear: parseInt(match[1]), semester: match[3] === "第一学期" ? 1 : 2 };
}

/** The current term as last answered, kept in local storage (`v: 1`). */
const CURRENT_TERM_STORAGE_KEY = "autoslides.currentTerm";
/** How long a stored current term is used before Yanhekt is asked again. */
const CURRENT_TERM_FRESH_MS = 60 * 60 * 1000;

interface StoredCurrentTerm {
  v: 1;
  tagId: number;
  /** Yanhekt's name for it, e.g. `2026-2027 第一学期`. */
  name: string;
  savedAt: number;
}

function readStoredCurrentTerm(): StoredCurrentTerm | null {
  try {
    const raw = localStorage.getItem(CURRENT_TERM_STORAGE_KEY);
    const value = raw ? (JSON.parse(raw) as Partial<StoredCurrentTerm>) : null;
    if (value?.v !== 1 || typeof value.tagId !== "number" || typeof value.name !== "string" || typeof value.savedAt !== "number") {
      return null;
    }
    return value as StoredCurrentTerm;
  } catch {
    return null;
  }
}

function storeCurrentTerm(tagId: number, name: string): void {
  try {
    const value: StoredCurrentTerm = { v: 1, tagId, name, savedAt: Date.now() };
    localStorage.setItem(CURRENT_TERM_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Quota or private mode: the in-memory GET memo still holds it for this page.
  }
}

function termsOfTag(tagId: number, name: string): SemesterOption[] {
  const { schoolYear, semester } = parseSemesterName(name);
  if (!schoolYear) throw new Error(`Unrecognized current semester: ${name}`);
  return termsThrough({ schoolYear, semester }, tagId);
}

/**
 * The terms the picker offers, newest first: the current one, which
 * `/v1/tag/semester/default` names (Yanhekt dropped the `semesters` row from
 * `/v1/tag/list` in 2026-10), then every earlier term back to FIRST_TERM, which
 * are searched on the Index.
 *
 * The answer is stored in local storage and used without asking while it is
 * under an hour old, so a reload or a new tab sends nothing. An older one is
 * asked again; when that fails, the stored term (any age) stands in. With
 * nothing stored the error is thrown (no hardcoded fallback), and the GET memo
 * never keeps a miss, so the next call asks again.
 */
export async function getAvailableSemesters(token: string): Promise<SemesterOption[]> {
  const stored = readStoredCurrentTerm();
  if (stored && Date.now() - stored.savedAt < CURRENT_TERM_FRESH_MS) {
    try {
      return termsOfTag(stored.tagId, stored.name);
    } catch {
      // An unreadable name: ask again below.
    }
  }
  try {
    // Worker still requires a 32-hex Bearer; it omits Authorization upstream.
    const tag = await request<SemesterTag | null>("/v1/tag/semester/default", token);
    if (!tag?.id || !tag.name) throw new Error("Current semester not found");
    const terms = termsOfTag(Number(tag.id), tag.name);
    storeCurrentTerm(Number(tag.id), tag.name);
    return terms;
  } catch (error) {
    if (!stored) throw error;
    console.warn("Current semester request failed; using the stored one:", error);
    return termsOfTag(stored.tagId, stored.name);
  }
}

export type { LoginResponse, SignInReason, Yanhe2SignIn } from "../../../shared/login";

const LOGIN_STATUSES = new Set(["signed_in", "sms_required", "sms_deferred", "failed"]);

/** Wait assumed when a 429 names none. */
const DEFAULT_RETRY_AFTER_SECONDS = 60;
/** Longest wait taken from a Retry-After, so a bad header cannot lock the page for long. */
const MAX_RETRY_AFTER_SECONDS = 600;

/** A response's Retry-After in whole seconds (delta or HTTP date), clamped; the default when absent or unreadable. */
export function retryAfterSeconds(response: Response, now = Date.now()): number {
  const raw = response.headers.get("Retry-After")?.trim();
  let seconds = Number.NaN;
  if (raw) {
    seconds = /^\d+$/.test(raw) ? Number(raw) : Math.ceil((Date.parse(raw) - now) / 1000);
  }
  if (!Number.isFinite(seconds) || seconds < 1) seconds = DEFAULT_RETRY_AFTER_SECONDS;
  return Math.min(seconds, MAX_RETRY_AFTER_SECONDS);
}

/**
 * Take the Worker's answer at its word only when it has a known `status`.
 * A 429 is `rate_limited` whatever its body (it may come from in front of the
 * Worker), with the wait from its Retry-After.
 */
export async function readLoginResponse(response: Response): Promise<LoginResponse> {
  if (response.status === 429) {
    return {
      status: "failed",
      reason: "rate_limited",
      error: "Too many sign-in attempts",
      retryAfterSeconds: retryAfterSeconds(response),
    };
  }
  const body: unknown = await response.json();
  if (body && typeof body === "object" && LOGIN_STATUSES.has((body as { status?: string }).status ?? "")) {
    return body as LoginResponse;
  }
  return { status: "failed", reason: "unknown", error: "The sign-in service answered unexpectedly" };
}

const NETWORK_FAILURE: LoginResponse = { status: "failed", reason: "network", error: "Network error, please try again" };

/**
 * Password login through the Worker's CAS route. `sms_required` means the
 * password was accepted but a texted code is still needed: finish with
 * submitSmsCode(). Its resume token is a short-lived session secret.
 * `rememberMe` asks for `rememberedSignIn` on success ("Keep me signed in").
 */
export async function loginWithPassword(
  username: string,
  password: string,
  rememberMe = false,
): Promise<LoginResponse> {
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, rememberMe }),
    });
    return await readLoginResponse(response);
  } catch {
    return NETWORK_FAILURE;
  }
}

/**
 * The same sign-in, from a Keep Me Signed In copy the Worker sealed earlier.
 * `sendSms: false` for a renewal nobody is watching: a second factor then
 * answers `sms_deferred` (the flow sealed for `sendSmsCode`) and no code is
 * texted.
 */
export async function loginWithRememberedSignIn(
  rememberedSignIn: string,
  sendSms = true,
): Promise<LoginResponse> {
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rememberedSignIn, sendSms }),
    });
    return await readLoginResponse(response);
  } catch {
    return NETWORK_FAILURE;
  }
}

/**
 * Text the code in a sealed school flow: the first code of a sign-in that
 * stopped before it (`sms_deferred` token), or again for Resend Code
 * (`sms_required` token). `sms_required` with a fresh token, `sms.stillValid`
 * when the school kept the earlier code; `challenge_expired` once the flow is
 * gone (sign in again).
 */
export async function sendSmsCode(resumeToken: string, resumeNonce: string): Promise<LoginResponse> {
  try {
    const response = await fetch("/api/login/sms/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resumeToken, resumeNonce }),
    });
    return await readLoginResponse(response);
  } catch {
    return NETWORK_FAILURE;
  }
}

/** Answer an SMS second factor, completing the sign-in the 202 started. */
export async function submitSmsCode(
  resumeToken: string,
  resumeNonce: string,
  code: string,
): Promise<LoginResponse> {
  try {
    const response = await fetch("/api/login/sms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resumeToken, resumeNonce, code }),
    });
    return await readLoginResponse(response);
  } catch {
    return NETWORK_FAILURE;
  }
}
