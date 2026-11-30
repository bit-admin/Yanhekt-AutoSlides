// Courses, sessions, playback URLs, mic tracks and watch positions: which
// Yanhekt endpoint answers, in what order, and what a refusal means.
//
// The decisions, all here (endpoints in ./cbizEndpoints.ts, terms in ./courseTerms.ts).
// docs/yanhekt-requests.md has them with the endpoint table and, per feature,
// what each caller knows and passes. Callers pass every fact they hold; the
// fallbacks below are for features that start from a bare id.
//
// D1. The signed-in `/v1` session list is the primary source for a course's
//     sessions in every term. It carries the playback URLs, the mic URL and
//     the account's watch position, and it is the only endpoint that still
//     answers for an earlier term's course.
// D2. Only for a course not known to be earlier, an empty `/v1` list is
//     checked against `/v2` (owner: kept in case `/v1` turns unreliable), and
//     when both are empty, against the session ids the course index holds
//     (each read by id: session detail + `/v1/video`). An earlier term's
//     course never asks `/v2` or by id: Yanhekt refuses them (`12121028`).
// D3. A `/v1` failure is thrown; a `/v2` failure keeps the empty answer (its
//     expiry code marks the course earlier); an Index failure is `[]`.
// D4. Course facts: `/v1/course` for a course not known to be earlier, else
//     the course index on this computer, else empty facts (callers keep a
//     title they already have). An expiry answer marks the course.
// D5. A session known only by its id ({@link sessionDownloadInfo}; Open by ID,
//     the Download panel's session-id box, the CLI). The one place that
//     guesses a course:
//       a. the course index on this computer maps the session to its course;
//          an earlier term's → that course's `/v1` list;
//       b. otherwise by id (session detail, then `/v1/video`); a refusal on
//          either → the `/v1` list of the course the detail named, else the
//          index's.
//     The list needs a token; a by-id read does not (a terminal `yhdl` run
//     reads credentials only when the list is needed, `listToken`).
// D5'. A session whose course the caller knows (`CourseRef`; the watch
//     position): an earlier term's course (T1, with the caller's term) →
//     its `/v1` list; otherwise by id, and a refusal → that course's list.
//     No index scan, no guessing.
// D6. The mic URL of a video, with its `CourseRef`: a `/v1` list row already
//     read answers it (no request; every `/v1` read keeps its rows' answers,
//     `listAudio`); an earlier term's course reads its `/v1` list; else
//     `/v1/video`, whose refusal reads the list. `/v1/video` answers are not
//     kept here: a new recording's mic may appear later.
// Callers pass the term they hold (`CourseRef.term`, `term` arguments). With
// it the earlier-term check (T1) needs neither the course index nor a refused
// request.
// D7. Session titles and course titles for a cloned share link come from the
//     lists and the course facts only, never by id or the online Index.
// D8. An empty list is an answer (no recordings, or no permission: Yanhekt
//     cannot tell them apart), never an error.
import type { CourseDetailResponse, CourseInfoResponse, CourseRef, SessionData, SessionDownloadInfo } from '@common/apiTypes';
import { termKeyOf } from '@common/searchSources';
import { parseUserProgress } from '@common/watchProgress';
import { createLogger } from '@main/infra/logger';
import { cbizEnvelopeError } from '@main/platform/cbizEnvelope';
import type { CbizEndpoints, SessionDetailBody, SessionListRow } from './cbizEndpoints';
import { CourseExpiredError, YanhektLookupError, isExpiredCode } from './errors';
import { splitTerm, type IndexedCourseHint, type LocalCourseFacts } from './localFacts';

const log = createLogger('PlatformApiClient');

/** Parallel session reads when the list comes from the Index. */
const INDEX_SESSION_CONCURRENCY = 6;
/** Mic answers kept from `/v1` session lists (oldest dropped first). */
const LIST_AUDIO_LIMIT = 5000;

const ok = (code: unknown): boolean => code === 0 || code === '0';

export interface LectureSourceDeps {
  endpoints: CbizEndpoints;
  /** Earlier-term check (./courseTerms.ts), through ApiClient so one set serves the run. */
  isEarlier: (courseId: string, term?: string | null) => Promise<boolean>;
  markEarlier: (courseId: string | null | undefined) => void;
  localFacts: () => LocalCourseFacts;
  /** Session ids of a course from the course index (CourseLookup.sessionIds, per Settings → Search). */
  sessionIdSource: () => (courseId: string, token: string) => Promise<string[]>;
}


export class LectureSource {
  /**
   * Mic URLs from every `/v1` session list read, by video id; undefined = the
   * row has none (D6). The next read of the same list replaces its rows' answers.
   */
  private readonly listAudio = new Map<string, string | undefined>();

  constructor(private readonly deps: LectureSourceDeps) {}

  private get api(): CbizEndpoints {
    return this.deps.endpoints;
  }

  // ── Course facts (D4) ───────────────────────────────────────────────────

  /**
   * One course's detail from `/v1/course` alone — names, teachers, term,
   * college. Anonymous-ok. Throws `CourseExpiredError` for an earlier term's
   * course, without asking when it is already known to be one.
   */
  async courseDetail(courseId: string, token: string, term?: string | null): Promise<CourseDetailResponse> {
    if (await this.deps.isEarlier(courseId, term)) {
      throw new CourseExpiredError(`Course ID: ${courseId} is from an earlier term`);
    }
    const body = await this.api.course(token, courseId, true);

    if (!ok(body.code)) {
      if (isExpiredCode(body.code)) {
        this.deps.markEarlier(courseId);
        throw new CourseExpiredError(`Course ID: ${courseId}, ${body.message}`);
      }
      switch (body.code) {
        case 12111010:
          throw new YanhektLookupError("Course not found, please check if course ID is correct", 'not_found');
        case 13001001:
        case 99151011:
          throw cbizEnvelopeError(body);
        default:
          throw new Error(`Course ID: ${courseId}, ${body.message}`);
      }
    }

    const d = body.data;
    const professorNames = (d.professors || []).map((p) => p.name?.trim()).filter((n): n is string => !!n);
    return {
      course_id: courseId,
      title: d.name_zh.trim(),
      title_en: d.name_en?.trim() || undefined,
      professor: professorNames[0] || "Unknown Teacher",
      professors: professorNames,
      number: d.number ? String(d.number) : undefined,
      college_name: d.college_name,
      school_year: d.school_year,
      semester: d.semester,
      image_url: d.image_url || d.college?.image_url || undefined,
    };
  }

  /** {@link courseDetail}, with an earlier term's course as null (its facts are gone, not its recordings). */
  async courseDetailIfAvailable(courseId: string, token: string, term?: string | null): Promise<CourseDetailResponse | null> {
    try {
      return await this.courseDetail(courseId, token, term);
    } catch (error: unknown) {
      if (!(error instanceof CourseExpiredError)) throw error;
      return null;
    }
  }

  /** {@link courseDetail}, else the course index on this computer, else empty facts (D4). */
  async courseDetailOrIndex(courseId: string, token: string, term?: string | null): Promise<CourseDetailResponse> {
    const detail = await this.courseDetailIfAvailable(courseId, token, term);
    if (detail) return detail;
    const row = await this.deps.localFacts().course(String(courseId)).catch(() => null);
    if (!row) return { course_id: String(courseId), title: '', professor: '' };
    return {
      course_id: String(courseId),
      title: row.name,
      professor: row.teachers[0] ?? '',
      professors: [...row.teachers],
      number: row.number ?? undefined,
      ...splitTerm(row.term),
    };
  }

  /**
   * Course names only (a live card's English title). The index's Chinese
   * name for an earlier term's course. Never throws: null instead.
   */
  async courseNames(courseId: string, token: string): Promise<{ nameZh: string; nameEn?: string } | null> {
    try {
      if (await this.deps.isEarlier(courseId)) {
        const row = await this.deps.localFacts().course(String(courseId)).catch(() => null);
        return row?.name ? { nameZh: row.name } : null;
      }
      const body = await this.api.course(token, courseId, false);
      if (isExpiredCode(body.code)) this.deps.markEarlier(courseId);
      if (!ok(body.code)) return null;
      const nameZh = body.data?.name_zh?.trim() ?? '';
      const nameEn = body.data?.name_en?.trim() || undefined;
      return nameZh || nameEn ? { nameZh, nameEn } : null;
    } catch (error: unknown) {
      log.warn('Failed to read course names:', error);
      return null;
    }
  }

  // ── Session lists (D1–D3, D8) ───────────────────────────────────────────

  /** One raw list read. Throws on a non-zero `code` (`CourseExpiredError` for expiry). A `/v1` read keeps its mic answers. */
  private async listRows(version: 'v1' | 'v2', courseId: string, token: string): Promise<SessionListRow[]> {
    const body = await this.api.sessionList(token, version, courseId);
    if (!ok(body.code)) {
      const message = `Failed to get course sessions: ${body.message}`;
      if (isExpiredCode(body.code)) throw new CourseExpiredError(message);
      throw new Error(message);
    }
    const rows = body.data ?? [];
    if (version === 'v1') this.rememberListAudio(rows);
    return rows;
  }

  private rememberListAudio(rows: SessionListRow[]): void {
    for (const row of rows) {
      const video = row.videos?.[0];
      if (video?.id == null || String(video.id) === '') continue;
      const key = String(video.id);
      this.listAudio.delete(key);
      this.listAudio.set(key, video.audio?.trim() || undefined);
    }
    while (this.listAudio.size > LIST_AUDIO_LIMIT) {
      this.listAudio.delete(this.listAudio.keys().next().value as string);
    }
  }

  /** A course's rows: `/v1`, and `/v2` only when that is empty for a course not known to be earlier (D2, D3). */
  async sessionRows(courseId: string, token: string, term?: string | null): Promise<{ rows: SessionListRow[]; earlier: boolean }> {
    let earlier = await this.deps.isEarlier(courseId, term);
    let rows = await this.listRows('v1', courseId, token);
    if (rows.length === 0 && !earlier) {
      try {
        rows = await this.listRows('v2', courseId, token);
      } catch (error: unknown) {
        earlier = error instanceof CourseExpiredError;
        if (earlier) this.deps.markEarlier(courseId);
        log.debug('/v2 session list unavailable for course', courseId, error instanceof Error ? error.message : error);
      }
    }
    return { rows, earlier };
  }

  /** A course's sessions as the app shows them; the course index's ids when both lists are empty (D2). */
  async courseSessions(courseId: string, token: string, term?: string | null): Promise<SessionData[]> {
    const { rows, earlier } = await this.sessionRows(courseId, token, term);
    if (rows.length === 0) return earlier ? [] : this.sessionsFromIndex(String(courseId), token);

    return rows.map((row) => {
      const video = row.videos && row.videos.length > 0 ? row.videos[0] : null;
      const videoId = video ? video.id : '';
      return {
        session_id: row.id,
        video_id: videoId,
        title: row.title,
        duration: video ? parseInt(video.duration) : 0,
        week_number: row.week_number,
        day: row.day,
        started_at: row.started_at,
        ended_at: row.ended_at,
        main_url: video ? video.main : '',
        vga_url: video ? video.vga : '',
        audio_url: video?.audio?.trim() || undefined,
        watched_seconds: parseUserProgress(row.user_progress)?.current,
        id: videoId,
      };
    });
  }

  /**
   * A course's sessions from the Index's session ids (current term only),
   * each read by id. Only sessions with a stream are kept, as the lists
   * give. A session that fails to read, or belongs to another course, is
   * dropped; an Index failure is `[]`.
   */
  private async sessionsFromIndex(courseId: string, token: string): Promise<SessionData[]> {
    let ids: string[];
    try {
      ids = await this.deps.sessionIdSource()(courseId, token);
    } catch (error: unknown) {
      log.warn('Index session list unavailable for course', courseId, error);
      return [];
    }
    const rows: Array<SessionData | null> = new Array(ids.length).fill(null);
    let next = 0;
    const worker = async () => {
      while (next < ids.length) {
        const i = next++;
        try {
          rows[i] = await this.sessionRowById(ids[i], courseId, token);
        } catch (error: unknown) {
          log.warn('Index session unavailable:', ids[i], error);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(INDEX_SESSION_CONCURRENCY, ids.length) }, worker));
    return rows.filter((r): r is SessionData => r !== null);
  }

  /** One list row rebuilt from session detail + `/v1/video`; null when it is not this course's or has no stream. */
  private async sessionRowById(sessionId: string, courseId: string, token: string): Promise<SessionData | null> {
    const detail = await this.api.sessionDetail(token, sessionId, 'facts');
    if (!ok(detail.code) || !detail.data || Array.isArray(detail.data) || !detail.data.id) {
      throw new Error(`Session ${sessionId}: ${detail.message || 'not found'}`);
    }
    const s = detail.data;
    if (String(s.course?.id ?? s.course_id) !== courseId) return null;

    // Future and unrecorded sessions have no video yet.
    const videoId = s.video_ids && s.video_ids.length > 0 ? String(s.video_ids[0]) : '';
    if (!videoId) return null;
    const res = await this.api.video(token, videoId);
    const video = ok(res.code) ? res.data : null;
    if (!video?.main?.trim() && !video?.vga?.trim()) return null;
    const realVideoId = video.id != null ? String(video.id) : videoId;
    return {
      session_id: String(s.id),
      video_id: realVideoId,
      title: s.title,
      duration: parseInt(String(video.duration ?? 0)) || 0,
      week_number: s.week_number,
      day: Number(s.day),
      started_at: s.started_at,
      ended_at: s.ended_at,
      main_url: video.main?.trim() || '',
      vga_url: video.vga?.trim() || '',
      audio_url: video.audio?.trim() || undefined,
      id: realVideoId,
    };
  }

  /** Course facts + its sessions, the course page's one read (D4, D1, D8). */
  async courseInfo(courseId: string, token: string, term?: string | null): Promise<CourseInfoResponse> {
    try {
      const detail = await this.courseDetailOrIndex(courseId, token, term);
      const videos = await this.courseSessions(
        courseId,
        token,
        term ?? (detail.school_year && detail.semester != null ? termKeyOf(detail.school_year, detail.semester) : null),
      );
      return { ...detail, videos };
    } catch (error: unknown) {
      log.error('Failed to get course info:', error);
      throw error;
    }
  }

  /** Canonical course and session titles of one lecture (D7). '' when unknown; a failed request only empties its title. */
  async lectureTitles(courseId: string, sessionId: string | undefined, token: string): Promise<{ courseTitle: string; sessionTitle: string }> {
    const [detail, rows] = await Promise.all([
      this.courseDetailOrIndex(courseId, token).catch((error: unknown) => {
        log.debug('Course title unavailable for', courseId, error instanceof Error ? error.message : error);
        return null;
      }),
      sessionId
        ? this.sessionRows(courseId, token).then((r) => r.rows).catch((error: unknown) => {
          log.debug('Session list unavailable for course', courseId, error instanceof Error ? error.message : error);
          return [] as SessionListRow[];
        })
        : Promise.resolve([] as SessionListRow[]),
    ]);
    const row = sessionId ? rows.find((r) => String(r.id) === String(sessionId)) : undefined;
    return {
      courseTitle: detail?.title?.trim() ?? '',
      sessionTitle: typeof row?.title === 'string' ? row.title.trim() : '',
    };
  }

  // ── A session by id (D5) ────────────────────────────────────────────────

  /**
   * D5 a: the course the local index places the session in, and whether it
   * is an earlier term's (then its list is read, not the session by id).
   */
  private async indexedCourseOf(sessionId: string): Promise<{ hint: IndexedCourseHint | null; earlier: boolean }> {
    const hint = await this.deps.localFacts().courseOfSession(sessionId).catch((error: unknown) => {
      log.warn('Course index lookup failed for session', sessionId, error);
      return null;
    });
    return { hint, earlier: !!hint && (await this.deps.isEarlier(hint.id, hint.term)) };
  }

  /**
   * Resolve one recorded session from its id alone (D5): the entry point for
   * features that start from a bare session id. A caller that knows the
   * course should not come here. Throws
   * `YanhektLookupError`: `not_found`, `no_recording`, `expired` (an earlier
   * term's session the local index or the list does not give),
   * `auth_required` (the list needs a token). `listToken` is asked only when
   * the list is read; it defaults to `token`.
   */
  async sessionDownloadInfo(sessionId: string, token: string, listToken: () => string = () => token): Promise<SessionDownloadInfo> {
    const { hint, earlier } = await this.indexedCourseOf(sessionId);
    if (hint && earlier) return this.sessionFromList(sessionId, hint.id, listToken, hint);

    const detail = await this.api.sessionDetail(token, sessionId, 'facts');
    if (isExpiredCode(detail.code)) {
      // The detail names no course when it refuses: the index's is the only one.
      this.deps.markEarlier(hint?.id);
      return this.sessionFromList(sessionId, hint?.id ?? null, listToken, hint);
    }
    if (!ok(detail.code) || !detail.data || Array.isArray(detail.data) || !detail.data.id) {
      throw new YanhektLookupError(`Session ${sessionId} not found`, 'not_found');
    }

    const s = detail.data;
    const videoId = s.video_ids && s.video_ids.length > 0 ? String(s.video_ids[0]) : '';
    if (!videoId) throw new YanhektLookupError(`Session ${sessionId} has no recording yet`, 'no_recording');

    const video = await this.api.video(token, videoId);
    const course = courseOfDetail(s);
    if (isExpiredCode(video.code)) {
      this.deps.markEarlier(course.id);
      return this.sessionFromList(sessionId, course.id, listToken, hint, course);
    }
    if (!ok(video.code)) throw new Error(`Failed to get video for session ${sessionId}: ${video.message}`);

    const v = video.data || { id: videoId };
    return {
      session: {
        id: videoId,
        session_id: String(s.id),
        video_id: videoId,
        title: s.title,
        duration: parseInt(String(v.duration ?? 0)) || 0,
        week_number: s.week_number,
        day: Number(s.day),
        started_at: s.started_at,
        ended_at: s.ended_at,
        main_url: v.main?.trim() || '',
        vga_url: v.vga?.trim() || '',
      },
      course,
      audioUrl: v.audio?.trim() || undefined,
    };
  }

  /**
   * A session read off its course's signed-in `/v1` list (matched by id
   * here: the list ignores a `session_id` filter). Course facts: the session
   * detail's when it answered (`knownCourse`), else the index hint when it
   * is the same course, else the index by course id. The title names files.
   */
  private async sessionFromList(
    sessionId: string,
    courseId: string | null,
    listToken: () => string,
    hint: IndexedCourseHint | null,
    knownCourse?: SessionDownloadInfo['course'],
  ): Promise<SessionDownloadInfo> {
    if (!courseId) {
      throw new YanhektLookupError(
        `Session ${sessionId} is from an expired course, which Yanhekt no longer serves by session id, and the course index on this computer does not list it`,
        'expired',
      );
    }
    const token = listToken();
    if (!token) {
      throw new YanhektLookupError(
        `Session ${sessionId} is from an expired course; its recordings are only listed to a signed-in Yanhekt account`,
        'auth_required',
      );
    }

    this.deps.markEarlier(courseId);
    let rows: SessionListRow[];
    try {
      rows = await this.listRows('v1', courseId, token);
    } catch (error: unknown) {
      if (!(error instanceof CourseExpiredError)) throw error;
      rows = [];
    }
    const row = rows.find((r) => String(r.id) === sessionId);
    if (!row) {
      throw new YanhektLookupError(
        `Session ${sessionId} is from an expired course, and that course's session list does not include it (this account may not watch the course)`,
        'expired',
      );
    }
    const v = row.videos?.[0];
    if (!v?.main?.trim() && !v?.vga?.trim()) {
      throw new YanhektLookupError(`Session ${sessionId} has no recording yet`, 'no_recording');
    }

    const indexed = hint && hint.id === courseId
      ? hint
      : knownCourse?.title
        ? null
        : await this.deps.localFacts().course(courseId).catch(() => null);
    const course: SessionDownloadInfo['course'] = knownCourse?.title
      ? knownCourse
      : { id: courseId, title: indexed?.name ?? '', number: indexed?.number ?? undefined, ...splitTerm(indexed?.term) };
    const videoId = String(v.id);
    return {
      session: {
        id: videoId,
        session_id: String(row.id),
        video_id: videoId,
        title: row.title,
        duration: parseInt(String(v.duration ?? 0)) || 0,
        week_number: row.week_number,
        day: Number(row.day),
        started_at: row.started_at,
        ended_at: row.ended_at,
        main_url: v.main?.trim() || '',
        vga_url: v.vga?.trim() || '',
      },
      course,
      audioUrl: v.audio?.trim() || undefined,
    };
  }

  /**
   * This account's saved watch position (raw `user_progress`; `@common/watchProgress`
   * parses it), for a session whose course the caller knows (D5'). The by-id
   * read always carries the Bearer: the position only exists for its account.
   * Null when the course's list does not hold the session. Never memoized.
   */
  async sessionProgress(sessionId: string, token: string, course: CourseRef): Promise<unknown> {
    const id = String(sessionId);
    const courseId = String(course.courseId ?? '').trim();
    if (courseId && (await this.deps.isEarlier(courseId, course.term))) return this.progressFromList(id, courseId, token);

    const body = await this.api.sessionDetail(token, id, 'progress');
    if (isExpiredCode(body.code)) {
      if (!courseId) return null;
      this.deps.markEarlier(courseId);
      return this.progressFromList(id, courseId, token);
    }
    if (!ok(body.code)) throw new Error(`Failed to get session progress: ${body.message}`);
    return body.data?.user_progress ?? null;
  }

  private async progressFromList(sessionId: string, courseId: string, token: string): Promise<unknown> {
    const rows = await this.listRows('v1', courseId, token);
    return rows.find((r) => String(r.id) === sessionId)?.user_progress ?? null;
  }

  // ── Mic (D6) ────────────────────────────────────────────────────────────

  /**
   * The classroom mic URL for one video of a known course (D6); undefined =
   * none (Yanhekt only records one in rooms with a Bluetooth mic). An empty
   * course id cannot follow a refusal: video ids are not in the index.
   */
  async videoAssets(videoId: string, token: string, course: CourseRef): Promise<{ audioUrl?: string }> {
    const key = String(videoId);
    if (this.listAudio.has(key)) return { audioUrl: this.listAudio.get(key) };
    const courseId = String(course.courseId ?? '').trim();
    const fromList = async (): Promise<{ audioUrl?: string }> => {
      await this.sessionRows(courseId, token, course.term);
      return { audioUrl: this.listAudio.get(key) };
    };
    if (courseId && (await this.deps.isEarlier(courseId, course.term))) return fromList();

    const body = await this.api.video(token, videoId);
    if (isExpiredCode(body.code) && courseId) {
      this.deps.markEarlier(courseId);
      return fromList();
    }
    if (!ok(body.code)) throw new Error(`Failed to get video assets: ${body.message}`);
    return { audioUrl: body.data?.audio?.trim() || undefined };
  }
}

/** The course facts a session detail carries (canonical Chinese title). */
function courseOfDetail(s: SessionDetailBody['data']): SessionDownloadInfo['course'] {
  return {
    id: String(s.course?.id ?? s.course_id),
    title: s.course?.name_zh?.trim() || '',
    titleEn: s.course?.name_en?.trim() || undefined,
    number: s.course?.number ? String(s.course.number) : undefined,
    college_name: s.course?.college_name,
    school_year: s.course?.school_year,
    semester: s.course?.semester,
  };
}
