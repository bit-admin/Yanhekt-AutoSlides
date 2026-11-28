import { describe, expect, it, vi } from 'vitest';
import { CourseCloudStore, type CourseCloudSend } from './courseCloudStore';

const title = (id: string) => `AS1|${id}||2025-2026-1|N${id}|Course ${id}`;

function fakeSend(notes: Array<{ id: number; title: string; note_group_id: number }>) {
  return async (method: string, path: string) => {
    if (method === 'GET' && path.startsWith('/v1/note/group/list')) return [{ id: 7, name: 'ASsubs' }, { id: 8, name: 'Mine' }];
    if (method === 'GET') return { data: notes, last_page: 1 };
    if (method === 'POST') return { id: 99 };
    return null;
  };
}
const asSend = (fn: (method: string, path: string) => Promise<unknown>) => vi.fn(fn) as unknown as CourseCloudSend;

describe('CourseCloudStore', () => {
  it('reads only AutoSlides notes in the group', async () => {
    const send = asSend(fakeSend([
      { id: 1, title: title('11'), note_group_id: 7 },
      { id: 2, title: 'my own note', note_group_id: 7 },
      { id: 3, title: title('33'), note_group_id: 8 },
    ]));
    const snapshot = await new CourseCloudStore(send).read('t', 'subscribed');
    expect(snapshot.groupId).toBe(7);
    expect(snapshot.notes.map((n) => n.id)).toEqual([1]);
  });

  it('keeps a note whose delete failed in the result', async () => {
    const base = fakeSend([{ id: 1, title: title('11'), note_group_id: 7 }]);
    const send = asSend(async (method, path) => {
      if (method === 'DELETE') throw new Error('nope');
      return base(method, path);
    });
    const store = new CourseCloudStore(send);
    const held = await store.reconcile('t', 'subscribed', [], await store.read('t', 'subscribed'));
    expect(held).toEqual(['11']);
  });
});

describe('CourseCloudStore walks', () => {
  it('reads both groups in one walk, shared by reads that start together', async () => {
    const send = asSend(async (method, path) => {
      if (path.startsWith('/v1/note/group/list')) return [{ id: 7, name: 'ASsubs' }, { id: 6, name: 'ASenrl' }];
      if (method === 'GET') return { data: [{ id: 1, title: title('11'), note_group_id: 7 }, { id: 2, title: title('22'), note_group_id: 6 }], last_page: 1 };
      return null;
    });
    const store = new CourseCloudStore(send);
    const [enrolled, subscribed] = await Promise.all([store.read('t', 'enrolled'), store.read('t', 'subscribed')]);
    expect(enrolled.notes.map((n) => n.id)).toEqual([2]);
    expect(subscribed.notes.map((n) => n.id)).toEqual([1]);
    expect(send).toHaveBeenCalledTimes(2);

    // A write makes the next read walk again.
    await store.reconcile('t', 'subscribed', [], subscribed);
    const before = (send as unknown as ReturnType<typeof vi.fn>).mock.calls.length;
    await store.read('t', 'enrolled');
    expect((send as unknown as ReturnType<typeof vi.fn>).mock.calls.length - before).toBe(2);
  });
});
