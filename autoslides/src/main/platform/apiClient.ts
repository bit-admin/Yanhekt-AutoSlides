// The main process's Yanhekt client: the one object the rest of main (IPC,
// the CLI, the video proxy, downloads, the course index) asks about Yanhekt.
//
// It composes the layers in ./yanhekt/ and sends nothing itself:
//   cbizClient.ts     the only sender (headers, Bearer policy, catalog)
//   cbizEndpoints.ts  every endpoint, one method each, with its auth and term rules
//   courseTerms.ts    which courses are from an earlier term
//   lectureSource.ts  courses, sessions, mic, watch positions: the source order (D1–D8)
// What stays here is the simple catalog reads and writes (account, lives,
// course search, subscriptions, the current term, the video token): one
// endpoint and one envelope check each.
import { createLogger } from '@main/infra/logger';
import { IntranetApiTransport } from '@main/platform/intranetApiTransport';
import { cbizEnvelopeError, isCbizOk } from '@main/platform/cbizEnvelope';
import type { ConfigService } from '@main/platform/configService';
import type { YanhektCatalogSink } from '@main/platform/yanhektCatalog';
import { termKeyOf } from '@common/searchSources';
import { CbizClient } from '@main/platform/yanhekt/cbizClient';
import { CbizEndpoints, type SemesterTag } from '@main/platform/yanhekt/cbizEndpoints';
import { CourseTerms } from '@main/platform/yanhekt/courseTerms';
import { LectureSource } from '@main/platform/yanhekt/lectureSource';
import { NO_LOCAL_FACTS, type LocalCourseFacts } from '@main/platform/yanhekt/localFacts';
import type { UserData, TokenVerificationResult, LiveListResponse, CourseListResponse, SubscriptionListResponse, SessionData, CourseInfoResponse, SemesterOption, SessionDownloadInfo, CourseDetailResponse, LiveDetailIds, CourseRef } from '@common/apiTypes';

export type { UserData, TokenVerificationResult, LiveStream, LiveListResponse, CourseData, CourseListResponse, SubscriptionCourseRow, SubscriptionListResponse, SessionData, CourseInfoResponse, SemesterOption } from '@common/apiTypes';
export { YANHEKT_CLIENT_HEADERS } from '@main/platform/yanhekt/cbizClient';
export { YanhektLookupError } from '@main/platform/yanhekt/errors';
export type { IndexedCourseHint, LocalCourseFacts } from '@main/platform/yanhekt/localFacts';

const log = createLogger('PlatformApiClient');

/** How long a known current term is used before Yanhekt is asked again. */
const CURRENT_TERM_TTL_MS = 60 * 60 * 1000;

export class ApiClient {
  private readonly cbiz: CbizClient;
  /**
   * Every endpoint this client asks. ShareService (upload) and
   * CourseCloudStore (notes) build their own CbizEndpoints over the same
   * transport: their calls always carry the Bearer and use `plain` headers,
   * so "prefer anonymous" and the catalog never apply to them.
   */
  private readonly endpoints: CbizEndpoints;
  private readonly terms: CourseTerms;
  private readonly lectures: LectureSource;
  /**
   * Session ids of a course when Yanhekt's lists are empty. main.ts hands in
   * the course lookup (the index on this computer, then online, per Settings
   * → Search), which alone decides where the index is read; none until then.
   */
  private sessionIdSource: (courseId: string, token: string) => Promise<string[]> = async () => [];
  /** The course index on this computer, for earlier terms' courses and sessions. */
  private localCourseFacts: LocalCourseFacts = NO_LOCAL_FACTS;
  /** Asked for an API credential on every token Yanhekt accepts; none until main.ts sets it. */
  private credentialIssuer: { credentialFor(token: string): Promise<unknown> } | null = null;
  /** Whether a fetched current term is saved for later fallback (off for command-line runs). */
  private saveSemesterCache = true;
  /** The current term key, kept for {@link CURRENT_TERM_TTL_MS}. */
  private currentTerm: { at: number; value: Promise<string | null> } | null = null;

  constructor(private configService?: ConfigService, transport: IntranetApiTransport = new IntranetApiTransport()) {
    this.cbiz = new CbizClient(transport, () => !!this.configService?.getPreferAnonymousApiRequests());
    this.endpoints = new CbizEndpoints(this.cbiz);
    this.terms = new CourseTerms(() => this.currentTermKey(), () => this.localCourseFacts);
    // Through `this`, so one earlier-term set serves the run (and a test can stand in for it).
    this.lectures = new LectureSource({
      endpoints: this.endpoints,
      isEarlier: (courseId, term) => this.isEarlierTermCourse(courseId, term),
      markEarlier: (courseId) => this.terms.mark(courseId),
      localFacts: () => this.localCourseFacts,
      sessionIdSource: () => this.sessionIdSource,
    });
  }

  /** Record raw cbiz responses (Developer mode). A throw there never fails the request. */
  setCatalogSink(sink: YanhektCatalogSink | null): void {
    this.cbiz.setCatalogSink(sink);
  }

  /** Who gets a credential for each token that checks out (platform/apiCredential.ts). */
  setCredentialIssuer(issuer: { credentialFor(token: string): Promise<unknown> } | null): void {
    this.credentialIssuer = issuer;
  }

  setSessionIdSource(source: (courseId: string, token: string) => Promise<string[]>): void {
    this.sessionIdSource = source;
  }

  setLocalCourseFacts(facts: LocalCourseFacts): void {
    this.localCourseFacts = facts;
  }

  /** A command-line run reads the cached current term but never writes it (a run never writes config). */
  setSemesterCacheWrites(enabled: boolean): void {
    this.saveSemesterCache = enabled;
  }

  // ── Terms ───────────────────────────────────────────────────────────────

  /**
   * The current term's key (`2026-2027-1`). The term saved by
   * {@link getAvailableSemesters} is used while it is under an hour old;
   * otherwise Yanhekt is asked (and that falls back to the saved term).
   * Null when neither answers.
   */
  currentTermKey(): Promise<string | null> {
    const now = Date.now();
    if (this.currentTerm && now - this.currentTerm.at < CURRENT_TERM_TTL_MS) return this.currentTerm.value;
    const saved = this.configService?.getCachedCurrentSemester() ?? null;
    let value: Promise<string | null>;
    if (saved && now - saved.savedAt < CURRENT_TERM_TTL_MS) {
      const { schoolYear, semester } = ApiClient.parseSemesterName(saved.name);
      value = Promise.resolve(termKeyOf(schoolYear, semester));
    } else {
      value = this.getAvailableSemesters()
        .then(([option]) => (option ? termKeyOf(option.schoolYear, option.semester) : null))
        .catch(() => null);
    }
    this.currentTerm = { at: now, value };
    void value.then((term) => {
      if (term === null) this.currentTerm = null;
    });
    return value;
  }

  /** Whether Yanhekt refuses everything about this course but its `/v1` list (yanhekt/courseTerms.ts). */
  isEarlierTermCourse(courseId: string, term?: string | null): Promise<boolean> {
    return this.terms.isEarlier(courseId, term);
  }

  /**
   * The terms the picker offers: only the current one. Yanhekt dropped the
   * `semesters` row from `/v1/tag/list` (2026-10), so there is no term list
   * upstream any more; `/v1/tag/semester/default` names the current term.
   *
   * Each answer is saved in the store; when the request fails, the last saved
   * term is returned instead, so a failed request does not empty the picker.
   * With nothing saved yet the error is thrown (no hardcoded fallback).
   */
  async getAvailableSemesters(): Promise<SemesterOption[]> {
    let tag: { id: number; name: string };
    try {
      tag = await this.getDefaultSemesterTag();
      if (this.saveSemesterCache && this.configService) {
        try {
          this.configService.setCachedCurrentSemester({ id: Number(tag.id), name: tag.name, savedAt: Date.now() });
        } catch (error) {
          log.warn('Could not save the current semester:', error);
        }
      }
    } catch (error) {
      const cached = this.configService?.getCachedCurrentSemester() ?? null;
      if (!cached) throw error;
      log.warn(`Current semester request failed; using the one saved ${new Date(cached.savedAt).toISOString()}:`, error);
      tag = cached;
    }
    const { schoolYear, semester, labelEn } = ApiClient.parseSemesterName(tag.name);
    return [{ id: Number(tag.id), label: tag.name, labelEn, schoolYear, semester }];
  }

  /** `GET /v1/tag/semester/default`: the current term's tag row. */
  private async getDefaultSemesterTag(): Promise<SemesterTag> {
    const { status, body } = await this.endpoints.currentSemesterTag();
    if (!body || (body.code !== 0 && body.code !== "0") || !body.data?.id || !body.data.name) {
      throw new Error(`Failed to get the current semester: ${body?.message || `HTTP ${status}`}`);
    }
    return body.data;
  }

  /** "2025-2026 第一学期" → school year 2025, semester 1, "2025 Fall" ("第二学期" → "2026 Spring"). */
  private static parseSemesterName(name: string): { schoolYear: number; semester: number; labelEn: string } {
    const match = name.match(/(\d{4})-(\d{4})\s+(第[一二]学期)/);
    if (!match) {
      return { schoolYear: 0, semester: 1, labelEn: name };
    }
    const startYear = parseInt(match[1]);
    const endYear = parseInt(match[2]);
    const semester = match[3] === '第一学期' ? 1 : 2;
    return { schoolYear: startYear, semester, labelEn: semester === 1 ? `${startYear} Fall` : `${endYear} Spring` };
  }

  // ── Account ─────────────────────────────────────────────────────────────

  async verifyToken(token: string): Promise<TokenVerificationResult> {
    try {
      const { body: data } = await this.endpoints.user(token);
      if (data && (data.code === 0 || data.code === "0")) {
        const userData: UserData = {
          badge: data.data?.badge || "",
          nickname: data.data?.nickname || "",
          gender: data.data?.gender || 3,
          phone: data.data?.phone || ""
        };

        // Every accepted token gets an API credential: the one held for it
        // while it has 10 minutes left (the same token checked again, as on a
        // window reload), else a new one. Sign-in never waits on it; a failure only
        // means the next API call asks again.
        if (this.credentialIssuer) {
          void this.credentialIssuer.credentialFor(token).catch(() => { /* asked again on use */ });
        }
        return { valid: true, userData };
      }
      return { valid: false, userData: null };
    } catch (error: unknown) {
      log.error('Token verification error:', error);
      const errorObj = error as { code?: string; message?: string };
      if (errorObj.code === 'ENOTFOUND' || errorObj.code === 'ECONNREFUSED' ||
        errorObj.code === 'ETIMEDOUT' || errorObj.message?.includes('timeout')) {
        return { valid: false, userData: null, networkError: true };
      }
      return { valid: false, userData: null, networkError: false };
    }
  }

  /**
   * Best-effort server-side session revoke. Callers fire-and-forget this so
   * local sign-out never waits on the network; failures are logged only.
   */
  async revokeToken(token: string): Promise<void> {
    if (!token) return;
    try {
      await this.endpoints.casLogout(token);
    } catch (error: unknown) {
      log.error('Token revoke error:', error);
    }
  }

  // ── Catalog reads and writes (one endpoint each) ────────────────────────

  /** The envelope when it is ok, else its error (cbizEnvelope.ts words the known codes); logged under `what`. */
  private async checked<T extends { code: number | string; message: string }>(what: string, call: () => Promise<T>): Promise<T> {
    try {
      const body = await call();
      if (!isCbizOk(body)) throw cbizEnvelopeError(body);
      return body;
    } catch (error: unknown) {
      log.error(`Failed to ${what}:`, error);
      throw error;
    }
  }

  /** type 0 = the public catalog (anonymous-ok); 1 = the account's own lives. */
  async getLiveList(token: string, page = 1, pageSize = 16, userRelationshipType = 0): Promise<LiveListResponse> {
    const relation = userRelationshipType === 1 ? 1 : 0;
    return (await this.checked('get live list', () => this.endpoints.liveList(token, page, pageSize, relation))).data;
  }

  async getPersonalLiveList(token: string, page = 1, pageSize = 16): Promise<LiveListResponse> {
    return this.getLiveList(token, page, pageSize, 1);
  }

  async searchLiveList(token: string, keyword: string, page = 1, pageSize = 16): Promise<LiveListResponse> {
    return (await this.checked('search live list', () => this.endpoints.liveSearch(token, keyword, page, pageSize))).data;
  }

  /** The current term's course search. Earlier terms are the course index's (CourseLookup). */
  async getCourseList(token: string, options: {
    semesters?: number[];
    page?: number;
    pageSize?: number;
    keyword?: string;
  } = {}): Promise<CourseListResponse> {
    const { semesters = [], page = 1, pageSize = 16, keyword = '' } = options;
    const params = new URLSearchParams();
    semesters.forEach((semesterId) => params.append('semesters[]', semesterId.toString()));
    params.append('page', page.toString());
    params.append('page_size', pageSize.toString());
    if (keyword && keyword.trim()) params.append('keyword', keyword.trim());
    return (await this.checked('get course list', () => this.endpoints.courseList(token, params))).data;
  }

  async getPersonalCourseList(token: string, options: { page?: number; pageSize?: number } = {}): Promise<CourseListResponse> {
    const { page = 1, pageSize = 16 } = options;
    const params = new URLSearchParams();
    params.append('page', page.toString());
    params.append('page_size', pageSize.toString());
    params.append('user_relationship_type', '1');
    params.append('with_introduction', 'true');
    return (await this.checked('get personal course list', () => this.endpoints.privateCourseList(token, params))).data;
  }

  /**
   * One page of the account's Yanhekt course subscriptions. Default upstream
   * page_size is 4 when omitted — always pass an explicit pageSize (100 is
   * enough for typical accounts; callers should paginate on last_page).
   */
  async getSubscriptionList(token: string, options: { page?: number; pageSize?: number } = {}): Promise<SubscriptionListResponse> {
    const { page = 1, pageSize = 100 } = options;
    return (await this.checked('get subscription list', () => this.endpoints.subscriptionList(token, page, pageSize))).data;
  }

  async subscribeCourse(token: string, courseId: string): Promise<void> {
    await this.checked('subscribe course', () => this.endpoints.subscribe(token, courseId, true));
  }

  async unsubscribeCourse(token: string, courseId: string): Promise<void> {
    await this.checked('unsubscribe course', () => this.endpoints.subscribe(token, courseId, false));
  }

  /**
   * The session behind a live broadcast and its course's registrar number,
   * from one `/v1/live?id=` detail. Null when the broadcast cannot be read;
   * `sessionId` null when the answer has no numeric id.
   */
  async getLiveDetail(liveId: string, token: string): Promise<LiveDetailIds | null> {
    try {
      return await this.readLiveDetail(liveId, token);
    } catch (error: unknown) {
      log.warn('Failed to look up the session of live', liveId, error);
      return null;
    }
  }

  /** {@link getLiveDetail} for a caller that tells "no answer" apart: a failed request throws. */
  async readLiveDetail(liveId: string, token: string): Promise<LiveDetailIds | null> {
    const response = await this.endpoints.liveDetail(token, liveId);
    if (response.code !== 0 && response.code !== '0') return null;
    const id = response.data?.session?.id;
    const text = id == null ? '' : String(id).trim();
    const course = response.data?.course;
    const sessionCourse = response.data?.session?.course_id;
    // The course's facts only when the course is the session's (it always was in samples).
    const sameCourse = course?.id != null && (sessionCourse == null || String(course.id) === String(sessionCourse));
    const number = sameCourse && course?.number != null ? String(course.number).trim() : '';
    const rooms = sameCourse && Array.isArray(course?.classrooms)
      ? course.classrooms.map((room) => room?.name?.trim()).filter((name): name is string => !!name)
      : [];
    return {
      sessionId: /^\d+$/.test(text) ? text : null,
      courseNumber: number || null,
      ...(rooms.length > 0 ? { classrooms: rooms } : {}),
    };
  }

  /**
   * Report the playhead for one recorded session (the official player's heartbeat).
   *
   * `seconds` is expected on a 5-second grid — that is all the official site ever
   * sends, and matching it keeps our traffic indistinguishable from a browser's.
   */
  async reportSessionProgress(sessionId: string, seconds: number, token: string): Promise<void> {
    await this.checked('report session progress', () => this.endpoints.putProgress(token, sessionId, seconds));
  }

  /** The `Xvideo_Token` for CDN signing; anonymous-ok (no Bearer with "prefer anonymous", or for yhdl). */
  async getVideoToken(token: string): Promise<string> {
    return (await this.checked('get video token', () => this.endpoints.videoToken(token))).data.token;
  }

  // ── Courses and sessions (decisions in yanhekt/lectureSource.ts) ─────────
  // Pass every fact you hold: `term` (a term key, `2025-2026-1`) whenever the
  // course row, pin or snapshot carries one (`courseTermKey`), and a
  // `CourseRef` wherever the course is known.

  /** Names only (a live card's English title); never throws. */
  getCourseNames(courseId: string, token: string): Promise<{ nameZh: string; nameEn?: string } | null> {
    return this.lectures.courseNames(courseId, token);
  }

  /** `/v1/course` alone; throws for an earlier term's course (D4). */
  getCourseDetail(courseId: string, token: string, term?: string | null): Promise<CourseDetailResponse> {
    return this.lectures.courseDetail(courseId, token, term);
  }

  /** {@link getCourseDetail}, null for an earlier term's course. */
  getCourseDetailIfAvailable(courseId: string, token: string, term?: string | null): Promise<CourseDetailResponse | null> {
    return this.lectures.courseDetailIfAvailable(courseId, token, term);
  }

  /** {@link getCourseDetail}, else the course index on this computer, else empty facts. */
  getCourseDetailOrIndex(courseId: string, token: string, term?: string | null): Promise<CourseDetailResponse> {
    return this.lectures.courseDetailOrIndex(courseId, token, term);
  }

  /** A course's sessions: `/v1`, then `/v2` and the Index for a current-term course (D1–D3). */
  getCourseSessions(courseId: string, token: string, term?: string | null): Promise<SessionData[]> {
    return this.lectures.courseSessions(courseId, token, term);
  }

  /** Course facts + sessions (the course page). */
  getCourseInfo(courseId: string, token: string, term?: string | null): Promise<CourseInfoResponse> {
    return this.lectures.courseInfo(courseId, token, term);
  }

  /** Titles for a cloned share link, from lists and course facts only (D7). */
  getLectureTitles(courseId: string, sessionId: string | undefined, token: string): Promise<{ courseTitle: string; sessionTitle: string }> {
    return this.lectures.lectureTitles(courseId, sessionId, token);
  }

  /**
   * One recorded session from its id alone (D5): only for features that start
   * from a bare session id (Open by ID, the Download panel's session-id box,
   * the CLI). Anything that knows the course uses the course's sessions.
   */
  getSessionDownloadInfo(sessionId: string, token: string, listToken?: () => string): Promise<SessionDownloadInfo> {
    return this.lectures.sessionDownloadInfo(sessionId, token, listToken);
  }

  /** The account's raw watch position for a session of a known course (D5'; never anonymous, never memoized). */
  getSessionProgress(sessionId: string, token: string, course: CourseRef): Promise<unknown> {
    return this.lectures.sessionProgress(sessionId, token, course);
  }

  /** The classroom mic URL for one video of a known course (D6). */
  getVideoAssets(videoId: string, token: string, course: CourseRef): Promise<{ audioUrl?: string }> {
    return this.lectures.videoAssets(videoId, token, course);
  }
}

// Maintain backward compatibility
export const MainApiClient = ApiClient;
