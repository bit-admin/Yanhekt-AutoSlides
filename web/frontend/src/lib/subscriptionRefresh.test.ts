import { describe, expect, it } from 'vitest';
import { courseCloudKey, type CloudCourse } from './courseCloud';
import type { TwinLookup } from './enrolledRefresh';
import { readSubscribedSync, type SubscribedCourse, type SubscribedSync } from './subscribedList';
import { refreshSubscriptions, type SubscriptionRefreshDeps, type SubscriptionSyncMode } from './subscriptionRefresh';

// Fabricated ids and names throughout.
const ME = 'S0001';
const NOW = { school_year: '2026-2027', semester: '1' };
const PAST = { school_year: '2025-2026', semester: '2' };

const row = (id: string, term = NOW, extra: Partial<SubscribedCourse> = {}): SubscribedCourse => ({
  id,
  title: `Course ${id}`,
  instructor: 'Dr. A',
  ...term,
  ...extra,
});

interface World {
  rows: SubscribedCourse[];
  sync: SubscribedSync;
  /** Yanhekt's subscription list (current term). */
  subscriptions: Set<string>;
  bookmarks: Set<string> | null;
  notes: CloudCourse[] | null;
  /** Yanhekt courses by id, for list rows and twin lookups. */
  yanhekt: Record<string, SubscribedCourse>;
  /** Registrar number of each aita course. */
  aitaCodes: Record<string, string>;
  calls: string[];
}

function world(partial: Partial<World> = {}): World {
  return {
    rows: [],
    sync: readSubscribedSync(null),
    subscriptions: new Set(),
    bookmarks: null,
    notes: null,
    yanhekt: {},
    aitaCodes: {},
    calls: [],
    ...partial,
  };
}

function deps(w: World): SubscriptionRefreshDeps {
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  return {
    fetchSubscriptions: async () => {
      w.calls.push('yanhekt:list');
      return [...w.subscriptions].map((id) => clone(w.yanhekt[id] ?? row(id)));
    },
    currentTerm: async () => '2026-2027-1',
    readNotes: w.notes
      ? async () => {
          w.calls.push('notes:read');
          return { groupId: 1, notes: (w.notes ?? []).map((course, i) => ({ id: i + 1, rawTitle: '', course })) };
        }
      : undefined,
    writeNotes: async (wanted) => {
      w.calls.push('notes:write');
      w.notes = wanted;
      return wanted.map(courseCloudKey);
    },
    fillDetail: async (r) => {
      w.calls.push(`detail:${r.id}`);
      Object.assign(r, { title: r.title || w.yanhekt[r.id]?.title || '', instructor: 'Filled' });
    },
    sendYanhekt: async (id, on) => {
      w.calls.push(`yanhekt${on ? '+' : '-'}${id}`);
      if (on) w.subscriptions.add(id);
      else w.subscriptions.delete(id);
      return true;
    },
    yanhe2: w.bookmarks
      ? {
          bookmarks: async () => {
            w.calls.push('aita:bookmarks');
            return { kind: 'ok', data: [...(w.bookmarks ?? [])].map((courseId) => ({ courseId, title: `Aita ${courseId}` })) };
          },
          setBookmark: async (id, on) => {
            w.calls.push(`aita${on ? '+' : '-'}${id}`);
            if (on) w.bookmarks?.add(id);
            else w.bookmarks?.delete(id);
            return true;
          },
          course: async (courseId) => {
            w.calls.push(`aita:detail:${courseId}`);
            return { kind: 'ok', data: { courseId, title: '', ...PAST_AITA, courseCode: w.aitaCodes[courseId] ?? '' } };
          },
          findTwin: async (number): Promise<TwinLookup> => {
            w.calls.push(`lookup:${number}`);
            const hit = Object.values(w.yanhekt).find((c) => c.number === number);
            return hit ? { kind: 'found', course: { ...hit, owner: ME } } : { kind: 'missing' };
          },
        }
      : undefined,
    readRows: () => clone(w.rows),
    writeRows: (rows) => {
      w.rows = clone(rows);
    },
    readSync: () => clone(w.sync),
    writeSync: (sync) => {
      w.sync = clone(sync);
    },
    now: () => Date.parse('2026-11-28T08:00:00Z'),
    filled: new Set(),
  };
}
const PAST_AITA = { schoolYear: '2025-2026', semester: '2' };

const run = (w: World, mode: SubscriptionSyncMode = 'full') => refreshSubscriptions(ME, mode, deps(w));
const ids = (w: World) => w.rows.map((r) => r.id).sort();
const sends = (w: World) => w.calls.filter((c) => /^(yanhekt|aita)[+-]/.test(c)).sort();

describe('refreshSubscriptions', () => {
  it('joins bookmarks through their Yanhekt twin and leaves a Yanhe 2.0-only one alone', async () => {
    const w = world({
      subscriptions: new Set(['101']),
      yanhekt: { '101': row('101', NOW, { number: 'N-101' }), '201': row('201', PAST, { number: 'N-201' }) },
      bookmarks: new Set(['9201', '9301', '9401']),
      aitaCodes: { '9201': 'N-201', '9301': 'N-LAB' },
      notes: [
        { yanhektId: '', yanhe2Id: '9401', ...PAST, number: '', title: '物理实验', noYanhekt: true },
      ],
    });
    const result = await run(w);
    expect(result).toEqual({ ok: true, again: false });
    // 9201's twin is 201 (an earlier term); 9301 has none on Yanhekt; 9401's note says so already.
    expect(ids(w)).toEqual(['101', '201']);
    expect(w.rows.find((r) => r.id === '201')?.yanhe2Id).toBe('9201');
    expect(w.calls.filter((c) => c.startsWith('lookup:'))).toEqual(['lookup:N-201', 'lookup:N-LAB']);
    // Nothing to send: 101 is current and on Yanhekt; 201 is an earlier term; the bookmarks stay.
    expect(sends(w)).toEqual([]);
    expect(w.sync.twins['9301']).toMatchObject({ yanhektId: null });
    expect(w.sync.base.yanhe2).toEqual(['9201']);
    expect(w.notes?.map((n) => `${n.yanhektId}/${n.yanhe2Id}`).sort()).toEqual(['/9401', '101/', '201/9201']);
    expect(w.sync.readAt).toBeGreaterThan(0);
  });

  it('keeps the twin ids and "no twin" marks the desktop app wrote in the notes', async () => {
    const w = world({
      subscriptions: new Set(['101', '102']),
      notes: [
        { yanhektId: '101', yanhe2Id: '9101', ...NOW, number: 'N-101', title: 'Course 101' },
        { yanhektId: '102', yanhe2Id: '', ...NOW, number: 'N-102', title: 'Course 102', noYanhe2: true },
      ],
    });
    await run(w);
    expect(w.notes).toEqual([
      expect.objectContaining({ yanhektId: '101', yanhe2Id: '9101', number: 'N-101' }),
      expect.objectContaining({ yanhektId: '102', yanhe2Id: '', noYanhe2: true }),
    ]);
  });

  it('a light sync sends only the changes made here, without reading either list', async () => {
    const w = world({
      rows: [row('102', NOW, { owner: ME })],
      subscriptions: new Set(['101']),
      bookmarks: new Set(['9101']),
      sync: readSubscribedSync({
        readAt: 1,
        base: { yanhekt: ['101'], yanhe2: ['9101'], cloud: null },
        twins: { '9101': { yanhektId: '101', checkedAt: 1 } },
      }),
    });
    await run(w, 'light');
    expect(w.calls).not.toContain('yanhekt:list');
    expect(w.calls).not.toContain('aita:bookmarks');
    // 101 was unsubscribed here: off on both sites; 102 subscribed here.
    expect(sends(w)).toEqual(['aita-9101', 'yanhekt+102', 'yanhekt-101']);
    expect(ids(w)).toEqual(['102']);
    expect(w.sync.base).toMatchObject({ yanhekt: ['102'], yanhe2: [] });
  });

  it('a bookmark removed on the aita website unsubscribes its twin on Yanhekt', async () => {
    const w = world({
      rows: [row('101', NOW, { yanhe2Id: '9101', owner: ME })],
      subscriptions: new Set(['101']),
      bookmarks: new Set(),
      sync: readSubscribedSync({ readAt: 1, base: { yanhekt: ['101'], yanhe2: ['9101'], cloud: null }, twins: {} }),
    });
    await run(w);
    expect(ids(w)).toEqual([]);
    expect(sends(w)).toEqual(['yanhekt-101']);
  });

  it('a bookmark joined later counts as added, not as removed here', async () => {
    const w = world({
      bookmarks: new Set(['9201']),
      yanhekt: { '201': row('201', PAST, { number: 'N-201' }) },
      aitaCodes: { '9201': 'N-201' },
      // Seen before without an answer: not in the Yanhe 2.0 base.
      sync: readSubscribedSync({ readAt: 1, base: { yanhekt: [], yanhe2: [], cloud: null }, twins: {} }),
    });
    await run(w);
    expect(ids(w)).toEqual(['201']);
    expect(sends(w)).toEqual([]);
  });

  it('does not write the notes or the read time when Yanhekt could not be read', async () => {
    const w = world({ rows: [row('101', NOW, { owner: ME })], notes: [] });
    const d = deps(w);
    d.fetchSubscriptions = async () => null;
    const result = await refreshSubscriptions(ME, 'full', d);
    expect(result.ok).toBe(false);
    expect(ids(w)).toEqual(['101']);
    expect(w.calls).not.toContain('notes:write');
    expect(w.sync.readAt).toBe(0);
  });

  it('keeps a subscription made while it was reading, and asks for another sync', async () => {
    const w = world({ subscriptions: new Set(['101']) });
    const d = deps(w);
    const fetch = d.fetchSubscriptions;
    d.fetchSubscriptions = async () => {
      w.rows.push(row('555', NOW, { owner: ME }));
      return fetch();
    };
    const result = await refreshSubscriptions(ME, 'full', d);
    expect(ids(w)).toEqual(['101', '555']);
    expect(result.again).toBe(true);
    expect(sends(w)).toEqual([]);
  });
});
