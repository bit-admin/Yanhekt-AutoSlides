// Courses named on the command line of `pins` and `playlists`, and how both
// print a stored course.
import type { PinnedCourse, PlaylistCourse } from '@common/types';
import { YanhektLookupError } from '@main/platform/yanhekt/errors';
import { CliError } from '../errors';
import { englishTitle } from '../format';
import { parseCourseTarget } from '../targets';
import { termKey } from '../terms';
import { requireSignIn } from './signIn';
import type { AppCommandContext } from './types';

/** Courses one command looks up at a time. */
const LOOKUPS_AT_ONCE = 3;
const YANHE2_KEY = /^yanhe2:\d{1,12}$/;

/** The signed-in account by badge: pins and playlists belong to one. */
export async function requireAccount(ctx: AppCommandContext): Promise<{ token: string; account: { name: string; badge: string } }> {
  const { token, account } = await requireSignIn(ctx);
  if (!account) {
    throw new CliError('failed', 'the account AutoSlides is signed in with is not saved in it', 'Sign in again in the AutoSlides window, then run the command again.');
  }
  return { token, account };
}

/** Course ids from ids and links, each once, in the order given. */
export const courseIds = (args: readonly string[], program: string): string[] =>
  [...new Set(args.map((arg) => parseCourseTarget(arg, program)))];

/** Keys of stored courses: a Yanhekt id or link, or `yanhe2:<id>` as `list` prints it. */
export const courseKeys = (args: readonly string[], program: string): string[] =>
  [...new Set(args.map((arg) => (YANHE2_KEY.test(arg) ? arg : parseCourseTarget(arg, program))))];

export interface ResolvedCourse {
  course: PinnedCourse;
  /** Yanhekt's 本科 / 研究生 tag; null when it does not say (every earlier term's course). */
  level: string | null;
}

/**
 * Looks every course up, so nothing is saved on a wrong id: all of them must
 * exist. An earlier term's course comes from the course index on this computer.
 */
export async function resolveCourses(ids: readonly string[], token: string, ctx: AppCommandContext): Promise<ResolvedCourse[]> {
  const found = new Array<ResolvedCourse | null>(ids.length).fill(null);
  let next = 0;
  let done = 0;
  const worker = async (): Promise<void> => {
    while (next < ids.length) {
      if (ctx.signal.aborted) throw new CliError('interrupted', 'stopped; nothing was changed');
      const index = next++;
      found[index] = await resolveCourse(ids[index], token, ctx);
      ctx.term.status(`Looking up courses: ${++done}/${ids.length}`);
    }
  };
  try {
    await Promise.all(Array.from({ length: Math.min(LOOKUPS_AT_ONCE, ids.length) }, worker));
  } finally {
    ctx.term.endStatusLine();
  }
  const missing = ids.filter((_, i) => !found[i]);
  if (missing.length) {
    throw new CliError(
      'not_found',
      `no course with ${missing.length === 1 ? 'id' : 'ids'} ${missing.join(', ')}; nothing was changed`,
      "Check the ids with 'search'. An earlier term's course must be in the course index on this computer (Settings > General > Search).",
    );
  }
  return found as ResolvedCourse[];
}

async function resolveCourse(id: string, token: string, ctx: AppCommandContext): Promise<ResolvedCourse | null> {
  let detail;
  try {
    detail = await ctx.apiClient.getCourseDetailOrIndex(id, token);
  } catch (error) {
    if (error instanceof YanhektLookupError && error.kind === 'not_found') return null;
    throw error;
  }
  // The index answers a course it does not hold with an empty title.
  if (!detail.title) return null;
  const professors = detail.professors ?? [];
  return {
    level: detail.level ?? null,
    course: {
      id,
      title: detail.title,
      titleEn: detail.title_en,
      number: detail.number,
      instructor: professors.length ? professors.join(', ') : undefined,
      professors: professors.length ? professors : undefined,
      college_name: detail.college_name || undefined,
      school_year: detail.school_year ? String(detail.school_year) : undefined,
      semester: detail.semester != null && detail.semester !== '' ? String(detail.semester) : undefined,
      imageUrl: detail.image_url,
    },
  };
}

export function storedCourseJson(c: PinnedCourse | PlaylistCourse) {
  return {
    id: c.id,
    yanhe2_id: c.yanhe2Id ?? null,
    title: c.title,
    title_en: englishTitle(c.titleEn),
    professors: c.professors ?? [],
    college: c.college_name || null,
    term: termKey(c.school_year, c.semester) || null,
  };
}

export type StoredCourseJson = ReturnType<typeof storedCourseJson>;

export const STORED_COURSE_DATA = '{ id, yanhe2_id: string|null, title, title_en, professors, college, term }';

export const courseCells = (c: StoredCourseJson): string[] => [c.id, c.title, c.professors.join(', '), c.term ?? ''];
