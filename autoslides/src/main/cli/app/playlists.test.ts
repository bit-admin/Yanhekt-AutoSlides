import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }));

import type { CourseDetailResponse } from '@common/apiTypes';
import type { CoursePlaylist, PinnedCourse } from '@common/types';
import { PlaylistService } from '@main/platform/playlists/playlistService';
import { YanhektLookupError } from '@main/platform/yanhekt/errors';
import { expectMatchesSchema } from '../dataSchemas.testkit';
import { appPinsCommand } from './pins';
import { appPlaylistsCommand } from './playlists';
import type { AppCommand, AppCommandContext } from './types';

// Fabricated ids and names.
const ACCOUNT = { badge: 'S0001', nickname: 'n', displayName: '示例学生', token: 'token', addedAt: 0, lastUsedAt: 0 };
const detail = (id: string, over: Partial<CourseDetailResponse> = {}): CourseDetailResponse => ({
  course_id: id, title: `课程${id}`, professor: '沈墨白', professors: ['沈墨白'], college_name: '数学与统计学院', level: '本科', school_year: '2026-2027', semester: 1, ...over,
});

function app(opts: { signedIn?: boolean } = {}) {
  let playlists: CoursePlaylist[] = [];
  const state = { pins: [] as PinnedCourse[], toggles: 0 };
  const configService = {
    getAuthToken: () => 'token',
    getAccountToken: () => 'token',
    getConfig: () => ({ accounts: [ACCOUNT] }),
    getPinnedRecordedCourses: () => state.pins,
    getCoursePlaylists: () => playlists,
    setCoursePlaylists: (p: CoursePlaylist[]) => { playlists = p; },
  };
  const getCourseDetailOrIndex = vi.fn(async (id: string) => {
    if (id === '404') throw new YanhektLookupError('Course not found', 'not_found');
    if (id === '405') return detail(id, { title: '' }); // an earlier term's course the index lacks
    if (id === '300') return detail(id, { level: undefined, school_year: '2025-2026', semester: '2' });
    return detail(id);
  });
  const ctx = {
    configService,
    apiClient: { getCourseDetailOrIndex },
    playlistService: new PlaylistService(configService as never, {} as never, {} as never, { enabled: () => false } as never, () => {}),
    pinSyncService: {
      toggle: (owner: string, course: PinnedCourse) => {
        state.toggles++;
        const had = state.pins.some((p) => p.id === course.id);
        state.pins = had ? state.pins.filter((p) => p.id !== course.id) : [...state.pins, { ...course, owner }];
        return { pinned: !had };
      },
      remove: (_owner: string, key: string) => { state.pins = state.pins.filter((p) => p.id !== key); },
    },
    renderer: { request: async () => ({ signedIn: opts.signedIn ?? true }) },
    term: { info() {}, status() {}, endStatusLine() {}, out() {} },
    signal: new AbortController().signal,
  } as unknown as AppCommandContext;
  const run = async (command: AppCommand, positionals: string[], options: Record<string, string | true> = {}) => {
    const result = await command.serve({ program: 'autoslides', positionals, options, json: true }, ctx);
    expectMatchesSchema(command.dataSchema, result.data);
    return result.data as any;
  };
  return {
    state,
    getCourseDetailOrIndex,
    stored: () => playlists,
    pins: (...args: string[]) => run(appPinsCommand, args),
    playlists: (args: string[], options?: Record<string, string | true>) => run(appPlaylistsCommand, args, options),
  };
}

const idsOf = (data: { playlist: { courses: Array<{ id: string }> } }) => data.playlist.courses.map((c) => c.id);

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('autoslides pins', () => {
  it('adds each course once, and again changes nothing', async () => {
    const a = app();
    const first = await a.pins('add', '101', 'https://www.yanhekt.cn/course/102', '101');
    expect(first.items.map((i: any) => [i.id, i.level, i.changed])).toEqual([['101', '本科', true], ['102', '本科', true]]);
    const second = await a.pins('add', '101');
    expect(second.items[0].changed).toBe(false);
    expect(a.state.toggles).toBe(2);
    expect((await a.pins()).pins.map((p: any) => p.id)).toEqual(['101', '102']);
  });

  it('pins nothing when one id is wrong', async () => {
    const a = app();
    await expect(a.pins('add', '101', '404', '405')).rejects.toMatchObject({ code: 'not_found', message: expect.stringContaining('404, 405') });
    expect(a.state.pins).toEqual([]);
  });

  it('removes by id, a Yanhe 2.0-only pin included', async () => {
    const a = app();
    a.state.pins = [{ id: 'yanhe2:9001', yanhe2Id: '9001', title: '物理实验', owner: ACCOUNT.badge }, { id: '7', title: '别人的', owner: 'S0002' }];
    const data = await a.pins('remove', 'yanhe2:9001', '7');
    expect(data.items.map((i: any) => i.changed)).toEqual([true, false]);
    expect(a.state.pins.map((p) => p.id)).toEqual(['7']);
  });

  it('needs a sign-in, a known action and its arguments', async () => {
    await expect(app({ signedIn: false }).pins()).rejects.toMatchObject({ code: 'sign_in_required' });
    await expect(app().pins('101')).rejects.toMatchObject({ code: 'usage' });
    await expect(app().pins('add')).rejects.toMatchObject({ code: 'usage' });
    await expect(app().pins('list', '1')).rejects.toMatchObject({ code: 'usage' });
  });
});

describe('autoslides playlists', () => {
  it('previews without saving, then creates in the order given', async () => {
    const a = app();
    const plan = await a.playlists(['create', '数学专业', '103', '101', '300'], { 'dry-run': true });
    expect(plan).toMatchObject({ dry_run: true, playlist: { id: null, name: '数学专业' } });
    expect(plan.items.map((i: any) => i.level)).toEqual(['本科', '本科', null]);
    expect(a.stored()).toEqual([]);

    const made = await a.playlists(['create', '数学专业', '103', '101', '300']);
    expect(idsOf(made)).toEqual(['103', '101', '300']);
    expect(made.playlist.id).toMatch(/^[0-9a-z]{9}$/);
    expect(made.playlist.courses[2].term).toBe('2025-2026-2');
    expect((await a.playlists([])).playlists).toEqual([{ id: made.playlist.id, name: '数学专业', course_count: 3 }]);
    expect(a.state.pins).toEqual([]);
  });

  it('a repeated create is refused, before any lookup', async () => {
    const a = app();
    await a.playlists(['create', '数学专业', '101']);
    a.getCourseDetailOrIndex.mockClear();
    await expect(a.playlists(['create', ' 数学专业 ', '102'])).rejects.toMatchObject({ code: 'already_exists' });
    expect(a.getCourseDetailOrIndex).not.toHaveBeenCalled();
  });

  it('saves nothing when one id is wrong', async () => {
    const a = app();
    await expect(a.playlists(['create', '数学专业', '101', '404'])).rejects.toMatchObject({ code: 'not_found' });
    expect(a.stored()).toEqual([]);
  });

  it('adds, moves, removes, renames and deletes, by name or id', async () => {
    const a = app();
    const { playlist } = await a.playlists(['create', '数学专业', '101', '102']);
    const preview = await a.playlists(['add', '数学专业', '102', '103'], { 'dry-run': true });
    expect(idsOf(preview)).toEqual(['101', '102', '103']);
    expect(idsOf(await a.playlists(['show', playlist.id]))).toEqual(['101', '102']);
    const added = await a.playlists(['add', '数学专业', '102', '103']);
    expect(added.items.map((i: any) => i.changed)).toEqual([false, true]);
    expect(idsOf(await a.playlists(['move', playlist.id, '103'], { to: '1' }))).toEqual(['103', '101', '102']);
    const removed = await a.playlists(['remove', '数学专业', '101', '999']);
    expect(removed.items.map((i: any) => i.changed)).toEqual([true, false]);
    expect((await a.playlists(['rename', '数学专业', '数学'])).playlist.name).toBe('数学');
    await a.playlists(['delete', '数学']);
    expect((await a.playlists([])).playlists).toEqual([]);
  });

  it('refuses wrong arguments', async () => {
    const a = app();
    await a.playlists(['create', '数学', '101']);
    await a.playlists(['create', '物理']);
    for (const [args, options] of [
      [['数学'], {}],
      [['show'], {}],
      [['create'], {}],
      [['add', '数学'], {}],
      [['show', '数学', '专业'], {}],
      [['move', '数学', '101'], {}],
      [['move', '数学', '101'], { to: '0' }],
      [['show', '数学'], { to: '1' }],
      [['delete', '数学'], { 'dry-run': true }],
      [['create', 'x'.repeat(41)], {}],
    ] as Array<[string[], Record<string, string | true>]>) {
      await expect(a.playlists(args, options), args.join(' ')).rejects.toMatchObject({ code: 'usage' });
    }
    await expect(a.playlists(['rename', '数学', '物理'])).rejects.toMatchObject({ code: 'already_exists' });
    await expect(a.playlists(['show', '化学'])).rejects.toMatchObject({ code: 'not_found' });
    await expect(a.playlists(['move', '数学', '102'], { to: '1' })).rejects.toMatchObject({ code: 'not_found' });
  });
});
