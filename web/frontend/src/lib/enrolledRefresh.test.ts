import { describe, expect, it } from 'vitest';
import type { CloudCourse } from './courseCloud';
import { readEnrolledSync, type EnrolledCourse, type EnrolledSync } from './enrolledList';
import { refreshEnrolled, type EnrolledRefreshDeps, type TwinLookup } from './enrolledRefresh';
import type { Yanhe2Course } from './yanhe2Courses';

// Fabricated ids and names throughout.
const ME = 'S0001';
const DAY = 24 * 60 * 60 * 1000;
const NOW = { school_year: '2026-2027', semester: '1' };
const SPRING = { school_year: '2025-2026', semester: '2' };

const row = (id: string, term: { school_year: string; semester: string }, extra: Partial<EnrolledCourse> = {}): EnrolledCourse => ({
  id,
  title: `Course ${id}`,
  instructor: 'Dr. A',
  ...term,
  owner: ME,
  ...extra,
});
const aita = (courseId: string, courseCode: string, schoolYear = '2025-2026', semester = '2'): Yanhe2Course => ({
  courseId,
  title: `Aita ${courseId}`,
  schoolYear,
  semester,
  courseCode,
});

interface World {
  rows: EnrolledCourse[];
  sync: EnrolledSync;
  current: EnrolledCourse[] | null;
  term: string;
  notes: CloudCourse[] | null;
  mine: Yanhe2Course[] | null;
  /** Yanhekt courses by registrar number, for twin lookups. */
  yanhekt: Record<string, EnrolledCourse>;
  details: Record<string, string>;
  failing: Set<string>;
  now: number;
  calls: string[];
}

function world(partial: Partial<World> = {}): World {
  return {
    rows: [],
    sync: readEnrolledSync(null),
    current: [],
    term: '2026-2027-1',
    notes: null,
    mine: null,
    yanhekt: {},
    details: {},
    failing: new Set(),
    now: Date.parse('2026-11-28T08:00:00Z'),
    calls: [],
    ...partial,
  };
}

function deps(w: World): EnrolledRefreshDeps {
  return {
    fetchCurrent: async () => {
      w.calls.push('yanhekt:enrolled');
      return w.current && w.current.map((c) => ({ ...c }));
    },
    currentTerm: async () => w.term,
    readNotes: w.notes
      ? async () => {
          w.calls.push('notes:read');
          return { groupId: 1, notes: (w.notes ?? []).map((course, i) => ({ id: i + 1, rawTitle: '', course })) };
        }
      : undefined,
    writeNotes: async (wanted) => {
      w.calls.push('notes:write');
      w.notes = wanted;
    },
    fillDetail: async (r) => {
      w.calls.push(`detail:${r.id}`);
      r.instructor = 'Filled';
    },
    yanhe2: w.mine
      ? {
          myCourses: async () => {
            w.calls.push('aita:mine');
            return { kind: 'ok', data: w.mine ?? [] };
          },
          course: async (courseId) => {
            w.calls.push(`aita:detail:${courseId}`);
            const course = (w.mine ?? []).find((c) => c.courseId === courseId) as Yanhe2Course;
            return { kind: 'ok', data: { ...course, courseCode: w.details[courseId] ?? '' } };
          },
          findTwin: async (number): Promise<TwinLookup> => {
            w.calls.push(`lookup:${number}`);
            if (w.failing.has(number)) return { kind: 'unknown' };
            const hit = w.yanhekt[number];
            return hit ? { kind: 'found', course: hit } : { kind: 'missing' };
          },
        }
      : undefined,
    readRows: () => JSON.parse(JSON.stringify(w.rows)),
    writeRows: (rows) => {
      w.rows = JSON.parse(JSON.stringify(rows));
    },
    readSync: () => JSON.parse(JSON.stringify(w.sync)),
    writeSync: (sync) => {
      w.sync = JSON.parse(JSON.stringify(sync));
    },
    now: () => w.now,
    filled: new Set(),
  };
}

async function refresh(w: World) {
  const result = await refreshEnrolled(ME, deps(w));
  await result.done;
  return result;
}
const ids = (w: World) => w.rows.map((c) => c.id);
const lookups = (w: World) => w.calls.filter((c) => c.startsWith('lookup:') || c.startsWith('aita:detail'));

describe('refreshEnrolled', () => {
  it('fills earlier terms from My Courses, joins the current term by number, and leaves out courses Yanhekt lacks', async () => {
    const w = world({
      current: [row('101', NOW, { number: 'N-101' })],
      mine: [aita('9101', 'N-101', '2026-2027', '1'), aita('9201', 'N-201'), aita('9202', 'N-LAB'), aita('9301', '')],
      yanhekt: { 'N-201': row('201', SPRING), 'N-301': row('301', SPRING) },
      details: { '9301': 'N-301' },
    });
    expect((await refresh(w)).ok).toBe(true);
    expect(ids(w)).toEqual(['101', '201', '301']);
    expect(lookups(w)).toEqual(['lookup:N-201', 'lookup:N-LAB', 'aita:detail:9301', 'lookup:N-301']);
    expect(w.sync.twins).toMatchObject({ '9101': { yanhektId: '101' }, '9201': { yanhektId: '201' }, '9202': { yanhektId: null } });
    expect(w.rows.find((c) => c.id === '201')?.yanhe2Id).toBe('9201');
    expect(w.sync.aitaReadTerm).toBe('2026-2027-1');
  });

  it('reads My Courses again only for a new term or after a month', async () => {
    const w = world({ mine: [aita('9201', 'N-201')], yanhekt: { 'N-201': row('201', SPRING) } });
    await refresh(w);
    w.calls = [];
    w.now += 20 * DAY;
    await refresh(w);
    expect(w.calls).toEqual(['yanhekt:enrolled']);

    w.term = '2026-2027-2';
    w.calls = [];
    await refresh(w);
    expect(w.calls).toEqual(['yanhekt:enrolled', 'aita:mine']);

    w.calls = [];
    w.now += 31 * DAY;
    await refresh(w);
    expect(w.calls).toEqual(['yanhekt:enrolled', 'aita:mine']);
    expect(ids(w)).toEqual(['201']);
  });

  it('takes twins from the notes, so nothing is looked up', async () => {
    const w = world({
      mine: [aita('9201', 'N-201'), aita('9202', 'N-LAB')],
      notes: [
        { yanhektId: '201', yanhe2Id: '9201', ...SPRING, number: 'N-201', title: '实变函数' },
        { yanhektId: '', yanhe2Id: '9202', ...SPRING, number: 'N-LAB', title: '物理实验' },
      ],
    });
    await refresh(w);
    expect(ids(w)).toEqual(['201']);
    expect(lookups(w)).toEqual([]);
    expect(w.sync.twins).toMatchObject({ '9201': { yanhektId: '201' }, '9202': { yanhektId: null } });
  });

  it('writes what it found to the notes, a course with no twin by its Yanhe 2.0 id, from one read', async () => {
    const w = world({
      mine: [aita('9201', 'N-201'), aita('9202', 'N-LAB')],
      yanhekt: { 'N-201': row('201', SPRING) },
      notes: [],
    });
    await refresh(w);
    expect(w.notes?.map((n) => `${n.yanhektId}/${n.yanhe2Id}`).sort()).toEqual(['/9202', '201/9201']);
    expect(w.calls.filter((c) => c.startsWith('notes:'))).toEqual(['notes:read', 'notes:write']);
  });

  it('does not write the notes when Yanhekt could not be read', async () => {
    const w = world({ current: null, notes: [], rows: [row('101', NOW)] });
    const result = await refresh(w);
    expect(result.ok).toBe(false);
    expect(ids(w)).toEqual(['101']);
    expect(w.calls).not.toContain('notes:write');
  });

  it('a lookup without an answer is not recorded, and My Courses is read again next time', async () => {
    const w = world({ mine: [aita('9201', 'N-201')], yanhekt: { 'N-201': row('201', SPRING) }, failing: new Set(['N-201']) });
    await refresh(w);
    expect(ids(w)).toEqual([]);
    expect(w.sync.twins['9201']).toBeUndefined();
    expect(w.sync.aitaReadAt).toBe(0);
    w.failing.clear();
    await refresh(w);
    expect(ids(w)).toEqual(['201']);
  });

  it('keeps earlier terms that My Courses does not list', async () => {
    const w = world({ rows: [row('201', SPRING)], mine: [] });
    await refresh(w);
    expect(w.calls).toContain('aita:mine');
    expect(ids(w)).toEqual(['201']);
  });

  it('fills an earlier-term row the notes hold by title only, once', async () => {
    const w = world({ notes: [{ yanhektId: '201', yanhe2Id: '', ...SPRING, number: '', title: '实变函数' }] });
    const d = deps(w);
    await (await refreshEnrolled(ME, d)).done;
    expect(w.calls).toContain('detail:201');
    expect(w.rows[0].instructor).toBe('Filled');
    w.calls = [];
    await (await refreshEnrolled(ME, d)).done;
    expect(w.calls).not.toContain('detail:201');
  });
});
