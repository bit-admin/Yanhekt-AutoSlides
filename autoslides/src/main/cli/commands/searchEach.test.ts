import { describe, expect, it, vi } from 'vitest';
vi.mock('@main/infra/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }));

import type { SemesterOption } from '@common/apiTypes';
import { parseArgs } from '../args';
import { expectMatchesSchema } from '../dataSchemas.testkit';
import { SEARCH_SCHEMA } from '../dataSchemas';
import { CliError } from '../errors';
import { SEARCH_OPTIONS, searchCourses, type SearchDeps } from './search';

const current = { id: 900, schoolYear: 2026, semester: 1, label: '2026-2027 第一学期', labelEn: '2026 Fall' } as unknown as SemesterOption;
const EARLIER = '2025-2026-2';

/** Yanhekt has 70101 (both keywords) and 70102; the index has 70201 last term. */
function setup(over: { search?: ReturnType<typeof vi.fn>; list?: ReturnType<typeof vi.fn> } = {}) {
  const list = over.list ?? vi.fn(async (_token: string, { keyword }: { keyword: string }) => ({
    current_page: 1, last_page: 1, total: keyword === '代数' ? 80 : 1,
    data: [
      { id: 70101, name_zh: '高等代数', professors: ['张三'], college_name: '数学学院', school_year: '2026-2027', semester: '1', participant_count: 30 },
      ...(keyword === '代数' ? [{ id: 70102, name_zh: '线性代数', professors: [], college_name: '', school_year: '2026-2027', semester: '1' }] : []),
    ],
  }));
  const search = over.search ?? vi.fn(async (term: string) => ({
    ok: true, source: 'local', page: 1, lastPage: 1, total: 1, courses: [{ id: '70201', name: '抽象代数', teachers: ['李四'], term }],
  }));
  const sleeps: number[] = [];
  const deps = {
    apiClient: { getAvailableSemesters: async () => [current], getCourseList: list },
    courseLookup: { searchSource: async (term: string) => (term === EARLIER ? 'local' : 'yanhekt'), search },
    token: 't', indexToken: vi.fn(() => 't'), signInRefused: () => new CliError('sign_in_required', 'no'),
    notice: vi.fn(), status: vi.fn(), endStatusLine: vi.fn(), nextStep: 'next',
    sleep: vi.fn(async (ms: number) => { sleeps.push(ms); }),
  } as unknown as SearchDeps;
  const run = (...args: string[]) => {
    const parsed = parseArgs(args, SEARCH_OPTIONS);
    if (!parsed.ok) throw new Error(parsed.message);
    return searchCourses({ program: 'autoslides', json: true, ...parsed.parsed }, deps);
  };
  return { deps, list, search, sleeps, run };
}

type Data = {
  searches: { keyword: string; term: string; total: number; returned: number }[];
  failed: { keyword: string; term: string; code: string; message: string }[];
  terms: { term: string; courses: { id: string; matched: string[] }[] }[];
};

describe('search --each', () => {
  it('searches every keyword in every term, and lists a course once with what found it', async () => {
    const { run, sleeps } = setup();
    const result = await run('--each', '代数', '高等', '代数', '--term', '2026-2027-1', '--term', EARLIER);
    const data = result.data as Data;
    expectMatchesSchema(SEARCH_SCHEMA, data);
    expect(result.error).toBeUndefined();
    expect(data.searches.map((s) => [s.keyword, s.term, s.total, s.returned])).toEqual([
      ['代数', '2026-2027-1', 80, 2], ['高等', '2026-2027-1', 1, 1], ['代数', EARLIER, 1, 1], ['高等', EARLIER, 1, 1],
    ]);
    expect(data.terms).toEqual([
      { term: '2026-2027-1', courses: [
        { id: '70101', title: '高等代数', professors: ['张三'], college: '数学学院', participants: 30, matched: ['代数', '高等'] },
        { id: '70102', title: '线性代数', professors: [], matched: ['代数'] },
      ] },
      { term: EARLIER, courses: [{ id: '70201', title: '抽象代数', professors: ['李四'], matched: ['代数', '高等'] }] },
    ]);
    // Yanhekt gets a pause after each search; the copy on this computer needs none.
    expect(sleeps).toEqual([0, 1000, 1000, 0]);
  });

  it('keeps what was found when a term is limited, and sends nothing more there', async () => {
    const search = vi.fn(async () => ({ ok: false, reason: 'online-failed', code: 'rate-limited', retryAfterSeconds: 30 }));
    const { run } = setup({ search });
    const result = await run('--each', 'a', 'b', 'c', `--term=2026-2027-1,${EARLIER}`);
    const data = result.data as Data;
    expect(search).toHaveBeenCalledTimes(1);
    expect(result.error).toMatchObject({ code: 'rate_limited' });
    expect(data.searches).toHaveLength(3);
    expect(data.failed.map((f) => f.code)).toEqual(['rate_limited', 'rate_limited', 'rate_limited']);
    expect(data.failed[2].message).toMatch(/^not searched/);
    expectMatchesSchema(SEARCH_SCHEMA, data);
  });

  it('gives up on a term after two failures in a row, and throws when nothing worked', async () => {
    const list = vi.fn(async () => { throw new CliError('network', 'down'); });
    const { run, deps } = setup({ list });
    await expect(run('--each', 'a', 'b', 'c')).rejects.toMatchObject({ code: 'network' });
    expect(list).toHaveBeenCalledTimes(2);
    expect(deps.endStatusLine).toHaveBeenCalled();
  });

  it('stops at once when the run is interrupted', async () => {
    const { run, deps, list } = setup();
    vi.mocked(deps.sleep).mockRejectedValue(new CliError('interrupted', 'stopped'));
    await expect(run('--each', 'a', 'b')).rejects.toMatchObject({ code: 'interrupted' });
    expect(list).not.toHaveBeenCalled();
  });

  it('refuses a wrong command line before any search', async () => {
    const { run, list } = setup();
    for (const args of [
      ['--each', 'a', '--page', '2'],
      ['--each', 'a', '--term', 'nonsense'],
      ['--each', ' '],
      ['--each', ...Array.from({ length: 61 }, (_, i) => `k${i}`)],
      ['a', '--term', '2026-2027-1', '--term', EARLIER],
    ]) await expect(run(...args), args.join(' ').slice(0, 40)).rejects.toMatchObject({ code: 'usage' });
    expect(list).not.toHaveBeenCalled();
  });

  it('leaves the plain search as it was', async () => {
    const { run, list } = setup();
    const { data } = await run('高等', '代数');
    expectMatchesSchema(SEARCH_SCHEMA, data);
    expect(data).toMatchObject({ keyword: '高等 代数', term: '2026-2027-1', source: 'yanhekt', page: 1 });
    expect(list).toHaveBeenCalledWith('t', { keyword: '高等 代数', semesters: [], page: 1, pageSize: 20 });
  });
});
