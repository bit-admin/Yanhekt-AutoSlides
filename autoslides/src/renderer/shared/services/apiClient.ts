import { overrides } from '../overrideRegistry'
import { cached } from './requestCache'
import { parseUserProgress, progressBucket, resumePositionFor, type SessionWatchProgress } from '@common/watchProgress';
import { createLogger } from '@shared/utils/logger';
const log = createLogger('ServicesApiClient');

import type { TokenVerificationResult, LiveListResponse, CourseListResponse, CourseInfoResponse, CourseDetailResponse, CourseRef, SemesterOption, SessionDownloadInfo, LiveDetailIds } from '@common/apiTypes';
export type { CourseRef, UserData, TokenVerificationResult, LiveStream, LiveListResponse, CourseData, CourseListResponse, SubscriptionCourseRow, SubscriptionListResponse, SessionData, CourseInfoResponse, CourseDetailResponse, SemesterOption, SessionDownloadInfo } from '@common/apiTypes';
export type { SessionWatchProgress };
import type { CourseIndexSearchResult } from '@common/courseIndexTypes';
export type { CourseIndexRow, CourseIndexSearchResult } from '@common/courseIndexTypes';

// The data source ApiClient delegates to. Default = the real preload bridge;
// a registered `overrides.apiTransport` (demo mode) returns fabricated data of
// the same shape. ApiClient keeps the error handling around these calls.
export interface ApiTransport {
  verifyToken(token: string): Promise<TokenVerificationResult>;
  getPersonalLiveList(token: string, page?: number, pageSize?: number): Promise<LiveListResponse>;
  searchLiveList(token: string, keyword: string, page?: number, pageSize?: number): Promise<LiveListResponse>;
  getCourseList(token: string, options?: { semesters?: number[]; page?: number; pageSize?: number; keyword?: string }): Promise<CourseListResponse>;
  getPersonalCourseList(token: string, options?: { page?: number; pageSize?: number }): Promise<CourseListResponse>;
  getCourseInfo(courseId: string, token: string, term?: string | null): Promise<CourseInfoResponse>;
  getCourseDetail(courseId: string, token: string): Promise<CourseDetailResponse | null>;
  /** A course index search in one term (main picks local or online per Settings → Search). */
  searchCourseIndex(token: string, term: string, keyword: string, page?: number, pageSize?: number): Promise<CourseIndexSearchResult>;
  getLiveDetail(liveId: string, token: string): Promise<LiveDetailIds | null>;
  getVideoAssets(videoId: string, token: string, courseId: string, term?: string | null): Promise<{ audioUrl?: string }>;
  getSessionDownloadInfo(sessionId: string, token: string): Promise<SessionDownloadInfo>;
  getSessionProgress(sessionId: string, token: string, courseId: string, term?: string | null): Promise<unknown>;
  reportSessionProgress(sessionId: string, seconds: number, token: string): Promise<void>;
  getAvailableSemesters(): Promise<SemesterOption[]>;
}

const realApiTransport: ApiTransport = {
  verifyToken: (token) => window.electronAPI.auth.verifyToken(token),
  getPersonalLiveList: (token, page = 1, pageSize = 16) => window.electronAPI.api.getPersonalLiveList(token, page, pageSize),
  searchLiveList: (token, keyword, page = 1, pageSize = 16) => window.electronAPI.api.searchLiveList(token, keyword, page, pageSize),
  getCourseList: (token, options = {}) => window.electronAPI.api.getCourseList(token, options),
  getPersonalCourseList: (token, options = {}) => window.electronAPI.api.getPersonalCourseList(token, options),
  getCourseInfo: (courseId, token, term) => window.electronAPI.api.getCourseInfo(courseId, token, term ?? null),
  getCourseDetail: (courseId, token) => window.electronAPI.api.getCourseDetail(courseId, token),
  getLiveDetail: (liveId, token) => window.electronAPI.api.getLiveDetail(liveId, token),
  searchCourseIndex: (token, term, keyword, page = 1, pageSize = 16) => window.electronAPI.api.searchCourseIndex(token, term, keyword, page, pageSize),
  getAvailableSemesters: () => window.electronAPI.api.getAvailableSemesters(),
  getVideoAssets: (videoId, token, courseId, term) => window.electronAPI.api.getVideoAssets(videoId, token, courseId, term ?? null),
  getSessionDownloadInfo: (sessionId, token) => window.electronAPI.api.getSessionDownloadInfo(sessionId, token),
  getSessionProgress: (sessionId, token, courseId, term) => window.electronAPI.api.getSessionProgress(sessionId, token, courseId, term ?? null),
  reportSessionProgress: (sessionId, seconds, token) =>
    window.electronAPI.api.reportSessionProgress(sessionId, seconds, token),
};

/**
 * How long a resolved read may be reused, per transport method.
 *
 * Mirrors the web client's per-endpoint table (`web/frontend/src/lib/api.ts`).
 * Reads not listed here still **coalesce** — a second identical call while one
 * is in flight joins it — they are simply never memoized.
 *
 * Auth- and playhead-sensitive methods are excluded outright — see
 * UNCACHED_METHODS below.
 */
const READ_TTL_MS: Partial<Record<keyof ApiTransport, number>> = {
  getAvailableSemesters: 60 * 60 * 1000,
  getCourseInfo: 5 * 60 * 1000,
  getCourseDetail: 5 * 60 * 1000,
  // Local and immutable: only the paging round-trip is saved.
  getCourseList: 60 * 1000,
  getPersonalCourseList: 60 * 1000,
  getPersonalLiveList: 30 * 1000,
  searchLiveList: 30 * 1000,
  getVideoAssets: 5 * 60 * 1000,
};

/**
 * Methods that pass straight through — never cached, coalesced or invalidating.
 *
 * `verifyToken` is the account-switch gate and must always reach the server.
 * `reportSessionProgress` is the wall-clock 5s watch heartbeat; coalescing it
 * would be wrong, since two reports a second apart carry different seconds, and
 * it invalidates nothing (it writes only this account's playhead). The
 * renderer has no other write: pins are subscribed and bookmarked by main.
 * `getSessionProgress` is the account's live watch position — a memo there
 * would resurrect a stale playhead when a lecture is reopened.
 */
const UNCACHED_METHODS: ReadonlySet<keyof ApiTransport> = new Set([
  'verifyToken',
  'reportSessionProgress',
  'getSessionProgress',
]);

/**
 * Wrap a transport so identical concurrent reads share one round-trip, and
 * listed reads are briefly memoized.
 *
 * The desktop app has no request quota to protect, but it does have several
 * mounted playback tabs and a parallel task queue that ask the same questions at
 * once, plus grids that refetch on every visit to their sidebar tab.
 *
 * Only the **real** transport is wrapped — a demo override is left exactly as
 * it is, so `renderer/demo/` stays a deletable add-on.
 *
 * Keys include the caller's token: the app is multi-account, and switching
 * accounts must never serve the previous account's personal lists. That alone
 * is not the safety boundary — `tokenManager` clears the whole cache on any
 * identity change — but it keeps two accounts' entries apart in the meantime.
 */
function withRequestCache(transport: ApiTransport): ApiTransport {
  const wrapped = {} as Record<string, unknown>;
  for (const name of Object.keys(transport) as (keyof ApiTransport)[]) {
    const fn = transport[name] as (...args: unknown[]) => Promise<unknown>;
    if (UNCACHED_METHODS.has(name)) {
      wrapped[name] = fn;
      continue;
    }
    const ttl = READ_TTL_MS[name] ?? 0;
    wrapped[name] = (...args: unknown[]) =>
      cached(requestCacheKey(name, args), ttl, () => fn(...args));
  }
  return wrapped as unknown as ApiTransport;
}

/**
 * How many leading arguments name the answer, for methods whose trailing
 * argument only steers main's route. The course term (docs/yanhekt-requests.md
 * §4) picks which endpoints main asks, not what comes back, so a caller with
 * the term and one without share an entry instead of reading the list twice.
 */
const KEY_ARG_COUNT: Partial<Record<keyof ApiTransport, number>> = {
  getCourseInfo: 2, // courseId, token (not term)
  getVideoAssets: 3, // videoId, token, courseId (not term)
};

/** The cache key of one transport call. Exported for tests. */
export function requestCacheKey(name: keyof ApiTransport, args: unknown[]): string {
  const count = KEY_ARG_COUNT[name];
  return `${name}|${JSON.stringify(count === undefined ? args : args.slice(0, count))}`;
}

const cachedRealTransport = withRequestCache(realApiTransport);

/**
 * Memo for mic-audio lookups, keyed by video id.
 *
 * Several surfaces ask for the same one (the session page's per-row download,
 * "Download All Audio", the download queue, opening playback), and each ask is
 * an IPC round trip even when main answers from a `/v1` list it already read.
 * The answer is immutable for a finished recording, so it is kept for the life
 * of the renderer — including the negative answer, which is the common case.
 */
const audioUrlCache = new Map<string, string | undefined>();

export class ApiClient {
  // Resolved lazily per call so an override registered after construction (and
  // after this module is first imported) is still honored.
  private get transport(): ApiTransport {
    return overrides.apiTransport ?? cachedRealTransport;
  }

  async verifyToken(token: string): Promise<TokenVerificationResult> {
    try {
      return await this.transport.verifyToken(token);
    } catch (error) {
      log.error('Token verification error:', error);
      return { valid: false, userData: null, networkError: false };
    }
  }

  async getPersonalLiveList(token: string, page = 1, pageSize = 16): Promise<LiveListResponse> {
    try {
      return await this.transport.getPersonalLiveList(token, page, pageSize);
    } catch (error) {
      log.error('Failed to get personal live list:', error);
      throw error;
    }
  }

  async searchLiveList(token: string, keyword: string, page = 1, pageSize = 16): Promise<LiveListResponse> {
    try {
      return await this.transport.searchLiveList(token, keyword, page, pageSize);
    } catch (error) {
      log.error('Failed to search live list:', error);
      throw error;
    }
  }

  // Record mode API functions
  async getCourseList(token: string, options: {
    semesters?: number[];
    page?: number;
    pageSize?: number;
    keyword?: string;
  } = {}): Promise<CourseListResponse> {
    try {
      return await this.transport.getCourseList(token, options);
    } catch (error) {
      log.error('Failed to get course list:', error);
      throw error;
    }
  }

  async getPersonalCourseList(token: string, options: {
    page?: number;
    pageSize?: number;
  } = {}): Promise<CourseListResponse> {
    try {
      return await this.transport.getPersonalCourseList(token, options);
    } catch (error) {
      log.error('Failed to get personal course list:', error);
      throw error;
    }
  }

  /** `term`: the course's term key when the caller holds it (`courseTermKey(course)`). */
  async getCourseInfo(courseId: string, token: string, term?: string | null): Promise<CourseInfoResponse> {
    try {
      const info = await this.transport.getCourseInfo(courseId, token, term ?? null);
      // A list row's mic URL answers the mic question without `/v1/video`,
      // which refuses for an expired course. Only a present one: a row
      // without it says nothing about the video record.
      for (const s of info.videos ?? []) {
        if (s.video_id && s.audio_url) audioUrlCache.set(String(s.video_id), s.audio_url);
      }
      return info;
    } catch (error) {
      log.error('Failed to get course info:', error);
      throw error;
    }
  }

  /** Session id behind a live broadcast, or null. Never throws. */
  async getLiveDetail(liveId: string, token: string): Promise<LiveDetailIds | null> {
    try {
      return await this.transport.getLiveDetail(liveId, token);
    } catch (error) {
      log.warn('Failed to read live detail:', error);
      return null;
    }
  }


  /**
   * Mic-audio URL for a video id, or undefined when the lecture has none.
   *
   * Never throws: a missing mic track is ordinary, and every caller treats a
   * failure the same way as an absent one. A network failure is deliberately
   * NOT cached, so a retry can still succeed. `course` is the video's course
   * as the caller knows it, term included when it has one: an earlier term's
   * video (which `/v1/video` refuses) answers from its course's list.
   */
  async getMicAudioUrl(videoId: string, token: string, course: CourseRef): Promise<string | undefined> {
    if (!videoId) return undefined;
    // Ids are numbers at runtime; the memo is keyed by string.
    const key = String(videoId);
    if (audioUrlCache.has(key)) return audioUrlCache.get(key);

    try {
      const { audioUrl } = await this.transport.getVideoAssets(key, token, String(course.courseId ?? ''), course.term ?? null);
      audioUrlCache.set(key, audioUrl);
      return audioUrl;
    } catch (error) {
      log.error('Failed to get mic audio URL:', error);
      return undefined;
    }
  }

  /**
   * Resolve a recorded session from its id alone: only for features that start
   * from a bare session id (Open by ID, the Download panel's session-id box).
   * Throws with a user-readable message when the session does not exist or has
   * no recording.
   *
   * The same `/v1/video` hop already answered the mic question, so the answer
   * is dropped into the mic memo — the download queue's own later lookup for an
   * audio item then costs nothing.
   */
  async getSessionDownloadInfo(sessionId: string, token: string): Promise<SessionDownloadInfo> {
    const info = await this.transport.getSessionDownloadInfo(sessionId, token);
    if (info.session.video_id) audioUrlCache.set(String(info.session.video_id), info.audioUrl);
    return info;
  }

  /**
   * This account's saved watch position for a recorded session, as the second to
   * seek to — or null for "start at the beginning".
   *
   * Never throws: an unwatched session, a logged-out account and a network
   * failure are all the same answer to the only caller that asks.
   * `course` is the session's course as the caller knows it (an earlier
   * term's session is read off its course's list); `durationSeconds` (the
   * recording's length) is how a finished one starts over.
   */
  async getResumePosition(
    sessionId: string,
    token: string,
    course: CourseRef,
    durationSeconds?: number,
  ): Promise<number | null> {
    try {
      const raw = await this.transport.getSessionProgress(sessionId, token, String(course.courseId ?? ''), course.term ?? null);
      return resumePositionFor(parseUserProgress(raw), durationSeconds);
    } catch (error) {
      log.warn('Failed to read server watch progress:', error);
      return null;
    }
  }

  /**
   * Report the playhead, floored onto the official player's 5-second grid.
   * Never throws — a dropped heartbeat costs nothing and the next one is 5s away.
   */
  async reportWatchProgress(sessionId: string, seconds: number, token: string): Promise<void> {
    try {
      await this.transport.reportSessionProgress(sessionId, progressBucket(seconds), token);
    } catch (error) {
      log.warn('Failed to report watch progress:', error);
    }
  }

  async getCourseDetail(courseId: string, token: string): Promise<CourseDetailResponse | null> {
    try {
      return await this.transport.getCourseDetail(courseId, token);
    } catch (error) {
      log.error('Failed to get course detail:', error);
      throw error;
    }
  }

  async searchCourseIndex(token: string, term: string, keyword: string, page = 1, pageSize = 16): Promise<CourseIndexSearchResult> {
    try {
      return await this.transport.searchCourseIndex(token, term, keyword, page, pageSize);
    } catch (error) {
      log.error('Course index search failed:', error);
      throw error;
    }
  }

  async getAvailableSemesters(): Promise<SemesterOption[]> {
    try {
      return await this.transport.getAvailableSemesters();
    } catch (error) {
      log.error('Failed to get available semesters:', error);
      throw error;
    }
  }
}