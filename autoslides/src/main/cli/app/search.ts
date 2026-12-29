// `autoslides search <keyword>`: the catalog search, run by the app as its
// signed-in user and under its network settings.
import { SEARCH_DATA, SEARCH_OPTIONS, searchCourses } from '../commands/search';
import { CliError } from '../errors';
import { requireSignIn } from './signIn';
import type { AppCommand } from './types';
import { SEARCH_SCHEMA } from '../dataSchemas';

/** Wait, or stop at once when the client goes away. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = (): void => {
      clearTimeout(timer);
      reject(new CliError('interrupted', 'stopped'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

export const appSearchCommand: AppCommand = {
  summary: 'Find courses by name, teacher or course id',
  args: '<keyword…>',
  description: [
    'Search courses in one term (default: the current one), as the app\'s',
    'Search page does: the current term on Yanhekt unless Settings > General >',
    'Search picks the course index; earlier terms (back to 2023-2024-1) from the',
    'course index. A number finds the course with that id. --each searches',
    'several keywords in one run; put a keyword with spaces in quotes.',
  ],
  examples: ['search 微积分', 'search 泛函分析 --term 2025-2026-1 --json', 'search --each 代数 几何 概率 --term 2025-2026-1 --term 2025-2026-2 --json'],
  options: SEARCH_OPTIONS,
  positionals: { min: 1, max: Infinity },
  data: SEARCH_DATA,
  dataSchema: SEARCH_SCHEMA,
  serve: async (input, ctx) => {
    const { token } = await requireSignIn(ctx);
    return searchCourses(input, {
      apiClient: ctx.apiClient,
      courseLookup: ctx.courseLookup,
      token,
      indexToken: () => token,
      signInRefused: () => new CliError(
        'sign_in_required',
        'the AutoSlides Index did not accept the app\'s Yanhekt sign-in',
        'Sign in again in the AutoSlides window, then run the command again.',
      ),
      notice: ctx.term.info,
      status: ctx.term.status,
      endStatusLine: ctx.term.endStatusLine,
      sleep: (ms) => pause(ms, ctx.signal),
      nextStep: `Run '${input.program} course <id>' to list a course's sessions.`,
    });
  },
};
