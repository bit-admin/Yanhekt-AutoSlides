// `yhdl search <keyword>`: find courses. Anonymous, except the online Index.
//
// The current term is searched where Settings → General → Search says
// (Yanhekt's own search by default; its keyword also takes a numeric course
// id, so `search 70101` finds that one course). Earlier terms, back to
// 2023-2024-1, come from the course index: the copy on this computer, then the
// AutoSlides Index online (or online only). The online Index wants a Yanhekt
// token as a Bearer, so `yhdl search` reads one (--token, --account,
// YANHEKT_TOKEN, the app's account) only when it goes there; every other path
// stays anonymous. `autoslides search` runs as the app's signed-in account. A run reads the setting; it never changes it, and
// never downloads index updates.
import { ACCOUNT_BLOCKED_TEXT } from '@common/accountBlocked';
import type { CourseData, SemesterOption } from '@common/apiTypes';
import type { CourseIndexRow } from '@common/courseIndexTypes';
import { isEarlierTermOption, termKeyOfOption, termOptionsBackFrom } from '@common/termOptions';
import type { ApiClient } from '@main/platform/apiClient';
import type { CourseLookup } from '@main/platform/courseIndex/courseLookup';
import { intOption, type OptionSpec } from '../args';
import { announceCredentials, readCredentials } from '../auth';
import { TOKEN_ENV } from '../credentials';
import { toCliError } from '../classifyError';
import { CliError } from '../errors';
import { englishTitle, table } from '../format';
import { matchTerm, termKey } from '../terms';
import { endStatusLine, info, status } from '../terminal';
import type { CliCommand, CliContext, CommandInput, CommandResult } from '../types';
import { SEARCH_SCHEMA } from '../dataSchemas';

const ANONYMOUS = '';
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;

/** One course in `search`'s data (see SEARCH_DATA). */
export interface CliCourseRow {
  id: string;
  title: string;
  title_en: string | null;
  professors: string[];
  college: string | null;
  term: string | null;
  classrooms: string[];
  participants: number | null;
}

export function courseRowJson(c: CourseData): CliCourseRow {
  return {
    id: String(c.id),
    title: c.name_zh,
    title_en: englishTitle(c.name_en),
    professors: c.professors ?? [],
    college: c.college_name || null,
    term: termKey(c.school_year, c.semester) || null,
    classrooms: (c.classrooms ?? []).map((r) => r.name),
    participants: c.participant_count ?? null,
  };
}

/** A course index row in the same shape; the index has no English name, college, rooms or headcount. */
function indexRowJson(row: CourseIndexRow, term: string): CliCourseRow {
  return {
    id: row.id,
    title: row.name,
    title_en: null,
    professors: [...row.teachers],
    college: null,
    term: row.term ?? term,
    classrooms: [],
    participants: null,
  };
}

/** The terms `--term` takes: the current one and every earlier term back to 2023-2024-1. */
export async function cliTermOptions(apiClient: ApiClient): Promise<SemesterOption[]> {
  // No current term (Yanhekt did not answer and none was saved): a plain search
  // still runs on Yanhekt; only --term needs the list.
  const [current] = await apiClient.getAvailableSemesters().catch(() => [] as SemesterOption[]);
  return current ? termOptionsBackFrom(current) : [];
}

export interface SearchDeps {
  apiClient: ApiClient;
  courseLookup: CourseLookup;
  /** Empty for an anonymous search. */
  token: string;
  /** The token for the online Index, asked for only when the search goes there. Throws a CliError when there is none. */
  indexToken: () => string;
  /** The error for a sign-in the online Index refused (each program has its own code and wording). */
  signInRefused: () => CliError;
  notice: (text: string) => void;
  /** Progress of `--each`, on one line that is replaced. */
  status: (text: string) => void;
  endStatusLine: () => void;
  /** Wait between the searches of `--each`; throws when the run was stopped. */
  sleep: (ms: number) => Promise<void>;
  /** The hint under the table: how to go on from a course id. */
  nextStep: string;
}

/** One page of one keyword's courses in one term (`search`'s data; see SEARCH_DATA). */
interface SearchPage {
  keyword: string;
  term: string | null;
  source: 'yanhekt' | 'local' | 'online';
  page: number;
  last_page: number;
  total: number;
  courses: CliCourseRow[];
}

/** A term to search. `named`: the user gave it; otherwise it is the current one, null when unknown. */
interface PickedTerm {
  picked: SemesterOption | null;
  named: boolean;
}

/** The terms of `--term`, or the current one: Yanhekt's own search covers only that. */
async function pickTerms(input: CommandInput, deps: SearchDeps): Promise<PickedTerm[]> {
  const options = await cliTermOptions(deps.apiClient);
  const { term: arg } = input.options;
  const names = typeof arg === 'string' ? arg.split(',').map((name) => name.trim()).filter(Boolean) : [];
  if (names.length === 0) return [{ picked: options[0] ?? null, named: false }];
  const terms = new Map<unknown, PickedTerm>();
  for (const name of names) {
    // `all` is the current term too.
    const all = name.toLowerCase() === 'all';
    const picked = all ? options[0] ?? null : matchTerm(name, options);
    if (!all && !picked) throw new CliError('usage', `unknown term: ${name}`, `Run '${input.program} terms' to see the terms it accepts.`);
    if (!terms.has(picked?.id)) terms.set(picked?.id, { picked, named: !all });
  }
  return [...terms.values()];
}

/** The search itself, for both the terminal command and the app's. */
export async function searchCourses(input: CommandInput, deps: SearchDeps): Promise<CommandResult> {
  if (input.options.each === true) return searchEach(input, deps);
  const keyword = input.positionals.join(' ').trim();
  if (!keyword) throw new CliError('usage', 'missing search keyword');
  const page = intOption(input.options.page, 'page', 1);
  const limit = intOption(input.options.limit, 'limit', DEFAULT_LIMIT, MAX_LIMIT);
  const terms = await pickTerms(input, deps);
  if (terms.length > 1) throw new CliError('usage', 'several terms need --each');
  const data = await searchPage(keyword, terms[0], page, limit, deps);
  const { courses } = data;

  if (courses.length === 0) {
    deps.notice(page > 1 ? `No courses on page ${page}.` : 'No courses found.');
    return { data, text: '' };
  }
  const hints = [deps.nextStep];
  if (data.last_page > data.page) {
    hints.unshift(`Page ${data.page} of ${data.last_page} (${data.total} courses). Next: --page ${data.page + 1}`);
  }
  const text = table(
    ['ID', 'Course', 'Teacher', 'Term', 'College'],
    courses.map((c) => [c.id, c.title, c.professors.join(', '), c.term ?? '', c.college ?? ''])
  );
  return { data, text, hints };
}

async function searchPage(
  keyword: string,
  { picked, named }: PickedTerm,
  page: number,
  limit: number,
  deps: SearchDeps,
): Promise<SearchPage> {
  const term = picked ? termKeyOfOption(picked) : null;
  let data: SearchPage | null = null;
  const source = picked && term ? await deps.courseLookup.searchSource(term) : 'yanhekt';
  if (picked && term && source !== 'yanhekt') {
    // The copy on this computer needs no token; the online Index does.
    const indexToken = source === 'online' ? deps.indexToken() : 'anonymous';
    const answer = await deps.courseLookup.search(term, keyword, page, limit, indexToken);
    if (answer.ok) {
      data = {
        keyword,
        term,
        source: answer.source,
        page: answer.page,
        last_page: answer.lastPage,
        total: answer.total,
        courses: answer.courses.map((row) => indexRowJson(row, term)),
      };
    } else if (answer.reason === 'local-missing') {
      throw new CliError(
        'term_unavailable',
        `the course index on this computer does not hold ${term}`,
        'Open AutoSlides to download it (Settings > General > Search > Keep the Course Index Up to Date), or choose AutoSlides Index there.',
      );
    } else if (answer.reason === 'online-failed') {
      if (answer.code === 'term-not-indexed') {
        throw new CliError('term_unavailable', `the AutoSlides Index does not cover ${term} yet`);
      }
      if (answer.code === 'network') throw new CliError('network', `the AutoSlides Index did not answer: ${answer.message ?? ''}`.trim());
      if (answer.code === 'blocked') {
        throw new CliError(
          'network',
          'the AutoSlides Index answered with a block or challenge page',
          'A proxy or VPN often causes this; turn it off or change Settings > Network, then run it again.',
        );
      }
      if (answer.code === 'account-blocked') {
        throw new CliError(
          'failed',
          ACCOUNT_BLOCKED_TEXT,
          'The course index on this computer still works: see Settings > General > Search in AutoSlides.',
        );
      }
      if (answer.code === 'sign-in') {
        throw deps.signInRefused();
      }
      if (answer.code === 'rate-limited') {
        throw new CliError(
          'rate_limited',
          'the AutoSlides Index is limiting searches from this account',
          `Wait ${answer.retryAfterSeconds ?? 60} s, then run it again.`,
        );
      }
      throw new CliError('failed', `the AutoSlides Index refused the search: ${answer.message ?? answer.code ?? ''}`.trim());
    } else {
      throw new CliError('auth_required', 'the AutoSlides Index needs a Yanhekt sign-in');
    }
  }
  if (!data) {
    const semesters = picked && named && !isEarlierTermOption(picked.id) ? [picked.id] : [];
    const result = await deps.apiClient.getCourseList(deps.token, { keyword, semesters, page, pageSize: limit });
    data = {
      keyword,
      term,
      source: 'yanhekt',
      page: Number(result.current_page) || page,
      last_page: Number(result.last_page) || 1,
      total: Number(result.total) || 0,
      courses: (result.data ?? []).map(courseRowJson),
    };
  }
  return data;
}

// ---- --each: several keywords, in several terms ----

const EACH_LIMIT = 50;
const EACH_MAX_SEARCHES = 60;
/**
 * The pause after a search, by where it went: Yanhekt is not to be hurried,
 * and the Index allows an account 60 a minute, which the app shares.
 */
const EACH_PAUSE_MS: Record<SearchPage['source'], number> = { yanhekt: 1000, online: 1500, local: 0 };

/** `search --each`: every keyword in every term, each course once per term with the keywords that found it. */
async function searchEach(input: CommandInput, deps: SearchDeps): Promise<CommandResult> {
  if (input.options.page !== undefined) throw new CliError('usage', '--page does not apply to --each', 'Raise --limit, or search the keyword alone.');
  const keywords = [...new Set(input.positionals.map((word) => word.trim()).filter(Boolean))];
  if (keywords.length === 0) throw new CliError('usage', 'missing search keywords');
  const limit = intOption(input.options.limit, 'limit', EACH_LIMIT, MAX_LIMIT);
  const terms = await pickTerms(input, deps);
  const count = keywords.length * terms.length;
  if (count > EACH_MAX_SEARCHES) {
    throw new CliError('usage', `${count} searches are too many for one run (at most ${EACH_MAX_SEARCHES})`, 'Use fewer keywords or terms.');
  }
  // Read, and announced, once for the run.
  let indexToken: string | null = null;
  const once: SearchDeps = { ...deps, indexToken: () => (indexToken ??= deps.indexToken()) };

  const searches: { keyword: string; term: string | null; source: SearchPage['source']; total: number; returned: number }[] = [];
  const failed: { keyword: string; term: string | null; code: string; message: string }[] = [];
  const groups: { term: string | null; courses: EachCourse[] }[] = [];
  let firstError: CliError | null = null;
  let pause = 0;
  let done = 0;

  try {
    for (const target of terms) {
      const term = target.picked ? termKeyOfOption(target.picked) : null;
      const found = new Map<string, EachCourse>();
      // Why the rest of this term is not searched, and the failures in a row that lead there.
      let stopped: CliError | null = null;
      let inARow = 0;
      for (const keyword of keywords) {
        done += 1;
        if (!stopped) {
          await deps.sleep(pause);
          deps.status(`Searching ${done} of ${count}: ${keyword}`);
          try {
            const page = await searchPage(keyword, target, 1, limit, once);
            pause = EACH_PAUSE_MS[page.source];
            inARow = 0;
            searches.push({ keyword, term, source: page.source, total: page.total, returned: page.courses.length });
            for (const course of page.courses) {
              const known = found.get(course.id);
              if (known) known.matched.push(keyword);
              else found.set(course.id, eachCourse(course, keyword));
            }
            continue;
          } catch (thrown) {
            const error = toCliError(thrown);
            // Neither changes with another keyword or term.
            if (error.code === 'interrupted' || error.code === 'sign_in_required' || error.code === 'auth_required') throw error;
            firstError ??= error;
            pause = EACH_PAUSE_MS.yanhekt;
            inARow += 1;
            failed.push({ keyword, term, code: error.code, message: error.message });
            if (error.code === 'rate_limited' || error.code === 'term_unavailable' || inARow >= 2) stopped = error;
            continue;
          }
        }
        failed.push({ keyword, term, code: stopped.code, message: `not searched: ${stopped.message}` });
      }
      groups.push({ term, courses: [...found.values()] });
    }
  } finally {
    deps.endStatusLine();
  }

  if (firstError && searches.length === 0) throw firstError;
  const data = { searches, failed, terms: groups };
  const rows = groups.flatMap(({ term, courses }) =>
    courses.map((c) => [c.id, c.title, c.professors.join(', '), term ?? '', c.college ?? '', c.matched.join(', ')]));
  const cut = searches.filter((s) => s.total > s.returned);
  return {
    data,
    text: rows.length ? table(['ID', 'Course', 'Teacher', 'Term', 'College', 'Found by'], rows) : 'No courses found.',
    hints: [
      ...(cut.length ? [`More courses than shown for: ${cut.map((s) => `${s.keyword} (${s.total})`).join(', ')}. Use a narrower keyword or --limit.`] : []),
      deps.nextStep,
    ],
    ...(firstError ? { error: new CliError(firstError.code, `${failed.length} of ${count} searches failed: ${firstError.message}`, firstError.hint) } : {}),
  };
}

/** A course found by `--each`: short, since hundreds come back; what the source did not say is left out. */
interface EachCourse {
  id: string;
  title: string;
  professors: string[];
  college?: string;
  participants?: number;
  matched: string[];
}

const eachCourse = (c: CliCourseRow, keyword: string): EachCourse => ({
  id: c.id,
  title: c.title,
  professors: c.professors,
  ...(c.college ? { college: c.college } : {}),
  ...(c.participants !== null ? { participants: c.participants } : {}),
  matched: [keyword],
});

const run = (input: CommandInput, ctx: CliContext): Promise<CommandResult> =>
  searchCourses(input, {
    apiClient: ctx.apiClient,
    courseLookup: ctx.courseLookup,
    token: ANONYMOUS,
    indexToken: () => indexCredentials(input, ctx),
    signInRefused: () => new CliError('auth_required', 'the AutoSlides Index did not accept this Yanhekt sign-in', `Sign in to AutoSlides again, or pass a current --token <token> or set ${TOKEN_ENV} for this run.`),
    notice: info,
    status,
    endStatusLine,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    nextStep: `Run '${input.program} course <id>' to list a course's sessions.`,
  });

/** `yhdl`'s token for the online Index, announced on stderr like the other sign-ins. */
function indexCredentials(input: CommandInput, ctx: CliContext): string {
  let credentials;
  try {
    credentials = readCredentials(input, ctx);
  } catch (error) {
    if (error instanceof CliError && error.code === 'auth_required') {
      throw new CliError('auth_required', 'the AutoSlides Index online needs a Yanhekt sign-in, and none was found', error.hint);
    }
    throw error;
  }
  announceCredentials(credentials, 'index');
  return credentials.token;
}

export const SEARCH_OPTIONS: OptionSpec[] = [
  { long: 'each', description: `Search each argument as its own keyword, in every --term given: at most ${EACH_MAX_SEARCHES} searches, paced, with each course listed once per term` },
  { long: 'term', value: 'term', repeatable: true, description: 'This term: 2025-2026-1 or a name from `yhdl terms` (default: the current term). With --each, repeat it for more terms' },
  { long: 'limit', value: 'n', description: `Courses per page, 1 to ${MAX_LIMIT} (default ${DEFAULT_LIMIT}); with --each, per keyword and term (default ${EACH_LIMIT})` },
  { long: 'page', value: 'n', description: 'Page to show (default 1)' },
];

export const SEARCH_DATA =
  "{ keyword, term: string|null, source: 'yanhekt'|'local'|'online', page, last_page, total, courses: [{ id, title, title_en, professors: string[], college, term, classrooms: string[], participants }] }; with --each: { searches: [{ keyword, term, source, total, returned }], failed: [{ keyword, term, code, message }], terms: [{ term, courses: [{ id, title, professors: string[], college?, participants?, matched: string[] }] }] }";

export const searchCommand: CliCommand = {
  summary: 'Find courses by name, teacher or course id',
  args: '<keyword…>',
  description: [
    'Search courses in one term (default: the current one). The current term',
    'is searched on Yanhekt unless the app\'s Settings > General > Search picks',
    'the course index; earlier terms (back to 2023-2024-1) always come from the',
    'course index: on this computer, then the AutoSlides Index online. A number',
    'finds the course with that id. --each searches several keywords in one run;',
    'put a keyword with spaces in quotes.',
    '',
    'No sign-in is needed, except for the AutoSlides Index online: its token',
    'comes from --token, --account, YANHEKT_TOKEN, or the account signed in to',
    'AutoSlides, in that order.',
  ],
  examples: ['search 微积分', 'search 泛函分析 --term 2025-2026-1 --json', 'search --each 代数 几何 概率 --term 2025-2026-1 --term 2025-2026-2 --json'],
  options: SEARCH_OPTIONS,
  positionals: { min: 1, max: Infinity },
  network: true,
  tokenUse: 'Only for the AutoSlides Index online (earlier terms not on this computer, or when Settings picks it)',
  data: SEARCH_DATA,
  dataSchema: SEARCH_SCHEMA,
  run,
};
