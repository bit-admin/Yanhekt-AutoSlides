import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { decodePlaylistNote } from '@common/coursePlaylists';
import type { CoursePlaylist, PinnedCourse } from '@common/types';
import type { PlaylistSyncBase } from '../configService';
import { CourseCloudStore } from '../courseCloud/courseCloudStore';
import { PlaylistNoteStore } from './playlistNoteStore';
import { PlaylistService } from './playlistService';

// Fabricated ids and names throughout.
const ME = 'S0001';
const course = (id: string, over: Partial<PinnedCourse> = {}): PinnedCourse => ({
  id, title: `课程${id}`, school_year: '2026-2027', semester: '1', ...over,
});

/** One Yanhekt account's notes, shared by every computer in a test. */
function account() {
  const groups: Array<{ id: number; name: string }> = [];
  const notes: Array<{ id: number; title: string; note_group_id: number }> = [];
  const state = { nextId: 1, writes: 0, failWrites: false, onList: null as (() => void) | null };
  const send = vi.fn(async ({ method, url, data, body, json }: Record<string, unknown> & { method: string; url: string }) => {
    const raw = json ?? data ?? body;
    const fields = (typeof raw === 'string' ? JSON.parse(raw) : raw ?? {}) as { id: number; name: string; title: string; note_group_id?: number };
    const ok = (value: unknown) => ({ status: 200, data: { code: 0, data: value } });
    if (method === 'GET') {
      if (url.includes('/group/list')) return ok(JSON.parse(JSON.stringify(groups)));
      const answer = ok({ data: JSON.parse(JSON.stringify(notes)), last_page: 1 });
      state.onList?.();
      return answer;
    }
    state.writes++;
    if (state.failWrites) return { status: 200, data: { code: 12101114, data: [] } };
    if (url.includes('/note/group')) {
      groups.push({ id: state.nextId++, name: fields.name });
      return ok([]);
    }
    if (method === 'POST') {
      const id = state.nextId++;
      notes.push({ id, title: '', note_group_id: 0 });
      return ok({ id });
    }
    const index = notes.findIndex((n) => n.id === fields.id);
    if (method === 'DELETE') notes.splice(index, 1);
    else Object.assign(notes[index], fields);
    return ok([]);
  });
  return { groups, notes, state, send };
}

function computer(server: ReturnType<typeof account>, opts: { sync?: boolean } = {}) {
  const w = { playlists: [] as CoursePlaylist[], base: null as PlaylistSyncBase | null, token: 'token' as string | null, sync: opts.sync ?? true };
  const config = {
    getCoursePlaylists: () => JSON.parse(JSON.stringify(w.playlists)),
    setCoursePlaylists: (p: CoursePlaylist[]) => { w.playlists = JSON.parse(JSON.stringify(p)); },
    getPlaylistSyncBase: () => w.base,
    setPlaylistSyncBase: (_badge: string, base: PlaylistSyncBase) => { w.base = JSON.parse(JSON.stringify(base)); },
    getAccountToken: () => w.token,
    getCourseCloudSync: () => w.sync,
  };
  const api = {
    getCourseDetailOrIndex: vi.fn(async () => ({ title: '补上的标题', professors: ['沈墨白'] })),
    getAvailableSemesters: vi.fn(async () => [{ schoolYear: 2026, semester: 1 }]),
    // The keyword matches digits too: a longer id comes back first. Course 3 is not listed.
    getCourseList: vi.fn(async (_token: string, { keyword }: { keyword: string }) => ({
      data: [`${keyword}0`, ...(keyword === '3' ? [] : [keyword])].map((id) => ({
        id: Number(id), name_zh: `列表${id}`, professors: ['周子衿'], classrooms: [{ name: `教室${id}` }], college_name: '数学与统计学院', participant_count: 12, school_year: '2026-2027', semester: '1',
      })),
    })),
  };
  const onChange = vi.fn();
  const svc = new PlaylistService(
    config as never, api as never, { isSignedIn: () => false } as never,
    new PlaylistNoteStore(config, { send } as never, new CourseCloudStore(config, { send } as never)), onChange,
  );
  function send(request: never) { return server.send(request); }
  // Syncs a minute apart: closer ones share a read of the notes.
  const sync = svc.sync.bind(svc);
  svc.sync = (owner) => { vi.setSystemTime(Date.now() + 61_000); return sync(owner); };
  const ids = (name?: string) =>
    svc.list(ME).find((p) => !name || p.name === name)?.courses.map((c) => c.id);
  return { w, svc, api, onChange, ids };
}

const make = (c: ReturnType<typeof computer>, name: string, ids: string[]): string => {
  const result = c.svc.create(ME, name, ids.map((id) => course(id)));
  if (!result.ok) throw new Error(result.reason);
  return result.playlist.id;
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** Two computers that both have the playlist `数学` = 1, 2, 3. */
async function pair() {
  const server = account();
  const a = computer(server);
  const b = computer(server);
  const id = make(a, '数学', ['1', '2', '3']);
  await a.svc.sync(ME);
  await b.svc.sync(ME);
  return { server, a, b, id };
}

describe('PlaylistService on one computer', () => {
  it('checks names, courses and ids', () => {
    const { svc } = computer(account());
    expect(svc.create('', '数学')).toEqual({ ok: false, reason: 'no_account' });
    expect(svc.create(ME, '  ')).toEqual({ ok: false, reason: 'name_empty' });
    expect(svc.create(ME, 'x'.repeat(41))).toEqual({ ok: false, reason: 'name_too_long' });
    expect(svc.create(ME, '数学', [course('1'), course('bad')])).toEqual({ ok: false, reason: 'invalid_course' });
    expect(svc.create(ME, '数学', Array.from({ length: 101 }, (_, i) => course(String(i + 1))))).toEqual({ ok: false, reason: 'too_many_courses' });
    expect(svc.rename(ME, 'nope', '数学')).toEqual({ ok: false, reason: 'not_found' });
    expect(svc.list(ME)).toEqual([]);
  });

  it('keeps order, adds a course once and moves by index', () => {
    const c = computer(account());
    const id = make(c, '数学', ['1', '2', '3', '2']);
    expect(c.ids()).toEqual(['1', '2', '3']);
    c.svc.addCourses(ME, id, [course('1'), course('4')]);
    expect(c.ids()).toEqual(['1', '2', '3', '4']);
    c.svc.moveCourse(ME, id, '4', 0);
    c.svc.moveCourse(ME, id, '1', 99);
    expect(c.ids()).toEqual(['4', '2', '3', '1']);
    c.svc.removeCourses(ME, id, ['2', 'unknown']);
    expect(c.ids()).toEqual(['4', '3', '1']);
  });

  it('keeps the order through many moves into one gap', () => {
    const c = computer(account());
    const id = make(c, '数学', ['1', '2', '3', '4']);
    for (let i = 0; i < 40; i++) c.svc.moveCourse(ME, id, c.ids()![3], 1);
    expect(new Set(c.ids()).size).toBe(4);
    expect(c.ids()![0]).toBe('1');
    c.svc.moveCourse(ME, id, '1', 2);
    expect(c.ids()![2]).toBe('1');
  });

  it('keeps accounts apart and stores no pin state', () => {
    const c = computer(account());
    c.svc.create(ME, '数学', [course('1', { owner: ME, yanhe2MissingAt: 5 })]);
    c.svc.create('S0002', '物理');
    expect(c.svc.list(ME).map((p) => p.name)).toEqual(['数学']);
    expect(c.w.playlists[0].courses[0]).not.toHaveProperty('yanhe2MissingAt');
    expect(c.w.playlists[0].courses[0]).not.toHaveProperty('owner');
  });

  it('with Course Sync off or signed out, stays here and sends nothing', async () => {
    const server = account();
    const c = computer(server, { sync: false });
    make(c, '数学', ['1']);
    await c.svc.sync(ME);
    c.w.sync = true;
    c.w.token = null;
    await c.svc.sync(ME);
    expect(server.send).not.toHaveBeenCalled();
    expect(c.ids()).toEqual(['1']);
  });
});

describe('PlaylistService between computers', () => {
  it('brings a playlist over in order, and then both are quiet', async () => {
    const { server, a, b } = await pair();
    expect(b.ids('数学')).toEqual(['1', '2', '3']);
    const writes = server.state.writes;
    await a.svc.sync(ME);
    await b.svc.sync(ME);
    expect(server.state.writes).toBe(writes);
  });

  it('merges different changes made on both', async () => {
    const { a, b, id } = await pair();
    a.svc.addCourses(ME, id, [course('4')]);
    a.svc.removeCourses(ME, id, ['1']);
    b.svc.moveCourse(ME, id, '3', 0);
    b.svc.rename(ME, id, '数学专业');
    await a.svc.sync(ME);
    await b.svc.sync(ME);
    await a.svc.sync(ME);
    expect(a.ids('数学专业')).toEqual(['3', '2', '4']);
    expect(b.ids('数学专业')).toEqual(['3', '2', '4']);
  });

  it('a move rewrites one note', async () => {
    const { server, a, id } = await pair();
    const writes = server.state.writes;
    a.svc.moveCourse(ME, id, '3', 0);
    await a.svc.sync(ME);
    expect(server.state.writes).toBe(writes + 1);
  });

  it('deleting the last playlist deletes it everywhere, and it does not come back', async () => {
    const { server, a, b, id } = await pair();
    a.svc.remove(ME, id);
    await a.svc.sync(ME);
    b.svc.addCourses(ME, id, [course('9')]);
    await b.svc.sync(ME);
    await a.svc.sync(ME);
    expect(a.svc.list(ME)).toEqual([]);
    expect(b.svc.list(ME)).toEqual([]);
    expect(server.notes.map((n) => decodePlaylistNote(n.title))).toEqual([{ kind: 'deleted', playlistId: id }]);
  });

  it('notes cleared on Yanhekt delete nothing and are written again', async () => {
    const { server, a, b } = await pair();
    server.notes.length = 0;
    server.groups.length = 0;
    await a.svc.sync(ME);
    await b.svc.sync(ME);
    expect(a.ids()).toEqual(['1', '2', '3']);
    expect(b.ids()).toEqual(['1', '2', '3']);
    expect(server.notes).toHaveLength(4);
  });

  it('only the playlist note missing: nothing is lost', async () => {
    const { server, a } = await pair();
    server.notes.splice(server.notes.findIndex((n) => n.title.startsWith('ASP1|L|')), 1);
    server.notes.splice(server.notes.findIndex((n) => n.title.startsWith('ASP1|C|')), 1);
    await a.svc.sync(ME);
    expect(a.ids()).toEqual(['1', '2', '3']);
    expect(server.notes).toHaveLength(4);
  });

  it('a failed write is sent again', async () => {
    const { server, a, b, id } = await pair();
    a.svc.removeCourses(ME, id, ['1']);
    a.svc.moveCourse(ME, id, '3', 0);
    server.state.failWrites = true;
    await a.svc.sync(ME);
    expect(a.ids()).toEqual(['3', '2']);
    server.state.failWrites = false;
    await a.svc.sync(ME);
    await b.svc.sync(ME);
    expect(b.ids()).toEqual(['3', '2']);
  });

  it('a change made while the notes are read is kept', async () => {
    const { server, a, b, id } = await pair();
    server.state.onList = () => { server.state.onList = null; a.svc.addCourses(ME, id, [course('7')]); };
    await a.svc.sync(ME);
    await b.svc.sync(ME);
    expect(a.ids()).toEqual(['1', '2', '3', '7']);
    expect(b.ids()).toEqual(['1', '2', '3', '7']);
  });

  it('a long playlist goes out over several runs', async () => {
    const server = account();
    const a = computer(server);
    const ids = Array.from({ length: 70 }, (_, i) => String(i + 1));
    make(a, '全部', ids);
    await a.svc.sync(ME);
    expect(server.notes).toHaveLength(30);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(server.notes).toHaveLength(71);
    const b = computer(server);
    await b.svc.sync(ME);
    expect(b.ids()).toEqual(ids);
  });

  it('joins a course both know by different ids', async () => {
    const { a, b, id } = await pair();
    a.svc.addCourses(ME, id, [course('yanhe2:900', { yanhe2Id: '900' })]);
    await a.svc.sync(ME);
    b.svc.addCourses(ME, id, [course('50', { yanhe2Id: '900' })]);
    await b.svc.sync(ME);
    await a.svc.sync(ME);
    expect(a.ids()).toEqual(['1', '2', '3', '50']);
    expect(b.ids()).toEqual(['1', '2', '3', '50']);
  });

  it('leaves the student\'s own notes in the group alone', async () => {
    const { server, a, id } = await pair();
    server.notes.push({ id: 999, title: '我自己的笔记', note_group_id: server.groups[0].id });
    a.svc.remove(ME, id);
    await a.svc.sync(ME);
    expect(server.notes.some((n) => n.id === 999)).toBe(true);
  });

  it('fills in thin courses for the playlist page, asks once, and sends nothing', async () => {
    const { server, b, id } = await pair();
    b.svc.addCourses(ME, id, [
      course('4', { school_year: '2025-2026', semester: '2' }),
      course('5', { school_year: '2025-2026', semester: '2', professors: ['沈墨白'] }),
      course('6', { professors: ['沈墨白'], classrooms: [{ name: '示例教室' }] }),
    ]);
    await b.svc.sync(ME);
    const writes = server.state.writes;
    await b.svc.fillDetails(ME, id);
    await b.svc.fillDetails(ME, id);

    // The current term on the list; not listed, or an earlier term's, by id. 5 and 6 lack nothing to be had.
    expect(b.api.getCourseList.mock.calls.map(([, q]) => q.keyword)).toEqual(['1', '2', '3']);
    expect(b.api.getCourseDetailOrIndex.mock.calls.map(([c]: unknown[]) => c)).toEqual(['3', '4']);
    const [first, , third] = b.svc.list(ME)[0].courses;
    expect(first).toMatchObject({ id: '1', title: '课程1', instructor: '周子衿', classrooms: [{ name: '教室1' }], participant_count: 12 });
    expect(third).toMatchObject({ id: '3', instructor: '沈墨白' });
    expect(b.ids()).toEqual(['1', '2', '3', '4', '5', '6']);

    await b.svc.sync(ME);
    expect(server.state.writes).toBe(writes);
  });

  it('fills in a title that did not fit its note', async () => {
    const server = account();
    const a = computer(server);
    a.svc.create(ME, '数学', [course('1', { title: '长'.repeat(70) })]);
    await a.svc.sync(ME);
    const b = computer(server);
    await b.svc.sync(ME);
    expect(b.svc.list(ME)[0].courses[0]).toMatchObject({ title: '列表1', professors: ['周子衿'] });
  });
});
