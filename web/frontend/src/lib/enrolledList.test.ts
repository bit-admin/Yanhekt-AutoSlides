import { describe, expect, it } from 'vitest';
import { composeEnrolled, orderEnrolled, replaceOwnRows, termOf, type EnrolledCourse } from './enrolledList';

const row = (id: string, year: string, semester: string, extra: Partial<EnrolledCourse> = {}): EnrolledCourse => ({
  id,
  title: `Course ${id}`,
  school_year: year,
  semester,
  owner: 'u1',
  ...extra,
});
const ids = (courses: EnrolledCourse[]) => courses.map((c) => c.id);

describe('termOf', () => {
  it('reads a start year or a full school year', () => {
    expect(termOf({ school_year: '2026', semester: '1' })).toBe('2026-2027-1');
    expect(termOf({ school_year: '2025-2026', semester: '2' })).toBe('2025-2026-2');
  });
  it('is empty when the term is not known', () => {
    expect(termOf({ school_year: '', semester: '1' })).toBe('');
    expect(termOf({ school_year: '2026', semester: '3' })).toBe('');
  });
});

describe('orderEnrolled', () => {
  it('puts the newest term first, keeps the order within a term, and drops repeats', () => {
    const list = [row('a', '2025', '1'), row('b', '2026', '1'), row('c', '2025', '1'), row('b', '2026', '1')];
    expect(ids(orderEnrolled(list))).toEqual(['b', 'a', 'c']);
  });
});

describe('composeEnrolled', () => {
  const term = '2026-2027-1';

  it("replaces the current term with Yanhekt's list and keeps earlier terms", () => {
    const stored = [row('dropped', '2026', '1'), row('old', '2025', '2')];
    const result = composeEnrolled({ current: [row('now', '2026', '1')], currentTerm: term, stored, fromCloud: [] });
    expect(ids(result)).toEqual(['now', 'old']);
  });

  it('adds earlier terms from the notes, and the stored row wins over a note', () => {
    const stored = [row('old', '2025', '2', { instructor: 'Dr. A' })];
    const fromCloud = [row('old', '2025', '2'), row('older', '2024', '1'), row('now-note', '2026', '1')];
    const result = composeEnrolled({ current: [row('now', '2026', '1')], currentTerm: term, stored, fromCloud });
    expect(ids(result)).toEqual(['now', 'old', 'older']);
    expect(result[1].instructor).toBe('Dr. A');
  });

  it('keeps the stored current term when Yanhekt could not be read', () => {
    const stored = [row('now', '2026', '1'), row('old', '2025', '2')];
    const result = composeEnrolled({ current: null, currentTerm: term, stored, fromCloud: [] });
    expect(ids(result)).toEqual(['now', 'old']);
  });

  it('keeps every stored row when neither the list nor the term could be read', () => {
    const stored = [row('now', '2026', '1'), row('old', '2025', '2')];
    expect(ids(composeEnrolled({ current: null, currentTerm: null, stored, fromCloud: [] }))).toEqual(['now', 'old']);
  });

  it("takes the newest term on Yanhekt's list when the current term is not known", () => {
    const stored = [row('dropped', '2026', '1'), row('old', '2025', '2')];
    const result = composeEnrolled({ current: [row('now', '2026', '1')], currentTerm: null, stored, fromCloud: [] });
    expect(ids(result)).toEqual(['now', 'old']);
  });
});

describe('replaceOwnRows', () => {
  it("replaces only the owner's rows", () => {
    const all = [row('a', '2026', '1'), { ...row('x', '2026', '1'), owner: 'u2' }];
    const next = replaceOwnRows(all, 'u1', [row('b', '2026', '1')]);
    expect(next?.map((c) => `${c.owner}:${c.id}`)).toEqual(['u1:b', 'u2:x']);
  });

  it('is null when nothing changed', () => {
    const all = [row('a', '2026', '1'), { ...row('x', '2026', '1'), owner: 'u2' }];
    expect(replaceOwnRows(all, 'u1', [row('a', '2026', '1')])).toBeNull();
  });
});
