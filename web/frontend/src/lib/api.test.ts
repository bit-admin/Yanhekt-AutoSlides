import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetEarlierTermCourses, getAvailableSemesters, getCourseDetail, getCourseInfo, getMicAudioUrl, getResumePosition, getSessionById, readLoginResponse, retryAfterSeconds, termsThrough, ttlFor } from './api';
import { invalidateAll } from './requestCache';

afterEach(() => {
  forgetEarlierTermCourses();
  localStorage.removeItem('autoslides.currentTerm');
});

/**
 * GET_TTL_MS is scanned in order and the first matching prefix wins, so the
 * table's ordering is behaviour, not formatting. These cases pin the pairs
 * where one path is a prefix of another.
 */
describe('ttlFor', () => {
  it('never memoizes the hop that carries user_progress', () => {
    // /v1/course/session sits under the 5-minute /v1/course rule by string
    // prefix. Memoizing it would resurrect a stale playhead when a lecture is
    // reopened, so it must be matched by its own 0 entry first.
    expect(ttlFor('/v1/course/session?session_id=42&with_video=true')).toBe(0);
  });

  it('still memoizes course detail itself', () => {
    expect(ttlFor('/v1/course?id=9&with_professor_badges=true')).toBe(5 * 60 * 1000);
  });

  it('gives the subscription list its own shorter TTL, not /v1/course’s', () => {
    expect(ttlFor('/v1/course/subscription/list?page=1')).toBe(60 * 1000);
  });

  it('separates the v2 session list from the v1 progress hop', () => {
    expect(ttlFor('/v2/course/session/list?course_id=9')).toBe(5 * 60 * 1000);
    expect(ttlFor('/v1/course/session/list?course_id=9')).toBe(5 * 60 * 1000);
  });

  it('keeps the current term long and the live list short', () => {
    expect(ttlFor('/v1/tag/semester/default')).toBe(60 * 60 * 1000);
    expect(ttlFor('/v2/live/list?page=1&page_size=16')).toBe(30 * 1000);
  });

  it('falls back to coalesce-only for unlisted paths', () => {
    expect(ttlFor('/v1/user')).toBe(0);
    expect(ttlFor('/v1/video?id=7')).toBe(0);
  });
});

/** Answers each upstream path with a canned envelope; unknown paths fail the test. */
function stubYanhekt(routes: Record<string, unknown>) {
  vi.stubGlobal('fetch', async (url: string) => {
    const path = url.replace('/api/yanhekt', '').split('?')[0] + '?' + (url.split('?')[1] ?? '');
    const hit = Object.entries(routes).find(([prefix]) => path.startsWith(prefix));
    if (!hit) throw new Error(`unexpected request ${url}`);
    return new Response(JSON.stringify(hit[1]), { status: 200 });
  });
}

describe('getSessionById', () => {
  afterEach(() => vi.unstubAllGlobals());

  const session = {
    id: 801,
    course_id: 701,
    title: 'Week 1',
    week_number: 1,
    day: 3,
    started_at: '2025-09-17 09:55:00',
    ended_at: '2025-09-17 11:30:00',
  };

  it('builds a playable session from the session and video hops, no list', async () => {
    stubYanhekt({
      '/v1/course/session?session_id=801': { code: 0, data: { ...session, video_ids: [901] } },
      '/v1/video?id=901': { code: 0, data: { id: 901, main: 'https://v/main.m3u8', vga: 'https://v/vga.m3u8', duration: '5936' } },
    });
    const r = await getSessionById('801', 'a'.repeat(32));
    expect(r).toEqual({
      kind: 'found',
      courseId: '701',
      session: expect.objectContaining({
        session_id: '801',
        video_id: '901',
        id: '901',
        duration: 5936,
        main_url: 'https://v/main.m3u8',
        vga_url: 'https://v/vga.m3u8',
      }),
    });
  });

  it('reports a session that does not exist as missing', async () => {
    stubYanhekt({
      '/v1/course/session?session_id=802': { code: 12121010, message: 'service runtime exception', data: [] },
    });
    expect(await getSessionById('802', 'a'.repeat(32))).toEqual({ kind: 'missing' });
  });

  it('reports a session without a video as no-recording', async () => {
    stubYanhekt({
      '/v1/course/session?session_id=803': { code: 0, data: { ...session, id: 803, video_ids: [] } },
    });
    expect(await getSessionById('803', 'a'.repeat(32))).toEqual({ kind: 'no-recording', courseId: '701' });
  });

  const EXPIRED = { code: 12121028, message: '课程已过期', data: [] };
  const listRow = (id: number, videos: unknown[]) => ({ ...session, id, videos });

  it('takes an expired session from its course\'s signed-in /v1 list when the course is known', async () => {
    stubYanhekt({
      '/v1/course/session?session_id=811': EXPIRED,
      '/v1/course/session/list?course_id=711': {
        code: 0,
        data: [listRow(810, []), listRow(811, [{ id: 911, main: 'https://v/m.m3u8', vga: 'https://v/v.m3u8', duration: '60' }])],
      },
    });
    expect(await getSessionById('811', 'a'.repeat(32), '711')).toEqual({
      kind: 'found',
      courseId: '711',
      session: expect.objectContaining({ session_id: '811', video_id: '911', main_url: 'https://v/m.m3u8', duration: 60 }),
    });
  });

  it('falls back when only /v1/video reports expiry', async () => {
    stubYanhekt({
      '/v1/course/session?session_id=812': { code: 0, data: { ...session, id: 812, course_id: 712, video_ids: [912] } },
      '/v1/video?id=912': EXPIRED,
      '/v1/course/session/list?course_id=712': { code: 0, data: [listRow(812, [{ id: 912, main: 'm', vga: '', duration: '1' }])] },
    });
    expect(await getSessionById('812', 'a'.repeat(32), '712')).toMatchObject({ kind: 'found', session: { main_url: 'm' } });
  });

  it('is expired without a course id, or when the list lacks the session', async () => {
    stubYanhekt({
      '/v1/course/session?session_id=813': EXPIRED,
      '/v1/course/session/list?course_id=713': { code: 0, data: [] },
    });
    expect(await getSessionById('813', 'a'.repeat(32))).toEqual({ kind: 'expired' });
    expect(await getSessionById('813', 'a'.repeat(32), '713')).toEqual({ kind: 'expired' });
  });

  it('is no-recording when the expired session\'s row has no stream', async () => {
    stubYanhekt({
      '/v1/course/session?session_id=814': EXPIRED,
      '/v1/course/session/list?course_id=714': { code: 0, data: [listRow(814, [])] },
    });
    expect(await getSessionById('814', 'a'.repeat(32), '714')).toEqual({ kind: 'no-recording', courseId: '714' });
  });
});

describe('termsThrough', () => {
  it('lists the current term with its tag id, then every earlier term back to 2023 Fall', () => {
    const terms = termsThrough({ schoolYear: 2025, semester: 2 }, 107);
    expect(terms.map((t) => t.key)).toEqual(['2025-2026-2', '2025-2026-1', '2024-2025-2', '2024-2025-1', '2023-2024-2', '2023-2024-1']);
    expect(terms.map((t) => t.tagId)).toEqual([107, null, null, null, null, null]);
    expect(terms[1]).toMatchObject({ label: '2025-2026 第一学期', labelEn: '2025 Fall', schoolYear: 2025, semester: 1 });
  });

  it('is just the current term when that is 2023 Fall', () => {
    expect(termsThrough({ schoolYear: 2023, semester: 1 }, 1).map((t) => t.key)).toEqual(['2023-2024-1']);
  });
});

describe('getCourseInfo expired metadata', () => {
  beforeEach(() => invalidateAll());
  afterEach(() => {
    invalidateAll();
    vi.unstubAllGlobals();
  });

  const row = {
    id: 801, title: 'Week 1', week_number: 1, day: 3,
    started_at: '2025-09-17 09:55:00', ended_at: '2025-09-17 11:30:00',
    videos: [{ id: 901, main: 'm.m3u8', vga: 'v.m3u8', duration: '5936' }],
  };
  const token = 'c'.repeat(32);

  function setup(
    courseAnswer: unknown,
    sessionAnswer: unknown = { code: 0, data: [row] },
  ) {
    stubYanhekt({
      '/v1/course?id=701': courseAnswer,
      '/v1/course/session/list?course_id=701': sessionAnswer,
    });
    const fetchMock = vi.fn(globalThis.fetch);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it.each([12121028, '12121028'])('loads embedded session URLs after expiry code %s', async (code) => {
    const fetchMock = setup({ code, message: '课程已过期', data: null });

    const info = await getCourseInfo('701', token);

    expect(info).toMatchObject({ course_id: '701', title: '', professor: '' });
    expect(info.videos).toEqual([
      expect.objectContaining({ session_id: '801', video_id: '901', main_url: 'm.m3u8', vga_url: 'v.m3u8' }),
    ]);
    expect(fetchMock.mock.calls.map(([url]) => String(url).split('?')[0])).toEqual([
      '/api/yanhekt/v1/course', '/api/yanhekt/v1/course/session/list',
    ]);
    expect(fetchMock).toHaveBeenNthCalledWith(2, expect.any(String), expect.objectContaining({
      headers: { Authorization: `Bearer ${token}` },
    }));
  });

  it('does not hide expiry from the list or fall through to the Index', async () => {
    const expired = { code: 12121028, message: '课程已过期' };
    const fetchMock = setup(expired, expired);
    await expect(getCourseInfo('701', token)).rejects.toThrow('课程已过期');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    { code: 13001001, message: 'invalid token' },
    { code: 99151011, message: 'upstream unavailable' },
    { code: 61101113, message: '课程已过期' },
  ])('throws another list failure ($code)', async (answer) => {
    const fetchMock = setup({ code: 0, data: { name_zh: '测试课程', professors: [] } }, answer);
    await expect(getCourseInfo('701', token)).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps successful course metadata unchanged', async () => {
    setup({ code: 0, data: { name_zh: '测试课程', name_en: 'Test Course', professors: [{ name: 'Test Teacher' }] } });
    expect(await getCourseInfo('701', token)).toMatchObject({
      title: '测试课程', title_en: 'Test Course', professor: 'Test Teacher', professors: ['Test Teacher'],
    });
  });

  it.each([
    { code: 12111010, message: 'not found' },
    { code: 13001001, message: 'invalid token' },
    { code: 99151011, message: 'upstream unavailable' },
    { code: 61101113, message: '课程已过期' },
  ])('does not suppress other course errors ($code)', async (answer) => {
    const fetchMock = setup(answer);
    await expect(getCourseInfo('701', token)).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not suppress a course request failure', async () => {
    const fetchMock = setup(null);
    fetchMock.mockRejectedValueOnce(new Error('connection failed'));
    await expect(getCourseInfo('701', token)).rejects.toThrow('connection failed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('still surfaces a failed session list after course expiry', async () => {
    setup({ code: 12121028, message: '课程已过期' }, { code: 13001001, message: 'invalid token' });
    await expect(getCourseInfo('701', token)).rejects.toThrow('Authentication failed');
  });

  it('still accepts an empty session list after course expiry', async () => {
    const fetchMock = setup({ code: 12121028, message: '课程已过期' }, { code: 0, data: [] });
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
      url === '/api/index/courses/701/sessions'
        ? new Response(JSON.stringify({ sessions: [] }))
        : real(url, init),
    );
    expect((await getCourseInfo('701', token)).videos).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps metadata-only reads strict so existing enrichment fallbacks still run', async () => {
    const fetchMock = setup({ code: 12121028, message: '课程已过期' });
    await expect(getCourseDetail('701', token)).rejects.toThrow('课程已过期');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('getCourseInfo session list fallback', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('falls back to the Index session ids when the Yanhekt list is empty, reading each session by id', async () => {
    const detail = (id: number) => ({
      code: 0,
      data: { id, course_id: 702, title: `S${id}`, week_number: 1, day: 1, started_at: 'a', ended_at: 'b', video_ids: [id * 10] },
    });
    stubYanhekt({
      '/v1/course?id=702': { code: 0, data: { name_zh: '课', professors: [] } },
      '/v1/course/session/list?course_id=702': { code: 0, data: [] },
      '/v1/course/session?session_id=811': detail(811),
      '/v1/course/session?session_id=812': detail(812),
      // A future session: listed by the Index, not recorded yet.
      '/v1/course/session?session_id=813': { code: 0, data: { ...detail(813).data, video_ids: [] } },
    });
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string) =>
      url === '/api/index/courses/702/sessions'
        ? new Response(JSON.stringify({ course: 702, sessions: [811, 812, 813] }), { status: 200 })
        : real(url),
    );
    const info = await getCourseInfo('702', 'b'.repeat(32));
    expect(info.videos.map((v) => [v.session_id, v.video_id, v.main_url])).toEqual([
      ['811', '8110', ''],
      ['812', '8120', ''],
    ]);
  });
});

describe('getResumePosition', () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => invalidateAll());

  const progress = { progress_overall: '5936', progress_current: '2300' };
  const expired = { code: 12121028, message: '课程已过期' };

  it('reads user_progress off the session detail', async () => {
    stubYanhekt({ '/v1/course/session?': { code: 0, data: { user_progress: progress } } });
    await expect(getResumePosition('801', 'tok', { courseId: '701' })).resolves.toBe(2300);
  });

  it('reads the /v1 list row when the course has expired', async () => {
    stubYanhekt({
      '/v1/course/session/list?': { code: 0, data: [{ id: 800, user_progress: [] }, { id: 801, user_progress: progress }] },
      '/v1/course/session?': expired,
    });
    await expect(getResumePosition('801', 'tok', { courseId: '701' })).resolves.toBe(2300);
  });

  it('is fresh on every read, not the list memo', async () => {
    let current = '2300';
    vi.stubGlobal('fetch', async (url: string) => {
      const body = url.includes('/session/list')
        ? { code: 0, data: [{ id: 801, user_progress: { progress_overall: '5936', progress_current: current } }] }
        : expired;
      return new Response(JSON.stringify(body), { status: 200 });
    });
    await expect(getResumePosition('801', 'tok', { courseId: '701' })).resolves.toBe(2300);
    current = '3000';
    await expect(getResumePosition('801', 'tok', { courseId: '701' })).resolves.toBe(3000);
  });

  it('starts at the beginning when expired and no course id is known', async () => {
    stubYanhekt({ '/v1/course/session?': expired });
    await expect(getResumePosition('801', 'tok')).resolves.toBeNull();
  });
});

describe('earlier-term courses', () => {
  beforeEach(() => invalidateAll());
  afterEach(() => {
    invalidateAll();
    vi.unstubAllGlobals();
  });

  const token = 'd'.repeat(32);
  const current = { code: 0, data: { id: 9, parent_id: 0, name: '2026-2027 第一学期', param: '', sort: 0 } };
  const row = {
    id: 801, title: 'Week 1', week_number: 1, day: 3,
    started_at: '2025-09-17 09:55:00', ended_at: '2025-09-17 11:30:00', user_progress: { progress_overall: '5936', progress_current: '2300' },
    videos: [{ id: 901, main: 'm.m3u8', vga: 'v.m3u8', duration: '5936', audio: 'a.aac' }],
  };

  function setup(routes: Record<string, unknown> = {}) {
    stubYanhekt({
      '/v1/tag/semester/default': current,
      '/v1/course/session/list?course_id=701': { code: 0, data: [row] },
      ...routes,
    });
    const fetchMock = vi.fn(globalThis.fetch);
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }
  const paths = (fetchMock: ReturnType<typeof setup>) =>
    fetchMock.mock.calls.map(([url]) => String(url).split('?')[0].replace('/api/yanhekt', ''));

  it('reads only the /v1 list for a course whose term the caller knows is earlier', async () => {
    const fetchMock = setup();
    const info = await getCourseInfo('701', token, '2025-2026-2');
    expect(info).toMatchObject({ title: '', professor: '' });
    expect(info.videos[0]).toMatchObject({ session_id: '801', main_url: 'm.m3u8' });
    expect(paths(fetchMock)).toEqual(['/v1/tag/semester/default', '/v1/course/session/list']);
  });

  it('reads the list when the course detail names an earlier term', async () => {
    const fetchMock = setup({
      '/v1/course?id=701': { code: 0, data: { name_zh: '测试课程', professors: [], school_year: '2025-2026', semester: 2 } },
    });
    expect((await getCourseInfo('701', token)).title).toBe('测试课程');
    expect(paths(fetchMock)).toEqual(['/v1/course', '/v1/tag/semester/default', '/v1/course/session/list']);
  });

  it('reads the saved position off a list row', async () => {
    setup();
    const info = await getCourseInfo('701', token, '2025-2026-2');
    expect(info.videos[0].watched_seconds).toBe(2300);
  });

  it('reads the /v1 list for a current-term course too', async () => {
    const fetchMock = setup({
      '/v1/course?id=701': { code: 0, data: { name_zh: '测试课程', professors: [], school_year: '2026-2027', semester: 1 } },
    });
    await getCourseInfo('701', token);
    expect(paths(fetchMock)).toEqual(['/v1/course', '/v1/tag/semester/default', '/v1/course/session/list']);
  });

  it('answers the session, its position and its mic from the list once the course is known', async () => {
    const fetchMock = setup();
    await getCourseInfo('701', token, '2025-2026-2');
    fetchMock.mockClear();

    const lookup = await getSessionById('801', token, '701');
    expect(lookup).toMatchObject({ kind: 'found', session: { session_id: '801', main_url: 'm.m3u8' } });
    await expect(getResumePosition('801', token, { courseId: '701' })).resolves.toBe(2300);
    // The list already answered the mic question for its videos.
    await expect(getMicAudioUrl('901', token, { courseId: '701' })).resolves.toBe('a.aac');
    expect(paths(fetchMock).every((p) => p === '/v1/course/session/list')).toBe(true);
  });

  const listOf = (videoId: number, audio?: string) => ({
    code: 0,
    data: [{ ...row, id: 820 + (videoId % 10), videos: [{ ...row.videos[0], id: videoId, audio }] }],
  });

  it('answers a current-term video\'s mic from the list, a missing mic included, without /v1/video', async () => {
    const fetchMock = setup({
      '/v1/course?id=703': { code: 0, data: { name_zh: '本学期', professors: [], school_year: '2026-2027', semester: 1 } },
      '/v1/course/session/list?course_id=703': { code: 0, data: [listOf(931, 'm.aac').data[0], listOf(932).data[0]] },
    });
    await getCourseInfo('703', token);
    fetchMock.mockClear();
    await expect(getMicAudioUrl('931', token, { courseId: '703' })).resolves.toBe('m.aac');
    await expect(getMicAudioUrl('932', token, { courseId: '703' })).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('with the caller\'s earlier term reads the position and the mic off the list, asking nothing refused', async () => {
    const fetchMock = setup({ '/v1/course/session/list?course_id=704': listOf(941, 'e.aac') });
    await expect(getResumePosition('821', token, { courseId: '704', term: '2025-2026-2' })).resolves.toBe(2300);
    await expect(getMicAudioUrl('941', token, { courseId: '704', term: '2025-2026-2' })).resolves.toBe('e.aac');
    expect(paths(fetchMock)).not.toContain('/v1/course/session');
    expect(paths(fetchMock)).not.toContain('/v1/video');
  });

  it('follows a refused /v1/video to the course list when the course is known', async () => {
    const fetchMock = setup({
      '/v1/video?id=951': { code: 12121028, message: '课程已过期' },
      '/v1/course/session/list?course_id=705': listOf(951, 'r.aac'),
    });
    await expect(getMicAudioUrl('951', token, { courseId: '705' })).resolves.toBe('r.aac');
    expect(paths(fetchMock)).toEqual(['/v1/video', '/v1/course/session/list']);
  });
});

describe('getAvailableSemesters', () => {
  beforeEach(() => invalidateAll());
  afterEach(() => {
    invalidateAll();
    vi.unstubAllGlobals();
  });

  const token = 'e'.repeat(32);
  const answer = { code: 0, data: { id: 9, parent_id: 0, name: '2026-2027 第一学期', param: '', sort: 0 } };
  const store = (savedAt: number) => localStorage.setItem(
    'autoslides.currentTerm',
    JSON.stringify({ v: 1, tagId: 8, name: '2025-2026 第二学期', savedAt }),
  );

  it('stores the answer, and a new page uses it without asking', async () => {
    stubYanhekt({ '/v1/tag/semester/default': answer });
    expect((await getAvailableSemesters(token))[0]).toMatchObject({ key: '2026-2027-1', tagId: 9 });
    expect(JSON.parse(localStorage.getItem('autoslides.currentTerm') ?? 'null')).toMatchObject({ v: 1, tagId: 9 });

    invalidateAll(); // as after a reload
    const fetchMock = vi.fn(async () => { throw new Error('must not be asked'); });
    vi.stubGlobal('fetch', fetchMock);
    expect((await getAvailableSemesters(token))[0].key).toBe('2026-2027-1');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks again once the stored term is an hour old', async () => {
    store(Date.now() - 2 * 60 * 60 * 1000);
    stubYanhekt({ '/v1/tag/semester/default': answer });
    expect((await getAvailableSemesters(token))[0].key).toBe('2026-2027-1');
  });

  it('falls back to an old stored term when the request fails', async () => {
    store(1);
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    expect((await getAvailableSemesters(token))[0]).toMatchObject({ key: '2025-2026-2', tagId: 8 });
  });

  it('throws when the request fails and nothing is stored', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('offline'); });
    await expect(getAvailableSemesters(token)).rejects.toThrow('offline');
  });
});

describe('sign-in responses', () => {
  it('reads a 429 as rate_limited, whatever the body, with its Retry-After', async () => {
    const res = new Response('<html>blocked</html>', { status: 429, headers: { 'Retry-After': '42' } });
    expect(await readLoginResponse(res)).toEqual({
      status: 'failed', reason: 'rate_limited', error: 'Too many sign-in attempts', retryAfterSeconds: 42,
    });
  });

  it('takes Retry-After as seconds or a date, and falls back to a minute', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    const after = (value?: string) =>
      retryAfterSeconds(new Response(null, { status: 429, headers: value ? { 'Retry-After': value } : {} }), now);
    expect(after('5')).toBe(5);
    expect(after('Thu, 10 Dec 2026 00:01:30 GMT')).toBe(90);
    expect(after()).toBe(60);
    expect(after('soon')).toBe(60);
    expect(after('0')).toBe(60);
    expect(after('86400')).toBe(600);
  });

  it('still reads a known status from other answers', async () => {
    const res = new Response(JSON.stringify({ status: 'failed', reason: 'bad_credentials', error: 'no' }), { status: 401 });
    expect(await readLoginResponse(res)).toMatchObject({ reason: 'bad_credentials' });
  });
});
