import { describe, expect, it, vi } from 'vitest';

vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { twinMetadataSource, Yanhe2TwinResolver } from './yanhe2TwinResolver';
import { yanhe2SessionTitle } from './yanhe2Twin';

// 2026-09-21 15:15 Beijing.
const START = Date.UTC(2026, 8, 21, 7, 15) / 1000;
const KEY = { courseCode: 'K-0001', startAt: START, term: '2026-2027-1', courseTitle: '泛函分析', sessionTitle: '2026-09-21 第8-10节' };
const COURSE = { id: 80101, number: 'K-0001', name_zh: '泛函分析（Yanhekt）' };
const SESSION = { session_id: 900101, title: '第4周 星期一 第5大节', started_at: '2026-09-21 15:15:00' };

function resolver(options: { token?: string; courses?: unknown[]; sessions?: unknown[]; listError?: unknown } = {}) {
  const yanhe2Service = { getTwinKey: vi.fn(async () => ({ kind: 'ok', data: KEY })) };
  const apiClient = {
    getCourseList: vi.fn(async () => {
      if (options.listError) throw options.listError;
      return { data: options.courses ?? [COURSE] };
    }),
    getCourseSessions: vi.fn(async () => options.sessions ?? [SESSION]),
  };
  const configService = { getAuthToken: () => ('token' in options ? options.token : 'cbiz-token') };
  // As CourseLookup does for the current term with the Yanhekt source: the list, the code checked.
  const courseLookup = {
    findCourse: vi.fn(async (by: { number: string }, _term: string | null, token: string | null) => {
      if (!token) return null;
      const listed = await apiClient.getCourseList();
      const rows = (listed.data as Array<{ number?: string }>).filter((row) => row.number === by.number);
      return rows.length === 1 ? rows[0] : null;
    }),
  };
  lastLookup = courseLookup;
  return new Yanhe2TwinResolver(yanhe2Service as never, apiClient as never, configService as never, courseLookup as never);
}

let lastLookup: { findCourse: ReturnType<typeof vi.fn> } | null = null;

const query = { courseId: '1', subId: '2' };

describe('yanhe2SessionTitle', () => {
  it('is the Beijing date and the lessons, never the date twice', () => {
    // aita's own sub_title shape: the date is already in it.
    expect(yanhe2SessionTitle(START, '2026-09-21第8-10节')).toBe('2026-09-21 第8-10节');
    expect(yanhe2SessionTitle(START, '2026-09-21第3节')).toBe('2026-09-21 第3节');
    expect(yanhe2SessionTitle(0, '2026-09-21第8-10节')).toBe('第8-10节');
    // No lessons to read: as sent, else the date.
    expect(yanhe2SessionTitle(START, '专题讲座')).toBe('专题讲座');
    expect(yanhe2SessionTitle(START, '')).toBe('2026-09-21');
  });
});

describe('Yanhe2TwinResolver.find', () => {
  it('names the Yanhekt course and session when both are found', async () => {
    const found = await resolver().find('1120000000', query);
    // The course is looked up by code, in the Yanhe 2.0 course's own term.
    expect(lastLookup?.findCourse).toHaveBeenCalledWith({ number: 'K-0001' }, '2026-2027-1', 'cbiz-token');
    expect(found.kind === 'ok' && found.data.target).toEqual({
      courseId: '80101', courseTitle: '泛函分析（Yanhekt）', sessionId: '900101', sessionTitle: '第4周 星期一 第5大节',
    });
  });

  it('drops the session id and keeps the course when Yanhekt has no session at that time', async () => {
    const found = await resolver({ sessions: [] }).find('1120000000', query);
    expect(found.kind === 'ok' && found.data.target).toEqual({
      courseId: '80101', courseTitle: '泛函分析（Yanhekt）', sessionId: '', sessionTitle: '2026-09-21 第8-10节',
    });
  });

  it('falls back to Yanhe 2.0 titles and no ids when the course is missing or Yanhekt is signed out', async () => {
    const expected = { courseId: '', courseTitle: '泛函分析', sessionId: '', sessionTitle: '2026-09-21 第8-10节' };
    const missing = await resolver({ courses: [] }).find('1120000000', query);
    expect(missing.kind === 'ok' && missing.data.target).toEqual(expected);
    const signedOut = await resolver({ token: '' }).find('1120000000', query);
    expect(signedOut.kind === 'ok' && signedOut.data.target).toEqual(expected);
  });

  it('stops on a network failure rather than dropping the ids', async () => {
    const error = Object.assign(new Error('socket hang up'), { isAxiosError: true });
    expect(await resolver({ listError: error }).find('1120000000', query)).toEqual({ kind: 'network' });
  });
});

describe('Yanhe2TwinResolver.findLive', () => {
  // As the live list answers for a course number: this class and the next one.
  const ROW = {
    id: 760101, title: '泛函分析', status: 1, schedule_started_at: '2026-09-21 15:15:00', schedule_ended_at: '2026-09-21 17:40:00',
    session: { course_id: 80101, section_group_title: '第4周 星期一 第4大节', professor: { name: '林知远' } },
  };
  const NEXT = { ...ROW, id: 760102, status: 2, schedule_started_at: '2026-09-23 15:15:00' };
  const DETAIL = { sessionId: '900101', courseNumber: 'K-0001', classrooms: ['明理楼A302'] };
  const networkError = () => Object.assign(new Error('socket hang up'), { isAxiosError: true });

  function live(options: { token?: string; course?: unknown; rows?: unknown[]; detail?: unknown; courseError?: unknown; listError?: unknown; detailError?: unknown } = {}) {
    const fail = (error: unknown) => { if (error) throw error; };
    const yanhe2Service = { getTwinKey: vi.fn(async () => ({ kind: 'ok', data: KEY })) };
    const apiClient = {
      searchLiveList: vi.fn(async () => { fail(options.listError); return { data: options.rows ?? [NEXT, ROW] }; }),
      readLiveDetail: vi.fn(async () => { fail(options.detailError); return 'detail' in options ? options.detail : DETAIL; }),
      getCourseSessions: vi.fn(),
    };
    const courseLookup = { findCourse: vi.fn(async () => { fail(options.courseError); return 'course' in options ? options.course : COURSE; }) };
    const configService = { getAuthToken: () => ('token' in options ? options.token : 'cbiz-token') };
    const made = new Yanhe2TwinResolver(yanhe2Service as never, apiClient as never, configService as never, courseLookup as never);
    return { made, apiClient, options };
  }
  const targetOf = async (made: Yanhe2TwinResolver) => {
    const found = await made.findLive('1120000000', query);
    if (found.kind !== 'ok') throw new Error(found.kind);
    return found.data.target;
  };
  const MATCHED = {
    courseId: '80101', courseTitle: '泛函分析', sessionId: '900101', sessionTitle: '第4周 星期一 第4大节', liveId: '760101',
  };
  const COURSE_ONLY = { courseId: '80101', courseTitle: '泛函分析（Yanhekt）', sessionId: '', sessionTitle: '2026-09-21 第8-10节' };

  it('finds the broadcast by course number and start, and its session, under the names of a Yanhekt live folder', async () => {
    const { made, apiClient } = live();
    expect(await targetOf(made)).toEqual(MATCHED);
    expect(apiClient.searchLiveList).toHaveBeenCalledWith('cbiz-token', 'K-0001', 1, expect.any(Number));
    expect(apiClient.readLiveDetail).toHaveBeenCalledWith('760101', 'cbiz-token');
    // The session list does not hold a class in progress.
    expect(apiClient.getCourseSessions).not.toHaveBeenCalled();
  });

  it('writes the live id, the week and day, and the classrooms into the metadata', async () => {
    const found = await live().made.findLive('1120000000', query);
    if (found.kind !== 'ok') throw new Error(found.kind);
    expect(twinMetadataSource(found.data)).toMatchObject({
      courseId: '80101', sessionId: '900101', liveId: '760101', courseNumber: 'K-0001', weekNumber: 4, day: 1, classrooms: ['明理楼A302'],
    });
  });

  it('stands on the broadcast alone when the course lookup finds nothing', async () => {
    const found = await live({ course: null }).made.findLive('1120000000', query);
    if (found.kind !== 'ok') throw new Error(found.kind);
    expect(found.data.target).toEqual(MATCHED);
    expect(twinMetadataSource(found.data)).toMatchObject({ professors: ['林知远'], schoolYear: '2026-2027', semester: '1' });
  });

  it('keeps the course alone when no broadcast is surely this class', async () => {
    expect(await targetOf(live({ rows: [] }).made)).toEqual(COURSE_ONLY);
    expect(await targetOf(live({ rows: [NEXT] }).made)).toEqual(COURSE_ONLY);
    expect(await targetOf(live({ rows: [ROW, { ...ROW, id: 760103 }] }).made)).toEqual(COURSE_ONLY);
    expect(await targetOf(live({ detail: { ...DETAIL, courseNumber: 'K-0002' } }).made)).toEqual(COURSE_ONLY);
    expect(await targetOf(live({ detail: null }).made)).toEqual(COURSE_ONLY);
    expect(await targetOf(live({ listError: new Error('busy') }).made)).toEqual(COURSE_ONLY);
  });

  it('keeps Yanhe 2.0 titles when nothing is found or Yanhekt is signed out', async () => {
    const bare = { courseId: '', courseTitle: '泛函分析', sessionId: '', sessionTitle: '2026-09-21 第8-10节' };
    expect(await targetOf(live({ course: null, rows: [] }).made)).toEqual(bare);
    const signedOut = live({ token: '' });
    expect(await targetOf(signedOut.made)).toEqual(bare);
    expect(signedOut.apiClient.searchLiveList).not.toHaveBeenCalled();
  });

  it('stops on a network failure at any step', async () => {
    for (const failure of ['courseError', 'listError', 'detailError']) {
      expect(await live({ [failure]: networkError() }).made.findLive('1120000000', query)).toEqual({ kind: 'network' });
    }
  });

  it('keeps the broadcast it found after the live list drops the class', async () => {
    const { made, options } = live();
    await targetOf(made);
    options.rows = [];
    expect(await targetOf(made)).toEqual(MATCHED);
  });
});

describe('twinMetadataSource', () => {
  it('keeps the registrar number from Yanhe 2.0, with or without the Yanhekt course', async () => {
    const found = await resolver().find('1120000000', query);
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    expect(found.data.courseNumber).toBe('K-0001');
    expect(twinMetadataSource(found.data)).toMatchObject({
      courseId: '80101', courseNumber: 'K-0001', sessionId: '900101', sessionTitle: '第4周 星期一 第5大节',
    });

    const missing = await resolver({ courses: [] }).find('1120000000', query);
    if (missing.kind !== 'ok') throw new Error('expected ok');
    expect(twinMetadataSource(missing.data)).toEqual({
      courseTitle: '泛函分析', courseNumber: 'K-0001', sessionTitle: '2026-09-21 第8-10节',
    });
  });

  it("falls back to the Yanhekt course's number when Yanhe 2.0 gave none", () => {
    const source = twinMetadataSource({
      course: COURSE as never,
      session: null,
      target: { courseId: '80101', courseTitle: '泛函分析', sessionId: '', sessionTitle: '2026-09-21 第8-10节' },
      courseNumber: '',
    });
    expect(source.courseNumber).toBe('K-0001');
    expect(source.sessionId).toBeUndefined();
  });
});
