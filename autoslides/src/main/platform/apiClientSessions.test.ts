import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_ORIGIN } from '@common/serviceUrls';

vi.mock('electron', () => ({ app: { getName: () => 'AutoSlides', getVersion: () => '0.0.0', isPackaged: false } }));
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { ApiClient } from './apiClient';
import { cbizStub } from './yanhekt/cbizStub.testkit';
import { IndexClient } from './indexClient';
import type { ApiRequester } from './apiCredential';

// The Index through a stand-in for the credential service: it records the
// token it was asked for and sends to the global fetch these tests stub.
const indexTokens: string[] = [];
const api: ApiRequester = {
  apiFetch: async (token, path, init) => {
    indexTokens.push(String(token));
    return globalThis.fetch(`${API_ORIGIN}${path}`, init);
  },
};
let index = new IndexClient(api);
function clearIndexMemo(): void {
  index = new IndexClient(api);
  indexTokens.length = 0;
}
const indexSessionIds = (courseId: string, token: string) => index.sessionIds(courseId, token);

// The current term, so no test asks Yanhekt for it.
const CURRENT_TERM = '2026-2027-1';
beforeEach(() => {
  vi.spyOn(ApiClient.prototype, 'currentTermKey').mockResolvedValue(CURRENT_TERM);
});
afterEach(() => vi.restoreAllMocks());

const ROW = {
  id: 850101,
  title: '第1周',
  week_number: 1,
  day: 3,
  started_at: '2025-09-17 09:55:00',
  ended_at: '2025-09-17 11:30:00',
  videos: [{ id: 450101, main: 'm.m3u8', vga: 'v.m3u8', duration: '5936' }],
};

/** Answers by list version; `v2` defaults to an empty list. */
function clientAnswering(v1: unknown, v2: unknown = { code: 0, data: [] }) {
  const client = new ApiClient();
  const calls: string[] = [];
  const makeRequest = vi.fn(async (_method: string, url: string) => {
    calls.push(new URL(url).pathname);
    return url.includes('/v2/') ? v2 : v1;
  });
  cbizStub(client).makeRequest = makeRequest;
  vi.spyOn(client, 'isEarlierTermCourse').mockResolvedValue(false);
  return { client, calls };
}

const V1 = '/v1/course/session/list';
const V2 = '/v2/course/session/list';
const EMPTY = { code: 0, data: [] };

describe('getCourseSessions', () => {
  it('uses /v1 when it has rows and never asks /v2', async () => {
    const { client, calls } = clientAnswering({ code: 0, data: [ROW] });
    const sessions = await client.getCourseSessions('70101', 'tok');
    expect(calls).toEqual([V1]);
    expect(sessions[0]).toMatchObject({ session_id: 850101, video_id: 450101, duration: 5936, main_url: 'm.m3u8', vga_url: 'v.m3u8' });
  });

  it('reads the saved position off a row, none for an unwatched one', async () => {
    const { client } = clientAnswering({ code: 0, data: [
      { ...ROW, user_progress: { progress_current: '2300', progress_overall: '2300' } },
      { ...ROW, id: 850102, user_progress: [] },
    ] });
    const sessions = await client.getCourseSessions('70101', 'tok');
    expect(sessions.map((s) => s.watched_seconds)).toEqual([2300, undefined]);
  });

  it('answers a listed video\'s mic from the /v1 row, without /v1/video', async () => {
    const { client, calls } = clientAnswering({ code: 0, data: [
      { ...ROW, videos: [{ ...ROW.videos[0], audio: ' a.aac ' }] },
      { ...ROW, id: 850102, videos: [{ ...ROW.videos[0], id: 450102 }] },
    ] });
    const sessions = await client.getCourseSessions('70101', 'tok');
    expect(sessions.map((s) => s.audio_url)).toEqual(['a.aac', undefined]);
    await expect(client.getVideoAssets('450101', '', { courseId: '70101' })).resolves.toEqual({ audioUrl: 'a.aac' });
    await expect(client.getVideoAssets('450102', '', { courseId: '70101' })).resolves.toEqual({ audioUrl: undefined });
    expect(calls).toEqual([V1]);
  });

  it('falls back to /v2 when /v1 is empty for a current-term course', async () => {
    const { client, calls } = clientAnswering(EMPTY, { code: 0, data: [ROW] });
    const sessions = await client.getCourseSessions('70101', 'tok');
    expect(calls).toEqual([V1, V2]);
    expect(sessions[0]).toMatchObject({ session_id: 850101, main_url: 'm.m3u8' });
  });

  it('never asks /v2 for an earlier term', async () => {
    const { client, calls } = clientAnswering(EMPTY, { code: 0, data: [ROW] });
    vi.spyOn(client, 'isEarlierTermCourse').mockResolvedValue(true);
    expect(await client.getCourseSessions('70101', 'tok')).toEqual([]);
    expect(calls).toEqual([V1]);
  });

  it('throws a /v1 failure without asking /v2 or the Index', async () => {
    const { client, calls } = clientAnswering({ code: 61101113, message: '用户未登录' }, { code: 0, data: [ROW] });
    const index = vi.fn(async () => []);
    client.setSessionIdSource(index);
    await expect(client.getCourseSessions('70101', 'tok')).rejects.toThrow('用户未登录');
    expect(calls).toEqual([V1]);
    expect(index).not.toHaveBeenCalled();
  });

  it('keeps the empty answer when /v2 fails, then asks the Index', async () => {
    const { client } = clientAnswering(EMPTY, { code: 99151011, message: 'upstream unavailable' });
    const index = vi.fn(async () => []);
    client.setSessionIdSource(index);
    expect(await client.getCourseSessions('70101', 'tok')).toEqual([]);
    expect(index).toHaveBeenCalled();
  });

  it.each([12121028, '12121028'])('skips the Index when /v2 reports expiry code %s', async (code) => {
    const { client } = clientAnswering(EMPTY, { code, message: '课程已过期' });
    const index = vi.fn(async () => ['850101']);
    client.setSessionIdSource(index);
    expect(await client.getCourseSessions('70101', 'tok')).toEqual([]);
    expect(index).not.toHaveBeenCalled();
  });

  it('returns [] when both are empty and the Index has no sessions', async () => {
    clearIndexMemo();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ course: 70101, sessions: [] }))));
    const { client, calls } = clientAnswering(EMPTY);
    expect(await client.getCourseSessions('70101', 'tok')).toEqual([]);
    expect(calls).toEqual([V1, V2]);
    vi.unstubAllGlobals();
  });
});

describe('getCourseInfo expired metadata', () => {
  function setup(
    courseAnswer: unknown,
    sessionAnswer: unknown = { code: 0, data: [ROW] },
  ) {
    const client = new ApiClient();
    const makeRequest = vi.fn(async (_method: string, url: string) => {
      if (url.includes('/v1/course/session/list')) return sessionAnswer;
      if (url.includes('/v1/course?')) return courseAnswer;
      throw new Error(`unexpected request ${url}`);
    });
    cbizStub(client).makeRequest = makeRequest;
    client.setSessionIdSource(async () => []);
    return { client, makeRequest };
  }

  it.each([12121028, '12121028'])('loads embedded session URLs after expiry code %s', async (code) => {
    const { client, makeRequest } = setup({ code, message: '课程已过期', data: null });

    const info = await client.getCourseInfo('70101', 'tok');

    expect(info).toMatchObject({ course_id: '70101', title: '', professor: '' });
    expect(info.videos).toEqual([
      expect.objectContaining({ session_id: 850101, video_id: 450101, main_url: 'm.m3u8', vga_url: 'v.m3u8' }),
    ]);
    expect(makeRequest.mock.calls.map(([, url]) => new URL(url).pathname)).toEqual([
      '/v1/course', '/v1/course/session/list',
    ]);
    expect(makeRequest).toHaveBeenNthCalledWith(2, 'GET', expect.any(String), 'tok');
  });

  it.each([12121028, '12121028'])('represents expired metadata as unavailable for enrichment (%s)', async (code) => {
    const { client, makeRequest } = setup({ code, message: '课程已过期' });
    await expect(client.getCourseDetailIfAvailable('70101', 'tok')).resolves.toBeNull();
    expect(makeRequest).toHaveBeenCalledTimes(1);
  });

  it('does not suppress other failures during optional enrichment', async () => {
    const { client } = setup({ code: 13001001, message: 'invalid token' });
    await expect(client.getCourseDetailIfAvailable('70101', 'tok')).rejects.toThrow('Authentication failed');
  });

  it('keeps successful course metadata unchanged', async () => {
    const { client } = setup({ code: 0, data: { name_zh: '测试课程', name_en: 'Test Course', professors: [{ name: 'Test Teacher' }] } });
    expect(await client.getCourseInfo('70101', 'tok')).toMatchObject({
      title: '测试课程', title_en: 'Test Course', professor: 'Test Teacher', professors: ['Test Teacher'],
    });
  });

  it.each([
    { code: 12111010, message: 'not found' },
    { code: 13001001, message: 'invalid token' },
    { code: 99151011, message: 'upstream unavailable' },
    { code: 61101113, message: '课程已过期' },
  ])('does not suppress other course errors ($code)', async (answer) => {
    const { client, makeRequest } = setup(answer);
    await expect(client.getCourseInfo('70101', 'tok')).rejects.toThrow();
    expect(makeRequest).toHaveBeenCalledTimes(1);
  });

  it('does not suppress a course request failure', async () => {
    const { client, makeRequest } = setup(null);
    makeRequest.mockRejectedValueOnce(new Error('connection failed'));
    await expect(client.getCourseInfo('70101', 'tok')).rejects.toThrow('connection failed');
    expect(makeRequest).toHaveBeenCalledTimes(1);
  });

  it('still surfaces a failed session list after course expiry', async () => {
    const { client } = setup({ code: 12121028, message: '课程已过期' }, { code: 13001001, message: 'invalid token' });
    await expect(client.getCourseInfo('70101', 'tok')).rejects.toThrow('invalid token');
  });

  it('still accepts an empty session list after course expiry', async () => {
    const { client } = setup({ code: 12121028, message: '课程已过期' }, { code: 0, data: [] });
    expect((await client.getCourseInfo('70101', 'tok')).videos).toEqual([]);
  });

  it('keeps metadata-only reads strict so existing enrichment fallbacks still run', async () => {
    const { client, makeRequest } = setup({ code: 12121028, message: '课程已过期' });
    await expect(client.getCourseDetail('70101', 'tok')).rejects.toThrow('课程已过期');
    expect(makeRequest).toHaveBeenCalledTimes(1);
  });
});

describe('getLiveSessionId', () => {
  const answering = (body: unknown) => {
    const client = new ApiClient();
    const calls: string[] = [];
    cbizStub(client).makeRequest =
      async (_m, url) => { calls.push(url); return body; };
    return { client, calls };
  };

  it('reads session.id and the course number off /v1/live detail, with both with_* flags', async () => {
    const { client, calls } = answering({
      code: 0,
      data: { id: 788727, session: { id: 920698, course_id: 70101 }, course: { id: 70101, number: 'K-0001' } },
    });
    expect(await client.getLiveDetail('788727', 'tok')).toEqual({ sessionId: '920698', courseNumber: 'K-0001' });
    expect(calls[0]).toBe('https://cbiz.yanhekt.cn/v1/live?id=788727&with_session=true&with_course=true');
  });

  it('names the classrooms, and readLiveDetail lets a failed request through', async () => {
    const { client } = answering({
      code: 0,
      data: { session: { id: 1, course_id: 70101 }, course: { id: 70101, number: 'K-0001', classrooms: [{ name: '明理楼A302' }, {}] } },
    });
    expect((await client.getLiveDetail('1', 'tok'))?.classrooms).toEqual(['明理楼A302']);

    const failing = new ApiClient();
    cbizStub(failing).makeRequest = async () => { throw new Error('socket hang up'); };
    expect(await failing.getLiveDetail('1', 'tok')).toBeNull();
    await expect(failing.readLiveDetail('1', 'tok')).rejects.toThrow('socket hang up');
  });

  it('leaves out what is missing, and a number of another course', async () => {
    expect(await answering({ code: 12131011, message: '直播不存在' }).client.getLiveDetail('1', 'tok')).toBeNull();
    expect(await answering({ code: 0, data: { session: null, course: null } }).client.getLiveDetail('1', 'tok'))
      .toEqual({ sessionId: null, courseNumber: null });
    expect(await answering({
      code: 0, data: { session: { id: 1, course_id: 70101 }, course: { id: 70102, number: 'K-0002' } },
    }).client.getLiveDetail('1', 'tok')).toEqual({ sessionId: '1', courseNumber: null });
  });
});

describe('getCourseSessions → Index fallback', () => {
  const DETAIL = {
    id: 850102, course_id: 70101, title: '第2周', week_number: 2, day: '3',
    started_at: '2025-09-24 09:55:00', ended_at: '2025-09-24 11:30:00', video_ids: [450102],
  };

  function setup(indexAnswer: () => Promise<Response>, cbiz: (url: string) => unknown) {
    clearIndexMemo();
    const fetchMock = vi.fn(indexAnswer);
    vi.stubGlobal('fetch', fetchMock);
    // "Prefer anonymous" on: the anonymous-ok reads by id go out without the Bearer.
    const client = new ApiClient({ getPreferAnonymousApiRequests: () => true } as never);
    client.setSessionIdSource(indexSessionIds);
    const calls: Array<{ url: string; token: string }> = [];
    cbizStub(client).makeRequest = async (_m: string, url: string, token: string) => {
      calls.push({ url, token });
      return cbiz(url);
    };
    return { client, calls, fetchMock };
  }

  const json = (body: unknown, status = 200) =>
    async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  afterEach(() => vi.unstubAllGlobals());

  it('reads the Index ids with the app User-Agent, then each session and its video', async () => {
    const { client, calls, fetchMock } = setup(json({ course: 70101, sessions: [850102] }), (url) => {
      if (url.includes('/session/list')) return { code: 0, data: [] };
      if (url.includes('session_id=850102')) return { code: 0, data: DETAIL };
      if (url.includes('/v1/video?id=450102')) return { code: 0, data: { id: 450102, main: 'm.m3u8', vga: 'v.m3u8', duration: '5936' } };
      throw new Error(`unexpected ${url}`);
    });

    const sessions = await client.getCourseSessions('70101', 'tok');

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${API_ORIGIN}/api/index/courses/70101/sessions`);
    // The Index gets the credential for the token, never the token itself.
    expect(indexTokens).toEqual(['tok']);
    expect(JSON.stringify(init.headers ?? {})).not.toContain('tok');
    expect(calls.filter((c) => !c.url.includes('/list')).every((c) => c.token === '')).toBe(true);
    expect(calls.filter((c) => c.url.includes('/list')).every((c) => c.token === 'tok')).toBe(true);
    expect(sessions).toEqual([
      expect.objectContaining({ session_id: '850102', video_id: '450102', duration: 5936, main_url: 'm.m3u8', vga_url: 'v.m3u8', day: 3 }),
    ]);
  });

  it('keeps only sessions with a stream (the Index also lists future sessions)', async () => {
    const { client, calls } = setup(json({ sessions: [1, 2, 3, 4] }), (url) => {
      if (url.includes('/session/list')) return { code: 0, data: [] };
      const sid = /session_id=(\d+)/.exec(url)?.[1];
      if (sid === '1') return { code: 0, data: { ...DETAIL, id: 1, video_ids: [10] } };
      if (sid === '2') return { code: 0, data: { ...DETAIL, id: 2, video_ids: [] } }; // future
      if (sid === '3') return { code: 0, data: { ...DETAIL, id: 3, video_ids: [30] } };
      if (sid === '4') return { code: 0, data: { ...DETAIL, id: 4, video_ids: [40] } };
      if (url.endsWith('id=10')) return { code: 0, data: { id: 10, vga: 'v.m3u8' } };
      if (url.endsWith('id=30')) return { code: 0, data: { id: 30, main: ' ', vga: '' } }; // no stream yet
      if (url.endsWith('id=40')) throw new Error('timeout');
      throw new Error(`unexpected ${url}`);
    });
    expect((await client.getCourseSessions('70101', 'tok')).map((s) => s.session_id)).toEqual(['1']);
    expect(calls.some((c) => c.url.includes('/v1/video?id=') && c.url.endsWith('=2'))).toBe(false);
  });

  it('drops sessions of another course and ones that fail to read', async () => {
    const { client } = setup(json({ sessions: [1, 2, 3] }), (url) => {
      if (url.includes('/session/list')) return { code: 0, data: [] };
      if (url.includes('session_id=1')) return { code: 0, data: { ...DETAIL, id: 1, video_ids: [10] } };
      if (url.includes('session_id=2')) return { code: 0, data: { ...DETAIL, id: 2, course_id: 99, video_ids: [20] } };
      if (url.includes('/v1/video?id=')) return { code: 0, data: { id: 1, main: 'm.m3u8' } };
      return { code: 12111010, message: 'gone' };
    });
    expect((await client.getCourseSessions('70101', 'tok')).map((s) => s.session_id)).toEqual(['1']);
  });

  it('answers [] when the Index fails (not JSON, 404, offline)', async () => {
    const list = () => ({ code: 0, data: [] });
    expect(await setup(async () => new Response('<html></html>', { status: 403 }), list).client.getCourseSessions('70101', 'tok')).toEqual([]);
    expect(await setup(json({ error: 'not-found' }, 404), list).client.getCourseSessions('70101', 'tok')).toEqual([]);
    expect(await setup(async () => { throw new TypeError('fetch failed'); }, list).client.getCourseSessions('70101', 'tok')).toEqual([]);
  });

  it('never asks the Index when a list has rows', async () => {
    const { client, fetchMock } = setup(json({ sessions: [] }), (url) =>
      url.includes('/v1/') ? { code: 0, data: [ROW] } : { code: 0, data: [] });
    expect(await client.getCourseSessions('70101', 'tok')).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('getSessionDownloadInfo for an expired course', () => {
  const EXPIRED = { code: 12121028, message: '课程已过期' };
  const LIST_ROW = { ...ROW, videos: [{ ...ROW.videos[0], audio: 'a.aac' }] };
  const HINT = { id: '70101', name: '示例课程', number: 'C123', teachers: ['某老师'], term: '2024-2025-1' as string | null };
  /** The same course with no term: the session is asked by id first. */
  const UNDATED = { ...HINT, term: null };

  function client(answer: (url: string, token: string) => unknown) {
    const c = new ApiClient();
    const calls: Array<{ url: string; token: string }> = [];
    cbizStub(c).makeRequest = vi.fn(async (_m: string, url: string, token: string) => {
      calls.push({ url, token });
      return answer(url, token);
    });
    const facts = { courseOfSession: vi.fn(async (_id: string) => HINT as typeof HINT | null), course: vi.fn(async () => null) };
    c.setLocalCourseFacts(facts);
    return { c, calls, facts };
  }
  const expiredUpstream = (url: string) =>
    url.includes('/v1/course/session/list') ? { code: 0, data: [{ ...LIST_ROW, id: 850100 }, LIST_ROW] } : EXPIRED;

  it('reads an earlier term\'s session from its course\'s signed-in /v1 list without asking by id', async () => {
    const { c, calls, facts } = client(expiredUpstream);
    const listToken = vi.fn(() => 'tok');
    const info = await c.getSessionDownloadInfo('850101', '', listToken);
    expect(facts.courseOfSession).toHaveBeenCalledWith('850101');
    expect(calls).toEqual([{ url: 'https://cbiz.yanhekt.cn/v1/course/session/list?course_id=70101', token: 'tok' }]);
    expect(info.session).toMatchObject({ session_id: '850101', video_id: '450101', main_url: 'm.m3u8', vga_url: 'v.m3u8', duration: 5936 });
    expect(info.course).toEqual({ id: '70101', title: '示例课程', number: 'C123', school_year: '2024-2025', semester: 1 });
    expect(info.audioUrl).toBe('a.aac');
  });

  it('asks by id first when the index has no term, then the list on expiry', async () => {
    const { c, calls, facts } = client(expiredUpstream);
    facts.courseOfSession.mockResolvedValue(UNDATED);
    const info = await c.getSessionDownloadInfo('850101', '', () => 'tok');
    expect(calls.map((x) => x.url)).toEqual([
      'https://cbiz.yanhekt.cn/v1/course/session?session_id=850101&with_video=true',
      'https://cbiz.yanhekt.cn/v1/course/session/list?course_id=70101',
    ]);
    expect(calls[0].token).toBe('');
    expect(calls[1].token).toBe('tok');
    expect(info.session).toMatchObject({ session_id: '850101', video_id: '450101', main_url: 'm.m3u8', vga_url: 'v.m3u8', duration: 5936 });
    expect(info.course).toEqual({ id: '70101', title: '示例课程', number: 'C123' });
    expect(info.audioUrl).toBe('a.aac');
  });

  it('does not ask for a token for a current-term session', async () => {
    const { c, facts } = client((url) => url.includes('/v1/video')
      ? { code: 0, data: { id: 450101, main: 'm', vga: 'v' } }
      : { code: 0, data: { id: 850101, course_id: 70101, title: 't', video_ids: [450101] } });
    facts.courseOfSession.mockResolvedValue({ ...HINT, term: CURRENT_TERM });
    const listToken = vi.fn(() => 'tok');
    await c.getSessionDownloadInfo('850101', '', listToken);
    expect(listToken).not.toHaveBeenCalled();
  });

  it('uses the course id from session detail when only /v1/video expired', async () => {
    const { c, calls, facts } = client((url) => url.includes('/v1/course/session?')
      ? { code: 0, data: { id: 850101, course_id: 70109, title: 't', video_ids: [450101] } }
      : expiredUpstream(url));
    facts.courseOfSession.mockResolvedValue(UNDATED);
    const info = await c.getSessionDownloadInfo('850101', 'tok');
    expect(calls.at(-1)?.url).toBe('https://cbiz.yanhekt.cn/v1/course/session/list?course_id=70109');
    // The index hint names another course, so its facts are not used.
    expect(info.course).toEqual({ id: '70109', title: '', number: undefined });
  });

  it('names the course from the session detail, else the index by course id, when only /v1/video expired', async () => {
    const detail = (course?: object) => (url: string) => url.includes('/v1/course/session?')
      ? { code: 0, data: { id: 850101, course_id: 70109, course, title: 't', video_ids: [450101] } }
      : expiredUpstream(url);
    const named = client(detail({ id: 70109, name_zh: '详情课程', number: 'C9' }));
    named.facts.courseOfSession.mockResolvedValue(null);
    expect((await named.c.getSessionDownloadInfo('850101', 'tok')).course).toMatchObject({ id: '70109', title: '详情课程', number: 'C9' });

    const indexed = client(detail());
    indexed.facts.courseOfSession.mockResolvedValue(null);
    (indexed.facts.course as unknown as { mockResolvedValue: (v: unknown) => void })
      .mockResolvedValue({ id: '70109', name: '索引课程', number: null, teachers: [], term: '2024-2025-2' });
    expect((await indexed.c.getSessionDownloadInfo('850101', 'tok')).course)
      .toEqual({ id: '70109', title: '索引课程', number: undefined, school_year: '2024-2025', semester: 2 });
    expect(indexed.facts.course).toHaveBeenCalledWith('70109');
  });

  it('is `expired` when the local index does not list the session', async () => {
    const { c, facts } = client(expiredUpstream);
    facts.courseOfSession.mockResolvedValue(null);
    await expect(c.getSessionDownloadInfo('850101', 'tok')).rejects.toMatchObject({ name: 'YanhektLookupError', kind: 'expired' });
  });

  it('is `auth_required` without a token, before asking the list', async () => {
    const { c, calls } = client(expiredUpstream);
    await expect(c.getSessionDownloadInfo('850101', '')).rejects.toMatchObject({ kind: 'auth_required' });
    expect(calls).toHaveLength(0);
  });

  it('is `expired` when the course list does not give the session', async () => {
    const { c } = client((url) => url.includes('/session/list') ? { code: 0, data: [] } : EXPIRED);
    await expect(c.getSessionDownloadInfo('850101', 'tok')).rejects.toMatchObject({ kind: 'expired' });
  });

  it('is `no_recording` when the list row has no stream', async () => {
    const { c } = client((url) => url.includes('/session/list') ? { code: 0, data: [{ ...ROW, videos: [] }] } : EXPIRED);
    await expect(c.getSessionDownloadInfo('850101', 'tok')).rejects.toMatchObject({ kind: 'no_recording' });
  });

  it('still reports a wrong id as not found', async () => {
    const { c, facts } = client(() => ({ code: 12121010, message: '课时不存在' }));
    facts.courseOfSession.mockResolvedValue(null);
    await expect(c.getSessionDownloadInfo('850101', 'tok')).rejects.toMatchObject({ kind: 'not_found' });
  });
});

describe('getCourseDetailOrIndex', () => {
  it('fills an expired course from the local index', async () => {
    const c = new ApiClient();
    cbizStub(c).makeRequest = vi.fn(async () => ({ code: 12121028, message: '课程已过期' }));
    c.setLocalCourseFacts({
      courseOfSession: async () => null,
      course: async () => ({ id: '70101', name: '示例课程', number: null, teachers: ['甲', '乙'], term: '2023-2024-2' }),
    });
    expect(await c.getCourseDetailOrIndex('70101', '')).toEqual({
      course_id: '70101', title: '示例课程', professor: '甲', professors: ['甲', '乙'], number: undefined, school_year: '2023-2024', semester: 2,
    });
  });

  it('is empty facts when the index lacks it too', async () => {
    const c = new ApiClient();
    cbizStub(c).makeRequest = vi.fn(async () => ({ code: '12121028', message: '课程已过期' }));
    expect(await c.getCourseDetailOrIndex('70101', '')).toEqual({ course_id: '70101', title: '', professor: '' });
  });
});

describe('getSessionProgress', () => {
  const PROGRESS = { session_id: 850101, progress_overall: '5936', progress_current: '2300' };

  function clientFor(detail: unknown, list: unknown) {
    const client = new ApiClient();
    const calls: string[] = [];
    const makeRequest = vi.fn(async (_method: string, url: string) => {
      calls.push(url);
      return url.includes('/session/list') ? list : detail;
    });
    cbizStub(client).makeRequest = makeRequest;
    return { client, calls };
  }

  it('reads user_progress off the session detail', async () => {
    const { client, calls } = clientFor({ code: 0, data: { user_progress: PROGRESS } }, { code: 0, data: [] });
    await expect(client.getSessionProgress('850101', 'tok', { courseId: '70101' })).resolves.toEqual(PROGRESS);
    expect(calls).toHaveLength(1);
  });

  it.each([12121028, '12121028'])('on expiry %s reads the row of the /v1 session list', async (code) => {
    const { client, calls } = clientFor(
      { code, message: '课程已过期' },
      { code: 0, data: [{ ...ROW, id: 850100, user_progress: [] }, { ...ROW, user_progress: PROGRESS }] },
    );
    await expect(client.getSessionProgress('850101', 'tok', { courseId: '70101' })).resolves.toEqual(PROGRESS);
    expect(calls[1]).toBe('https://cbiz.yanhekt.cn/v1/course/session/list?course_id=70101');
  });

  it('with the caller\'s earlier term reads only the list: no index, no refused request', async () => {
    const { client, calls } = clientFor(
      { code: 0, data: { user_progress: [] } },
      { code: 0, data: [{ ...ROW, user_progress: PROGRESS }] },
    );
    const courseOfSession = vi.fn(async () => null);
    client.setLocalCourseFacts({ courseOfSession, course: async () => null });
    await expect(client.getSessionProgress('850101', 'tok', { courseId: '70101', term: '2024-2025-2' })).resolves.toEqual(PROGRESS);
    expect(calls).toEqual(['https://cbiz.yanhekt.cn/v1/course/session/list?course_id=70101']);
    expect(courseOfSession).not.toHaveBeenCalled();
  });

  it('without a course id does not guess one: a refusal answers null', async () => {
    const { client, calls } = clientFor({ code: 12121028, message: '课程已过期' }, { code: 0, data: [] });
    const courseOfSession = vi.fn(async () => ({ id: '70102', name: 'x', number: null, teachers: [], term: null }));
    client.setLocalCourseFacts({ courseOfSession, course: async () => null });
    await expect(client.getSessionProgress('850101', 'tok', { courseId: '' })).resolves.toBeNull();
    expect(calls).toHaveLength(1);
    expect(courseOfSession).not.toHaveBeenCalled();
  });

  it('still throws other failures', async () => {
    const { client } = clientFor({ code: 13001001, message: 'invalid token' }, { code: 0, data: [] });
    await expect(client.getSessionProgress('850101', 'tok', { courseId: '70101' })).rejects.toThrow('invalid token');
  });
});

describe('getLectureTitles', () => {
  const EXPIRED = { code: 12121028, message: '课程已过期' };

  function client(answer: (url: string) => unknown, indexed: { name: string } | null = null) {
    const c = new ApiClient();
    const calls: string[] = [];
    cbizStub(c).makeRequest = vi.fn(async (_m: string, url: string) => {
      calls.push(url);
      return answer(url);
    });
    c.setLocalCourseFacts({
      courseOfSession: async () => null,
      course: async () => (indexed ? { id: '70101', name: indexed.name, number: null, teachers: [], term: '2024-2025-1' } : null),
    });
    return { c, calls };
  }

  it('reads an expired course from the index and the session from the signed-in /v1 list', async () => {
    const { c, calls } = client((url) => (url.includes('/v1/course/session/list') ? { code: 0, data: [ROW] } : EXPIRED), { name: '示例课程' });
    expect(await c.getLectureTitles('70101', '850101', 'tok')).toEqual({ courseTitle: '示例课程', sessionTitle: '第1周' });
    expect(calls.some((url) => url.includes('/v1/course/session?'))).toBe(false);
  });

  it('leaves a title empty when its lookup fails or the session is not listed', async () => {
    const { c } = client((url) => (url.includes('/session/list') ? { code: 0, data: [] } : EXPIRED));
    expect(await c.getLectureTitles('70101', '850101', 'tok')).toEqual({ courseTitle: '', sessionTitle: '' });
  });

  it('does not read a session list for a course-only share', async () => {
    const { c, calls } = client(() => EXPIRED, { name: '示例课程' });
    expect(await c.getLectureTitles('70101', undefined, 'tok')).toEqual({ courseTitle: '示例课程', sessionTitle: '' });
    expect(calls.some((url) => url.includes('/session/list'))).toBe(false);
  });
});

describe('earlier-term courses skip what Yanhekt refuses', () => {
  const INDEXED = { id: '70101', name: '示例课程', number: null, teachers: ['甲'], term: '2025-2026-2' };
  const LIST_ROW = { ...ROW, user_progress: { progress_overall: '5936', progress_current: '2300' }, videos: [{ ...ROW.videos[0], audio: 'a.aac' }] };

  function client(term: string | null = INDEXED.term) {
    const c = new ApiClient();
    const calls: string[] = [];
    cbizStub(c).makeRequest = vi.fn(async (_m: string, url: string) => {
      calls.push(new URL(url).pathname);
      if (url.includes('/v1/course/session/list')) return { code: 0, data: [{ ...LIST_ROW, videos: [{ ...LIST_ROW.videos[0], id: 450100 }], id: 850100 }, LIST_ROW] };
      return { code: 12121028, message: '课程已过期' };
    });
    c.setLocalCourseFacts({ courseOfSession: async () => null, course: async () => ({ ...INDEXED, term }) });
    return { c, calls };
  }

  it('reads only the /v1 list for a course the index places in an earlier term', async () => {
    const { c, calls } = client();
    const info = await c.getCourseInfo('70101', 'tok');
    expect(info).toMatchObject({ title: '示例课程', school_year: '2025-2026', semester: 2 });
    expect(info.videos).toHaveLength(2);
    expect(calls).toEqual(['/v1/course/session/list']);
  });

  it('takes the caller\'s term when the index has none, so nothing refused is asked', async () => {
    const { c, calls } = client(null);
    const info = await c.getCourseInfo('70101', 'tok', '2025-2026-2');
    expect(info.videos).toHaveLength(2);
    expect(calls).toEqual(['/v1/course/session/list']);
  });

  it('takes the position and the mic from that list, never asking by id', async () => {
    const { c, calls } = client();
    await expect(c.getSessionProgress('850101', 'tok', { courseId: '70101' })).resolves.toEqual(LIST_ROW.user_progress);
    await expect(c.getVideoAssets('450101', 'tok', { courseId: '70101' })).resolves.toEqual({ audioUrl: 'a.aac' });
    // A video of that list without a mic is answered too.
    await expect(c.getVideoAssets('450100', 'tok', { courseId: '70101' })).resolves.toEqual({ audioUrl: 'a.aac' });
    expect(calls.every((p) => p === '/v1/course/session/list')).toBe(true);
  });

  it('answers names from the index and refuses the detail without asking', async () => {
    const { c, calls } = client();
    await expect(c.getCourseNames('70101', 'tok')).resolves.toEqual({ nameZh: '示例课程' });
    await expect(c.getCourseDetailIfAvailable('70101', 'tok')).resolves.toBeNull();
    expect(calls).toEqual([]);
  });

  it('does not mark a current-term course as earlier', async () => {
    const { c } = client(CURRENT_TERM);
    expect(await c.isEarlierTermCourse('70101')).toBe(false);
  });

  it('keeps the usual order when the current term is unknown', async () => {
    vi.spyOn(ApiClient.prototype, 'currentTermKey').mockResolvedValue(null);
    const { c } = client();
    expect(await c.isEarlierTermCourse('70101')).toBe(false);
  });
});
