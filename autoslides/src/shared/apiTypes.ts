/**
 * Yanhekt API payload models shared by the main-process ApiClient, the
 * renderer ApiClient/transport, and the preload typings. Single source of
 * truth — do not redeclare these shapes elsewhere (they used to live in both
 * apiClient.ts files and again as ambient types in vite-env.d.ts).
 *
 * Note: list/detail payloads carry ids as **numbers** at runtime even where
 * typed `string`; normalise with `String(...)` at map/route boundaries.
 */

export interface UserData {
  badge: string;
  nickname: string;
  gender?: number;
  phone?: string;
}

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
  };
  session?: {
    /** The session id. Only on `GET /v1/live?id=` detail; list rows lack it. */
    id?: number | string;
    // The real course id behind this broadcast. Verified present on 63/63
    // sampled live rows — far more reliable than the sibling `course` object
    // (14/63), which is why this is the source used for live identity.
    course_id?: number | string;
    professor?: {
      name: string;
    };
    section_group_title?: string;
  };
  target?: string; // Camera stream URL (Video1)
  target_vga?: string; // Screen stream URL (VGA)
  /**
   * Student-facing classroom camera (Video2 / VideoRoom). Unsigned live CDN
   * URL, same shape as `target`. The live stream selector shows it only while
   * developer mode is on.
   */
  target_room?: string;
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
  /** The registrar's course number, an opaque string. Yanhe 2.0 calls the same value `kcwybm`. */
  number?: string;
  name_zh: string;
  /** English course name. Present on /v2/course/list and /v1/course; often absent.
   *  Display only — never let it reach a filename, note title, or Index upload. */
  name_en?: string;
  professors: string[];
  classrooms: { name: string }[];
  school_year: string;
  semester: string;
  college_name: string;
  /** Absent when unknown. Yanhekt's list rows report 0 for an earlier term's course. */
  participant_count?: number;
  /** Course cover from Yanhekt (college banner or custom). Empty string = missing. */
  image_url?: string;
}

export interface CourseListResponse {
  data: CourseData[];
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
}

// Raw row from GET /v1/course/subscription/list — professors may be objects
// (like /v1/course) or already strings; professor_names is preferred when present.
export interface SubscriptionCourseRow {
  id: number | string;
  /** Registrar course number, when the row carries it (as /v1/course rows do). */
  number?: string | null;
  name_zh: string;
  /** English course name. Present on /v2/course/list and /v1/course; often absent.
   *  Display only — never let it reach a filename, note title, or Index upload. */
  name_en?: string;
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
  /**
   * Classroom mic `.aac` when a session-list row carried one (`/v1` rows do).
   * Lets an expired course offer its mic, whose `/v1/video` hop refuses.
   */
  audio_url?: string;
  /** This account's saved position, from `/v1` list rows' `user_progress`. */
  watched_seconds?: number;
}

/**
 * The course a session or video belongs to, as the caller knows it. Callers
 * pass every fact they hold: with `term`, main
 * knows at once whether Yanhekt still serves the course by id or only through
 * its `/v1` session list. `term` is a term key (`2025-2026-1`), null or absent
 * when unknown.
 */
export interface CourseRef {
  courseId: string;
  term?: string | null;
}

/**
 * One recorded session resolved from its id alone — the "download by session
 * id" path. Built from two anonymous-ok hops (`GET /v1/course/session` for the
 * session + nested course, then `GET /v1/video` for the VOD/mic URLs), so it
 * needs no course session list. The download itself still requires sign-in.
 */
export interface SessionDownloadInfo {
  session: SessionData;
  course: {
    id: string;
    /** Chinese course name — canonical, feeds filenames like every other download. */
    title: string;
    titleEn?: string;
    /** Registrar course number (Yanhe 2.0 `kcwybm`), when Yanhekt has one. */
    number?: string;
    college_name?: string;
    school_year?: string;
    semester?: number | string;
  };
  /** Classroom mic `.aac`, when the room recorded one. */
  audioUrl?: string;
}

/**
 * What a live broadcast's `/v1/live?id=&with_session=true&with_course=true`
 * detail gives for naming and metadata: the session behind it and its
 * course's registrar number (Yanhe 2.0 `kcwybm`). Live-list rows carry neither.
 */
export interface LiveDetailIds {
  sessionId: string | null;
  courseNumber: string | null;
  /** Room names of the course; absent when the answer lists none. */
  classrooms?: string[];
}

export interface CourseInfoResponse {
  course_id: string;
  /** Chinese course name (name_zh). The canonical title — filenames, note titles,
   *  and metadata.json all derive from this one. */
  title: string;
  /** English course name (name_en), when the API supplied one. Display only. */
  title_en?: string;
  professor: string;
  // Rich course context surfaced from /v1/course so callers (e.g. the sessions
  // page) can hydrate a thin course — notably one opened from a pin, which
  // carries only id + title. `classrooms` is intentionally absent (not returned
  // by this endpoint).
  professors?: string[];
  /** Registrar course number (Yanhe 2.0 `kcwybm`), when Yanhekt has one; it goes into metadata.json. */
  number?: string;
  college_name?: string;
  /** Yanhekt's level tag, 本科 or 研究生, when it gives one. */
  level?: string;
  school_year?: string;
  semester?: number | string;
  /** Cover from /v1/course; empty string treated as missing by callers. */
  image_url?: string;
  videos: SessionData[];
}

export interface SemesterOption {
  id: number;
  label: string;
  labelEn: string;
  schoolYear: number;
  semester: number;
}

/** One course's `/v1/course` detail without its session list (anonymous-ok). */
export type CourseDetailResponse = Omit<CourseInfoResponse, 'videos'>;

