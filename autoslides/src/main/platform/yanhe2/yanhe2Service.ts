/**
 * Yanhe 2.0 (aita.yanhekt.cn) sessions, main-process side.
 *
 * Every path that produces a token — the combined cbiz+Yanhe 2.0 SSO sign-in,
 * the Yanhe 2.0-only SSO sign-in, the browser sign-in, and a pasted cookie —
 * ends in `adopt`, which checks the token against `infosimple` and stores it
 * with the three profile fields media signing will need.
 *
 * The JWT is not part of `AppConfig` (it carries the real name and a password
 * hash). The renderer learns the outcome from the returned result and from
 * `yanhe2SessionExpiry`, and reads the JWT back only for the Settings field
 * (`getJwt`). Callers broadcast config after a change.
 */
import { termKeyOf } from '@common/searchSources';
import { session } from 'electron';
import type { Yanhe2SessionState, Yanhe2SignInResult } from '@common/yanhe2';
import {
  isCalendarDate,
  shiftDate,
  type Yanhe2CalendarDay,
  type Yanhe2ReadResult,
  type Yanhe2ScheduleDay,
} from '@common/yanhe2Calendar';
import type { Yanhe2Course, Yanhe2CourseDetail } from '@common/yanhe2Curriculum';
import type { Yanhe2PlaybackQuery } from '@common/yanhe2Playback';
import type { Yanhe2CourseSearchPage, Yanhe2Term } from '@common/yanhe2Search';
import type { Yanhe2Slide } from '@common/yanhe2Slides';
import type { Yanhe2TranscriptLine } from '@common/yanhe2Transcript';
import type { ConfigService } from '../configService';
import { fetchYanhe2Profile } from './yanhe2Api';
import { fetchYanhe2Bookmarks, setYanhe2Bookmark, type Yanhe2Bookmark } from './yanhe2Bookmarks';
import { fetchYanhe2Day, fetchYanhe2Week, type Yanhe2Fetched } from './yanhe2Calendar';
import { fetchYanhe2CourseDetail, fetchYanhe2Courses } from './yanhe2Curriculum';
import { fetchYanhe2SubInfo, type Yanhe2PlayIdentity, type Yanhe2SubInfo } from './yanhe2Playback';
import { fetchYanhe2CourseByCode, fetchYanhe2CourseSearch, fetchYanhe2Terms, type Yanhe2CourseKey } from './yanhe2Search';
import { fetchYanhe2Slides } from './yanhe2Slides';
import { fetchYanhe2Transcript } from './yanhe2Transcript';
import { yanhe2SessionTitle, type Yanhe2TwinKey } from './yanhe2Twin';
import { decodeYanhe2Claims, extractYanhe2Jwt } from './yanhe2Token';
import { createLogger } from '@main/infra/logger';

const log = createLogger('Yanhe2');

/** The browser sign-in guest view's partition, shared with the main account's. */
const BROWSER_PARTITION = 'persist:browserlogin';

export class Yanhe2Service {
  constructor(private readonly configService: ConfigService) {}

  /**
   * Check a JWT and store it under its own `account`. With `expectedAccount`,
   * a token for any other student id is refused — a Yanhe 2.0 session is only
   * ever attached to the AutoSlides account of the same person.
   */
  async adopt(jwt: string, expectedAccount: string | null): Promise<Yanhe2SignInResult> {
    const claims = decodeYanhe2Claims(jwt);
    if (!claims) {
      return { success: false, reason: 'no_token', error: 'That does not contain a Yanhe 2.0 token.' };
    }
    const expiresAt = claims.exp * 1000;
    if (expiresAt <= Date.now()) {
      return { success: false, reason: 'expired', error: 'That Yanhe 2.0 token has expired.' };
    }
    if (expectedAccount !== null && claims.account !== expectedAccount) {
      return {
        success: false,
        reason: 'account_mismatch',
        error: 'That Yanhe 2.0 account belongs to a different student id.',
      };
    }

    const checked = await fetchYanhe2Profile(jwt);
    if (checked.kind === 'network') {
      return { success: false, reason: 'network', error: 'Could not reach Yanhe 2.0.' };
    }
    if (checked.kind === 'rejected') {
      return { success: false, reason: 'token_rejected', error: 'Yanhe 2.0 did not accept that token.' };
    }

    this.configService.setYanhe2Session(claims.account, {
      jwt,
      expiresAt,
      userId: checked.profile.userId,
      tenantId: checked.profile.tenantId,
      playSigningPhone: checked.profile.playSigningPhone,
    });
    log.debug('Yanhe 2.0 session stored');
    return { success: true, account: claims.account, expiresAt };
  }

  /**
   * Re-check a stored session with `infosimple`. A rejected token becomes the
   * expired marker; a network failure keeps it, like the main token check.
   */
  async check(account: string): Promise<Yanhe2SessionState> {
    const stored = this.configService.getYanhe2Session(account);
    if (!stored) return 'none';
    if (!stored.jwt) return 'expired';

    const checked = await fetchYanhe2Profile(stored.jwt);
    if (checked.kind === 'network') return 'network';
    // The answer is about the token that was sent. If the account signed out
    // or signed in again meanwhile, it says nothing about the row there now.
    if (!this.stillHolds(account, stored.jwt)) return this.storedState(account);
    if (checked.kind === 'rejected') {
      this.configService.expireYanhe2Session(account);
      return 'expired';
    }
    const { userId, tenantId, playSigningPhone } = checked.profile;
    if (
      userId !== stored.userId
      || tenantId !== stored.tenantId
      || playSigningPhone !== stored.playSigningPhone
    ) {
      this.configService.setYanhe2Session(account, { ...stored, userId, tenantId, playSigningPhone });
    }
    return 'signed_in';
  }

  /**
   * Whether the account's row still holds the token a request was sent with.
   * Every write that follows an await is behind this: main is one thread, so
   * the check and the write that follows it cannot be interleaved.
   */
  private stillHolds(account: string, jwt: string): boolean {
    return this.configService.getYanhe2Session(account)?.jwt === jwt;
  }

  /** What the store says now, without asking Yanhe 2.0. */
  private storedState(account: string): Yanhe2SessionState {
    if (!this.configService.getYanhe2Session(account)) return 'none';
    return this.liveSession(account) ? 'signed_in' : 'expired';
  }

  /** Local only: aita has no revocation, and its logout would also end the browser's CAS session. */
  signOut(account: string): void {
    this.configService.clearYanhe2Session(account);
  }

  /**
   * The stored JWT, for the Settings field only. Empty when this account has no
   * session. Not part of AppConfig: a broadcast would hand the bearer
   * credential and real name to every window on every settings change.
   */
  getJwt(account: string): string {
    return this.configService.getYanhe2Session(account)?.jwt ?? '';
  }

  /** `userId` and the play-signing phone, for the signed-in menu. Null without a live session. */
  getProfile(account: string): { userId: number; playSigningPhone: string } | null {
    const stored = this.configService.getYanhe2Session(account);
    if (!stored?.jwt || !stored.userId) return null;
    return { userId: stored.userId, playSigningPhone: stored.playSigningPhone };
  }

  /**
   * Calendar → All Courses: the school day, grouped by period. `query` comes
   * from the renderer, so it is checked here rather than trusted.
   */
  async getCalendarDay(account: string, query: unknown): Promise<Yanhe2ReadResult<Yanhe2CalendarDay>> {
    const { date, keyword, periodId } = (query && typeof query === 'object' ? query : {}) as Record<string, unknown>;
    if (!isCalendarDate(date)) return { kind: 'failed' };
    if (periodId !== undefined && !Number.isInteger(periodId)) return { kind: 'failed' };
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await fetchYanhe2Day(stored.jwt, {
      date,
      keyword: typeof keyword === 'string' ? keyword.trim().slice(0, 64) : '',
      periodId: periodId as number | undefined,
    }));
  }

  /** Calendar → My Courses: this account's own sessions, one entry per day in the range. */
  async getWeekSchedule(account: string, query: unknown): Promise<Yanhe2ReadResult<Yanhe2ScheduleDay[]>> {
    const { startDate, endDate } = (query && typeof query === 'object' ? query : {}) as Record<string, unknown>;
    if (!isCalendarDate(startDate) || !isCalendarDate(endDate) || endDate < startDate) return { kind: 'failed' };
    // The page asks for one week; nothing needs more than a month.
    if (endDate > shiftDate(startDate, 31)) return { kind: 'failed' };
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await fetchYanhe2Week(stored.jwt, {
      userId: stored.userId,
      tenantId: stored.tenantId,
      startDate,
      endDate,
    }));
  }

  /** Curriculum: every course this account is enrolled in, past terms included. */
  async getMyCourses(account: string): Promise<Yanhe2ReadResult<Yanhe2Course[]>> {
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await fetchYanhe2Courses(stored.jwt));
  }

  /** Curriculum: one course and its sessions. */
  async getCourseDetail(account: string, query: unknown): Promise<Yanhe2ReadResult<Yanhe2CourseDetail>> {
    const { courseId } = (query && typeof query === 'object' ? query : {}) as Record<string, unknown>;
    if (typeof courseId !== 'string' || !/^\d{1,12}$/.test(courseId)) return { kind: 'failed' };
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await fetchYanhe2CourseDetail(stored.jwt, courseId));
  }

  /** Search: the terms the catalogue can be filtered by, newest first as aita sends them. */
  async getTerms(account: string): Promise<Yanhe2ReadResult<Yanhe2Term[]>> {
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await fetchYanhe2Terms(stored.jwt));
  }

  /** Search: one page of the catalogue matching a keyword, in one term or all of them. */
  async searchCourses(account: string, query: unknown): Promise<Yanhe2ReadResult<Yanhe2CourseSearchPage>> {
    const { keyword, termId, page } = (query && typeof query === 'object' ? query : {}) as Record<string, unknown>;
    if (typeof keyword !== 'string') return { kind: 'failed' };
    if (termId !== null && !(Number.isInteger(termId) && (termId as number) > 0)) return { kind: 'failed' };
    if (!Number.isInteger(page) || (page as number) < 1 || (page as number) > 10_000) return { kind: 'failed' };
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await fetchYanhe2CourseSearch(stored.jwt, {
      keyword: keyword.trim().slice(0, 64),
      termId: termId as number | null,
      page: page as number,
    }));
  }

  /**
   * The Yanhe 2.0 course with a registrar's number, null when there is none.
   * Main only: the key is built from a Yanhekt course row, not by the renderer.
   */
  async findCourseByCode(account: string, key: Yanhe2CourseKey): Promise<Yanhe2ReadResult<Yanhe2Course | null>> {
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await fetchYanhe2CourseByCode(stored.jwt, key));
  }

  /**
   * What one session has to play. The sources still carry upstream URLs, so
   * this is for main only: the IPC layer swaps recorded ones for local proxy
   * URLs before anything reaches the renderer.
   */
  async getSubInfo(account: string, query: unknown): Promise<Yanhe2ReadResult<Yanhe2SubInfo>> {
    const { courseId, subId } = (query && typeof query === 'object' ? query : {}) as Partial<Yanhe2PlaybackQuery>;
    if (typeof courseId !== 'string' || typeof subId !== 'string') return { kind: 'failed' };
    if (!/^\d{1,12}$/.test(courseId) || !/^\d{1,12}$/.test(subId)) return { kind: 'failed' };
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await fetchYanhe2SubInfo(stored.jwt, { courseId, subId }));
  }

  /**
   * The slides aita detected on one session's screen recording; empty when it
   * has none. The rows still carry upstream image URLs, so this is for main
   * only: the IPC layer swaps them for local proxy URLs.
   */
  async getSlides(account: string, query: unknown): Promise<Yanhe2ReadResult<Yanhe2Slide[]>> {
    const { courseId, subId } = (query && typeof query === 'object' ? query : {}) as Partial<Yanhe2PlaybackQuery>;
    if (typeof courseId !== 'string' || typeof subId !== 'string') return { kind: 'failed' };
    if (!/^\d{1,12}$/.test(courseId) || !/^\d{1,12}$/.test(subId)) return { kind: 'failed' };
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await fetchYanhe2Slides(stored.jwt, { courseId, subId }));
  }

  /**
   * The two values that find a session's Yanhekt lecture: the course number
   * and the scheduled start. Both come from the course detail (the session
   * rows a tab is opened from do not always carry the number); a session the
   * detail does not list takes its start from `get-sub-info`. Main only.
   */
  async getTwinKey(account: string, query: unknown): Promise<Yanhe2ReadResult<Yanhe2TwinKey>> {
    const { courseId, subId } = (query && typeof query === 'object' ? query : {}) as Partial<Yanhe2PlaybackQuery>;
    if (typeof courseId !== 'string' || typeof subId !== 'string') return { kind: 'failed' };
    if (!/^\d{1,12}$/.test(courseId) || !/^\d{1,12}$/.test(subId)) return { kind: 'failed' };
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };

    const detail = this.settle(account, stored.jwt, await fetchYanhe2CourseDetail(stored.jwt, courseId));
    if (detail.kind !== 'ok') return detail;
    const courseCode = detail.data.courseCode;
    const row = detail.data.sessions.find((candidate) => candidate.subId === subId);
    let startAt = row?.startAt ?? 0;
    let subTitle = row?.subTitle ?? '';
    let courseTitle = detail.data.title;
    if (!startAt) {
      const sub = this.settle(account, stored.jwt, await fetchYanhe2SubInfo(stored.jwt, { courseId, subId }));
      if (sub.kind !== 'ok') return sub;
      startAt = sub.data.startAt;
      subTitle = subTitle || sub.data.subTitle;
      courseTitle = courseTitle || sub.data.title;
    }
    const term = termKeyOf(detail.data.schoolYear, detail.data.semester);
    return { kind: 'ok', data: { courseCode, startAt, term, courseTitle, sessionTitle: yanhe2SessionTitle(startAt, subTitle) } };
  }

  /** Every course the account bookmarked (「我的收藏」), every term. Main only: pin sync. */
  async getBookmarks(account: string): Promise<Yanhe2ReadResult<Yanhe2Bookmark[]>> {
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await fetchYanhe2Bookmarks(stored.jwt));
  }

  /** Bookmark a course or remove its bookmark. Main only: pin sync. */
  async setBookmark(account: string, courseId: string, on: boolean): Promise<Yanhe2ReadResult<true>> {
    if (!/^\d{1,12}$/.test(courseId)) return { kind: 'failed' };
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await setYanhe2Bookmark(stored.jwt, courseId, on));
  }

  /** Whether the account has a live Yanhe 2.0 session. */
  isSignedIn(account: string): boolean {
    return this.liveSession(account) !== null;
  }

  /** One session's speech-recognition transcript, in time order; empty when it has none. */
  async getTranscript(account: string, subId: unknown): Promise<Yanhe2ReadResult<Yanhe2TranscriptLine[]>> {
    if (typeof subId !== 'string' || !/^\d{1,12}$/.test(subId)) return { kind: 'failed' };
    const stored = this.liveSession(account);
    if (!stored) return { kind: 'signed_out' };
    return this.settle(account, stored.jwt, await fetchYanhe2Transcript(stored.jwt, subId));
  }

  /**
   * The three values a `/play/` signature is made from, for the local proxy.
   * Null without a live session, or when the profile has no phone to sign with.
   */
  getPlayIdentity(account: string): Yanhe2PlayIdentity | null {
    const stored = this.liveSession(account);
    if (!stored?.playSigningPhone) return null;
    return { userId: stored.userId, tenantId: stored.tenantId, playSigningPhone: stored.playSigningPhone, jwt: stored.jwt };
  }

  private liveSession(account: string) {
    const stored = this.configService.getYanhe2Session(account);
    return stored?.jwt && stored.userId && stored.expiresAt > Date.now() ? stored : null;
  }

  /**
   * A refused token becomes the expired marker, same as `check`. `jwt` is the
   * token the read was sent with: a refusal expires that token only. When the
   * account has signed in again since, the new session stays and this one
   * read is a failure the page can retry.
   */
  private settle<T>(account: string, jwt: string, fetched: Yanhe2Fetched<T>): Yanhe2ReadResult<T> {
    if (fetched.kind === 'failed') {
      // Otherwise the page's "did not return" banner is all anyone sees.
      log.warn('Yanhe 2.0 read failed:', fetched.detail ?? 'unexpected answer');
      return { kind: 'failed' };
    }
    if (fetched.kind !== 'rejected') return fetched;
    if (this.stillHolds(account, jwt)) this.configService.expireYanhe2Session(account);
    return this.liveSession(account) ? { kind: 'failed' } : { kind: 'signed_out' };
  }

  /** Settings' paste field: a bare JWT, the `_token` cookie, or a whole Cookie header. */
  async adoptPasted(text: string, expectedAccount: string): Promise<Yanhe2SignInResult> {
    const jwt = extractYanhe2Jwt(text.trim());
    if (!jwt) {
      return { success: false, reason: 'no_token', error: 'That does not contain a Yanhe 2.0 token.' };
    }
    return this.adopt(jwt, expectedAccount);
  }

  /**
   * Called before the browser sign-in opens on Yanhe 2.0: drop any `_token`
   * left in the partition, so the next one found is from this sign-in.
   */
  async prepareBrowserSignIn(): Promise<void> {
    const ses = session.fromPartition(BROWSER_PARTITION);
    for (const cookie of await this.browserTokenCookies()) {
      const domain = (cookie.domain ?? '').replace(/^\./, '');
      await ses.cookies.remove(`https://${domain}${cookie.path || '/'}`, cookie.name);
    }
  }

  /** Poll target for the browser sign-in. `pending` until the partition holds a `_token`. */
  async adoptBrowserSession(expectedAccount: string): Promise<Yanhe2SignInResult> {
    for (const cookie of await this.browserTokenCookies()) {
      const jwt = extractYanhe2Jwt(`_token=${cookie.value}`);
      if (jwt) return this.adopt(jwt, expectedAccount);
    }
    return { success: false, reason: 'pending' };
  }

  private async browserTokenCookies(): Promise<Electron.Cookie[]> {
    const cookies = await session.fromPartition(BROWSER_PARTITION).cookies.get({ name: '_token' });
    return cookies.filter((cookie) => {
      const domain = (cookie.domain ?? '').replace(/^\./, '');
      return domain === 'yanhekt.cn' || domain.endsWith('.yanhekt.cn');
    });
  }
}
