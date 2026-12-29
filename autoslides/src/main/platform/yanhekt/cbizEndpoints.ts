// Every Yanhekt API endpoint the app uses, one method each.
//
// A method knows its path, method, Bearer policy and response type, and
// returns the envelope as Yanhekt sent it. It decides nothing: which
// endpoint to ask, in what order and what to do with a refusal is the
// callers' (LectureSource for courses and sessions, see ./lectureSource.ts).
//
// Per endpoint, for an earlier term's course (`12121028`, ./courseTerms.ts):
//
//   endpoint                          auth          earlier term
//   GET  /v1/user                     bearer        -
//   GET  /v1/cas/logout               bearer        -
//   GET  /v2/live/list                anonymous-ok  - (bearer for the personal list)
//   GET  /v1/live                     anonymous-ok  -
//   GET  /v2/course/list              anonymous-ok  not listed
//   GET  /v2/course/private/list      bearer        not listed
//   GET  /v1/course/subscription/list bearer        not listed
//   POST/DELETE /v1/course/subscription bearer      -
//   GET  /v1/course                   anonymous-ok  refused
//   GET  /v1/course/session/list      bearer        answers (the only one that does)
//   GET  /v2/course/session/list      bearer        refused
//   GET  /v1/course/session           anonymous-ok  refused (bearer for the watch position)
//   GET  /v1/video                    anonymous-ok  refused
//   PUT  /v1/course/session/user/progress bearer    -
//   GET  /v1/tag/semester/default     never         -
//   GET  /v1/auth/video/token         anonymous-ok  -
//   POST /v1/minio/upload             bearer        - (plain headers)
//   /v1/note…, /v1/note/group…        bearer        - (plain headers)
//
// "not listed": the course lists (and their /v1 twins) hold current-term
// courses only; an earlier term's course is on none of them, not even with
// its id as the keyword.
import type {
  CourseListResponse,
  LiveListResponse,
  SubscriptionListResponse,
} from '@common/apiTypes';
import type { CbizAuth, CbizClient } from './cbizClient';

/** The envelope every answer comes in; `code` is a number or a numeric string. */
export interface CbizBody {
  code: number | string;
  message: string;
}

export interface LiveListBody extends CbizBody {
  data: LiveListResponse;
}

export interface LiveDetailBody extends CbizBody {
  data?: {
    session?: { id?: number | string; course_id?: number | string } | null;
    course?: { id?: number | string; number?: string | null; classrooms?: Array<{ name?: string }> | null } | null;
  } | null;
}

export interface CourseListBody extends CbizBody {
  data: CourseListResponse;
}

export interface SubscriptionListBody extends CbizBody {
  data: SubscriptionListResponse;
}

export interface CourseBody extends CbizBody {
  data: {
    name_zh: string;
    // English course name. Yanhekt ships it on /v1/course alongside name_zh, but
    // it is frequently absent — callers must fall back to name_zh.
    name_en?: string;
    professors: Array<{ name: string }>;
    /** Registrar course number (Yanhe 2.0 `kcwybm`); null or absent when there is none. */
    number?: string | null;
    // Present on the /v1/course single-course response (confirmed against the
    // live API). Note: `classrooms` is NOT returned here — only on the course
    // list response. For a current-term course, recover list-only fields via
    // keyword=id on /v2/course/list (renderer `lookupCourseById`); an earlier
    // term's course is on no list, so nothing gives them.
    school_year?: string;
    semester?: number | string;
    college_name?: string;
    college?: { name?: string; image_url?: string };
    image_url?: string;
    /** `param: 'degrees'` names the level (本科 / 研究生). */
    tags?: Array<{ param?: string; name?: string }>;
  };
}

export type SessionListRow = SessionListBody['data'][number];

export interface SessionListBody extends CbizBody {
  data: Array<{
    id: string;
    title: string;
    week_number: number;
    day: number;
    started_at: string;
    ended_at: string;
    /** `/v1` rows only: this account's watch position, an object once played, else `[]`. */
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

// GET /v1/course/session?session_id=&with_video=true — session detail by id.
// Only the fields read are modelled.
export interface SessionDetailBody extends CbizBody {
  data: {
    id: number | string;
    course_id: number | string;
    title: string;
    week_number: number;
    day: number | string;
    started_at: string;
    ended_at: string;
    video_ids?: Array<number | string>;
    /** Only for the account holding the Bearer: `[]` until played, then an object. */
    user_progress?: unknown;
    course?: {
      id: number | string;
      /** Registrar course number (Yanhe 2.0 `kcwybm`). */
      number?: string | null;
      name_zh?: string;
      name_en?: string;
      college_name?: string;
      school_year?: string;
      semester?: number | string;
    };
  };
}

// GET /v1/video?id= — the video record by id: stream URLs and the classroom
// SubAudio sidecar. The signed-in `/v1` session list carries the same fields
// on each row. `audio_origin` has been identical to `audio` in every sample,
// so only `audio` is modelled.
export interface VideoBody extends CbizBody {
  data: {
    id: number | string;
    main?: string;
    vga?: string;
    duration?: string | number;
    audio?: string;
  };
}

/** A row of the Yanhekt tag tree; `/v1/tag/semester/default` returns one. */
export interface SemesterTag {
  id: number;
  parent_id: number;
  name: string;
  param: string;
  sort: number;
}

export interface SemesterTagBody extends CbizBody {
  data: SemesterTag | null;
}

export interface VideoTokenBody extends CbizBody {
  data: { token: string };
}

export interface UserBody extends CbizBody {
  data?: { badge?: string; nickname?: string; gender?: number; phone?: string };
}

/** The upload and note calls' envelope (`displayable` says whether `message` is for people). */
export interface PlainBody<T> {
  code: number;
  message?: string;
  displayable?: boolean;
  data: T;
}

export interface NoteRow {
  id: number;
  title: string;
  note_group_id: number;
  deleted?: number;
}

const NOTE_TIMEOUT_MS = 15000;
const UPLOAD_TIMEOUT_MS = 120_000;

const enc = encodeURIComponent;

export class CbizEndpoints {
  constructor(private readonly cbiz: CbizClient) {}

  private async get<T>(path: string, token: string, auth: CbizAuth, catalog = true): Promise<T> {
    return (await this.cbiz.call<T>({ method: 'GET', path, token, auth, catalog })).body;
  }

  // ── Account ─────────────────────────────────────────────────────────────

  /** The signed-in account (badge, name). With an HTTP status, which says whether an answer came. */
  user(token: string) {
    return this.cbiz.call<UserBody>({ method: 'GET', path: '/v1/user', token, auth: 'bearer', catalog: false });
  }

  /** Ends the server-side session. */
  casLogout(token: string) {
    return this.cbiz.call<unknown>({ method: 'GET', path: '/v1/cas/logout', token, auth: 'bearer', catalog: false });
  }

  // ── Live ────────────────────────────────────────────────────────────────

  /** `relation` 0 = the public catalog (anonymous-ok), 1 = the account's own lives (bearer). */
  liveList(token: string, page: number, pageSize: number, relation: 0 | 1): Promise<LiveListBody> {
    return this.get(
      `/v2/live/list?page=${page}&page_size=${pageSize}&user_relationship_type=${relation}`,
      token,
      relation === 1 ? 'bearer' : 'anonymous-ok',
    );
  }

  liveSearch(token: string, keyword: string, page: number, pageSize: number): Promise<LiveListBody> {
    return this.get(`/v2/live/list?page=${page}&page_size=${pageSize}&keyword=${enc(keyword)}`, token, 'anonymous-ok');
  }

  /** One broadcast with its session and course; both `with_*` flags are required (else 61101114). */
  liveDetail(token: string, liveId: string): Promise<LiveDetailBody> {
    return this.get(`/v1/live?id=${enc(liveId)}&with_session=true&with_course=true`, token, 'anonymous-ok');
  }

  // ── Courses ─────────────────────────────────────────────────────────────

  /** The current term's catalog search (`semesters[]`, `keyword`, paging). */
  courseList(token: string, params: URLSearchParams): Promise<CourseListBody> {
    return this.get(`/v2/course/list?${params.toString()}`, token, 'anonymous-ok');
  }

  /** The account's enrolled courses (current term). */
  privateCourseList(token: string, params: URLSearchParams): Promise<CourseListBody> {
    return this.get(`/v2/course/private/list?${params.toString()}`, token, 'bearer');
  }

  subscriptionList(token: string, page: number, pageSize: number): Promise<SubscriptionListBody> {
    return this.get(`/v1/course/subscription/list?page=${page}&page_size=${pageSize}`, token, 'bearer');
  }

  async subscribe(token: string, courseId: string, on: boolean): Promise<CbizBody> {
    return (await this.cbiz.call<CbizBody>({
      method: on ? 'POST' : 'DELETE',
      path: '/v1/course/subscription',
      token,
      auth: 'bearer',
      json: { course_id: String(courseId) },
    })).body;
  }

  /** Course detail. Refused for an earlier term's course. `badges` adds professors' badges (detail view). */
  course(token: string, courseId: string, badges: boolean): Promise<CourseBody> {
    const path = badges ? `/v1/course?id=${courseId}&with_professor_badges=true` : `/v1/course?id=${enc(courseId)}`;
    return this.get(path, token, 'anonymous-ok');
  }

  // ── Sessions ────────────────────────────────────────────────────────────

  /**
   * A course's sessions. Needs the Bearer (anonymous = `[]`). `/v1` answers
   * for every term, with playback and mic URLs and `user_progress`; `/v2`
   * is refused for an earlier term's course.
   */
  sessionList(token: string, version: 'v1' | 'v2', courseId: string): Promise<SessionListBody> {
    return this.get(`/${version}/course/session/list?course_id=${courseId}`, token, 'bearer');
  }

  /**
   * One session by id, with `video_ids`. Refused for an earlier term's
   * session. `progress` asks for the account's watch position, which needs
   * the Bearer, so it is never sent anonymously.
   */
  sessionDetail(token: string, sessionId: string, purpose: 'facts' | 'progress'): Promise<SessionDetailBody> {
    return this.get(
      `/v1/course/session?session_id=${enc(sessionId)}&with_video=true`,
      token,
      purpose === 'progress' ? 'bearer' : 'anonymous-ok',
    );
  }

  /** One video record by video id. Refused for an earlier term's video. */
  video(token: string, videoId: string): Promise<VideoBody> {
    return this.get(`/v1/video?id=${enc(videoId)}`, token, 'anonymous-ok');
  }

  /** Report the playhead (the official player's 5-second heartbeat). */
  async putProgress(token: string, sessionId: string, seconds: number): Promise<CbizBody> {
    return (await this.cbiz.call<CbizBody>({
      method: 'PUT',
      path: '/v1/course/session/user/progress',
      token,
      auth: 'bearer',
      json: { session_id: String(sessionId), seconds },
    })).body;
  }

  // ── Terms and media ─────────────────────────────────────────────────────

  /** The current term's tag row. Always anonymous. */
  async currentSemesterTag(): Promise<{ status: number; body: SemesterTagBody | undefined }> {
    return this.cbiz.call<SemesterTagBody | undefined>({
      method: 'GET',
      path: '/v1/tag/semester/default',
      token: '',
      auth: 'never',
      catalog: false,
    });
  }

  /** The `Xvideo_Token` that signs CDN requests. */
  videoToken(token: string): Promise<VideoTokenBody> {
    return this.get('/v1/auth/video/token?id=0', token, 'anonymous-ok');
  }

  // ── Share Slides upload and course notes (plain headers) ───────────────

  /** Upload one file to the public MinIO bucket (`notes`); answers the file's host + path. */
  async minioUpload(token: string, form: FormData) {
    return this.cbiz.call<PlainBody<{ host: string; path: string }> | undefined>({
      method: 'POST',
      path: '/v1/minio/upload',
      token,
      auth: 'bearer',
      form,
      headers: 'plain',
      timeoutMs: UPLOAD_TIMEOUT_MS,
    });
  }

  /** A note call; see CourseCloudStore for which ones. Throws unless 2xx with `code: 0`. */
  private async note<T>(token: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, json?: Record<string, unknown>): Promise<T> {
    const { status, body } = await this.cbiz.call<PlainBody<T> | undefined>({
      method,
      path,
      token,
      auth: 'bearer',
      json,
      headers: 'plain',
      timeoutMs: NOTE_TIMEOUT_MS,
    });
    if (status < 200 || status >= 300) throw new Error(`Note API ${status}: ${method}`);
    if (!body || typeof body !== 'object') throw new Error(`Note API returned no data: ${method}`);
    if (body.code !== 0) throw new Error(`Note API code ${body.code}: ${method}`);
    return body.data;
  }

  noteGroups(token: string): Promise<Array<{ id: number; name: string }>> {
    return this.note(token, 'GET', '/v1/note/group/list?with_note=false');
  }

  createNoteGroup(token: string, name: string): Promise<unknown> {
    return this.note(token, 'POST', '/v1/note/group', { name });
  }

  noteList(token: string, page: number, pageSize: number): Promise<{ data: NoteRow[]; last_page: number }> {
    const qs = new URLSearchParams({
      with_brief: 'false',
      keyword: '',
      page: String(page),
      page_size: String(pageSize),
      with_page: 'true',
    });
    return this.note(token, 'GET', `/v1/note/list?${qs}`);
  }

  createNote(token: string): Promise<{ id: number }> {
    return this.note(token, 'POST', '/v1/note', { content: '', version: 2 });
  }

  updateNote(token: string, fields: { id: number; title: string; note_group_id?: number }): Promise<unknown> {
    return this.note(token, 'PUT', '/v1/note', fields);
  }

  deleteNote(token: string, id: number): Promise<unknown> {
    return this.note(token, 'DELETE', '/v1/note', { id });
  }
}
