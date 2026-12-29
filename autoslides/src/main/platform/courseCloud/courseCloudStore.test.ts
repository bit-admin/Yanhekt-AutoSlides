import { describe, expect, it, vi } from 'vitest';

vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }));

import { encodeCourseTitle, type CloudCourse } from '@common/courseCloud';
import { CourseCloudStore } from './courseCloudStore';

// Fabricated ids and names.
const c = (id: string): CloudCourse => ({ yanhektId: id, yanhe2Id: '', school_year: '2025', semester: '1', number: '', title: '课程' });

function server(opts: { failDelete?: boolean; lastPage?: number } = {}) {
  const groups = [{ id: 9, name: 'ASsubs' }];
  const notes = [
    { id: 1, title: encodeCourseTitle(c('10')) as string, note_group_id: 9 },
    { id: 2, title: '我自己的笔记', note_group_id: 9 },
    { id: 3, title: encodeCourseTitle(c('30')) as string, note_group_id: 5 },
  ];
  const send = vi.fn(async ({ method, url }: { method: string; url: string }) => {
    const ok = (data: unknown) => ({ status: 200, data: { code: 0, data } });
    if (url.includes('/group/list')) return ok(groups);
    if (url.includes('/note/list')) return ok({ data: notes, last_page: opts.lastPage ?? 1 });
    if (method === 'DELETE' && opts.failDelete) return { status: 200, data: { code: 12101114, data: [] } };
    return ok({ id: 50 });
  });
  return new CourseCloudStore({ getCourseCloudSync: () => true }, { send } as never);
}

describe('CourseCloudStore', () => {
  it('reads only its own notes in its own group', async () => {
    const snapshot = await server().read('t', 'subscribed');
    expect(snapshot.notes.map((n) => n.id)).toEqual([1]);
  });
  it('refuses a list it cannot read whole', async () => {
    await expect(server({ lastPage: 21 }).read('t', 'subscribed')).rejects.toThrow();
  });
  it('still counts a note whose delete failed', async () => {
    expect(await server({ failDelete: true }).reconcile('t', 'subscribed', [])).toEqual(['10']);
  });
  it('drops a note once it is deleted', async () => {
    expect(await server().reconcile('t', 'subscribed', [])).toEqual([]);
  });
});

describe('CourseCloudStore walks', () => {
  function counting() {
    const groups = [{ id: 9, name: 'ASsubs' }, { id: 8, name: 'ASenrl' }];
    const notes = [
      { id: 1, title: encodeCourseTitle(c('10')) as string, note_group_id: 9 },
      { id: 2, title: encodeCourseTitle(c('20')) as string, note_group_id: 8 },
    ];
    const calls: string[] = [];
    const send = vi.fn(async ({ method, url }: { method: string; url: string }) => {
      calls.push(`${method} ${url.replace(/\?.*/, '')}`);
      const ok = (data: unknown) => ({ status: 200, data: { code: 0, data } });
      if (url.includes('/group/list')) return ok(groups);
      if (url.includes('/note/list')) return ok({ data: notes, last_page: 1 });
      return ok({ id: 50 });
    });
    return { store: new CourseCloudStore({ getCourseCloudSync: () => true }, { send } as never), calls };
  }

  it('reads both groups in one walk, shared by reads that start together', async () => {
    const { store, calls } = counting();
    const [enrolled, subscribed] = await Promise.all([store.read('t', 'enrolled'), store.read('t', 'subscribed')]);
    expect(enrolled.notes.map((n) => n.id)).toEqual([2]);
    expect(subscribed.notes.map((n) => n.id)).toEqual([1]);
    expect(calls.filter((x) => x.startsWith('GET'))).toHaveLength(2);
  });

  it('a write makes the next read walk again', async () => {
    const { store, calls } = counting();
    const snapshot = await store.read('t', 'subscribed');
    await store.reconcile('t', 'subscribed', [], snapshot);
    calls.length = 0;
    await store.read('t', 'enrolled');
    expect(calls).toEqual(['GET https://cbiz.yanhekt.cn/v1/note/group/list', 'GET https://cbiz.yanhekt.cn/v1/note/list']);
  });

  it('reads the playlists in the same walk, and again after they are written', async () => {
    const calls: string[] = [];
    const send = vi.fn(async ({ url }: { url: string }) => {
      calls.push(url);
      const ok = (data: unknown) => ({ status: 200, data: { code: 0, data } });
      if (url.includes('/group/list')) return ok([{ id: 9, name: 'ASsubs' }, { id: 7, name: 'ASplay' }]);
      return ok({ data: [
        { id: 1, title: encodeCourseTitle(c('10')) as string, note_group_id: 9 },
        { id: 2, title: 'ASP1|L|abc123|数学', note_group_id: 7 },
        { id: 3, title: '我自己的笔记', note_group_id: 7 },
      ], last_page: 1 });
    });
    const store = new CourseCloudStore({ getCourseCloudSync: () => true }, { send } as never);
    const [subscribed, all] = await Promise.all([store.read('t', 'subscribed'), store.readAll('t')]);
    expect(subscribed.notes.map((n) => n.id)).toEqual([1]);
    expect(all.playlists).toEqual({ groupId: 7, notes: [{ id: 2, title: 'ASP1|L|abc123|数学' }] });
    expect(calls).toHaveLength(2);
    store.forget('t');
    await store.readAll('t');
    expect(calls).toHaveLength(4);
  });
});
