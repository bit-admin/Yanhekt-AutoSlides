// `autoslides playlists`: the signed-in account's course playlists. The app
// syncs them through the account's notes in the background, so a command
// answers as soon as the change is saved here.
import { cleanPlaylistName, PLAYLIST_COURSES_MAX, PLAYLIST_NAME_MAX } from '@common/coursePlaylists';
import type { CoursePlaylist } from '@common/types';
import type { PlaylistRefusal, PlaylistResult } from '@main/platform/playlists/playlistService';
import { intOption } from '../args';
import { PLAYLISTS_SCHEMA } from '../dataSchemas';
import { CliError } from '../errors';
import { table } from '../format';
import type { CommandInput, CommandResult } from '../types';
import { courseCells, courseIds, courseKeys, requireAccount, resolveCourses, STORED_COURSE_DATA, storedCourseJson, type ResolvedCourse } from './courseRefs';
import type { AppCommand, AppCommandContext } from './types';

const ACTIONS = ['list', 'show', 'create', 'add', 'remove', 'move', 'rename', 'delete'] as const;
type Action = (typeof ACTIONS)[number];

const isAction = (word: string): word is Action => (ACTIONS as readonly string[]).includes(word);

/** Arguments after the action: at least, at most, and what is missing. */
const TAKES: Record<Action, { min: number; max: number; words: string }> = {
  list: { min: 0, max: 0, words: '' },
  show: { min: 1, max: 1, words: '<playlist>' },
  create: { min: 1, max: Infinity, words: '<name> [course…]' },
  add: { min: 2, max: Infinity, words: '<playlist> <course…>' },
  remove: { min: 2, max: Infinity, words: '<playlist> <course…>' },
  move: { min: 2, max: 2, words: '<playlist> <course> --to <n>' },
  rename: { min: 2, max: 2, words: '<playlist> <new name>' },
  delete: { min: 1, max: 1, words: '<playlist>' },
};

const REFUSALS: Record<PlaylistRefusal, () => CliError> = {
  no_account: () => new CliError('sign_in_required', 'AutoSlides is not signed in to Yanhekt'),
  not_found: () => new CliError('not_found', 'the playlist or course is no longer there; nothing was changed'),
  name_empty: () => new CliError('usage', 'the playlist needs a name'),
  name_too_long: () => new CliError('usage', `a playlist name has at most ${PLAYLIST_NAME_MAX} characters`),
  invalid_course: () => new CliError('failed', 'a course has no usable id; nothing was changed'),
  too_many_courses: () => new CliError('usage', `a playlist holds at most ${PLAYLIST_COURSES_MAX} courses; nothing was changed`),
};

function done(result: PlaylistResult): CoursePlaylist {
  if (!result.ok) throw REFUSALS[result.reason]();
  return result.playlist;
}

const playlistJson = (p: CoursePlaylist) => ({ id: p.id as string | null, name: p.name, courses: p.courses.map(storedCourseJson) });

const playlistText = (p: { name: string; courses: ReturnType<typeof storedCourseJson>[] }): string =>
  p.courses.length
    ? `${p.name}\n\n${table(['#', 'ID', 'Course', 'Teacher', 'Term'], p.courses.map((c, i) => [String(i + 1), ...courseCells(c)]))}`
    : `${p.name}\n\nNo courses yet.`;

/** The playlist an argument names: its id, or its exact name when only one has it. */
function find(playlists: CoursePlaylist[], arg: string, program: string): CoursePlaylist {
  const byId = playlists.find((p) => p.id === arg);
  if (byId) return byId;
  const named = playlists.filter((p) => p.name === cleanPlaylistName(arg));
  if (named.length === 1) return named[0];
  if (named.length > 1) {
    throw new CliError('usage', `${named.length} playlists are called ${arg}`, `Use an id instead: ${named.map((p) => p.id).join(', ')}.`);
  }
  throw new CliError('not_found', `no playlist with this id or name: ${arg}`, `Run '${program} playlists' to see them.`);
}

/** Refuses a name another playlist has, so names keep working as arguments and a repeated `create` makes no second list. */
function checkFree(playlists: CoursePlaylist[], name: string, program: string): void {
  const clean = cleanPlaylistName(name);
  if (!clean) throw REFUSALS.name_empty();
  if (clean.length > PLAYLIST_NAME_MAX) throw REFUSALS.name_too_long();
  const same = playlists.find((p) => p.name === clean);
  if (same) {
    throw new CliError('already_exists', `there is already a playlist called ${clean}`, `Add to it with '${program} playlists add ${same.id} <course…>', or choose another name.`);
  }
}

const itemsOf = (resolved: ResolvedCourse[], had: ReadonlySet<string>) =>
  resolved.map(({ course, level }) => ({ ...storedCourseJson(course), level, changed: !had.has(course.id) }));

/** A playlist as it would be, for `--dry-run`. */
function preview(id: string | null, name: string, current: CoursePlaylist['courses'], resolved: ResolvedCourse[]) {
  const had = new Set(current.map((c) => c.id));
  const courses = [...current.map(storedCourseJson), ...resolved.filter((r) => !had.has(r.course.id)).map((r) => storedCourseJson(r.course))];
  if (courses.length > PLAYLIST_COURSES_MAX) throw REFUSALS.too_many_courses();
  return { id, name, courses };
}

async function serve(input: CommandInput, ctx: AppCommandContext): Promise<CommandResult> {
  const { program } = input;
  const [first = 'list', ...args] = input.positionals;
  if (!isAction(first)) {
    throw new CliError('usage', `unknown action: ${first}`, `Actions: ${ACTIONS.join(', ')}. To see one playlist: '${program} playlists show <id or name>'.`);
  }
  const action: Action = first;
  const takes = TAKES[action];
  if (args.length < takes.min) throw new CliError('usage', `usage: ${program} playlists ${action} ${takes.words}`);
  if (args.length > takes.max) {
    throw new CliError('usage', takes.max === 0 ? `${action} takes no arguments` : `too many arguments for ${action}`, 'Put a name with spaces in quotes.');
  }
  const dryRun = input.options['dry-run'] === true;
  if (dryRun && action !== 'create' && action !== 'add') throw new CliError('usage', '--dry-run only applies to create and add');
  if ((input.options.to !== undefined) !== (action === 'move')) {
    throw new CliError('usage', action === 'move' ? 'move needs --to <n>, the new place (1 = first)' : '--to only applies to move');
  }
  // Read before any request: a wrong argument fails at once.
  const ids = action === 'create' || action === 'add' ? courseIds(args.slice(1), program) : [];
  const keys = action === 'remove' || action === 'move' ? courseKeys(args.slice(1), program) : [];
  const to = action === 'move' ? intOption(input.options.to, 'to', 1) : 1;

  const { token, account } = await requireAccount(ctx);
  const service = ctx.playlistService;
  const all = () => service.list(account.badge);

  switch (action) {
    case 'list': {
      const rows = all().map((p) => ({ id: p.id, name: p.name, course_count: p.courses.length }));
      return {
        data: { playlists: rows, account },
        text: rows.length ? table(['ID', 'Courses', 'Name'], rows.map((r) => [r.id, String(r.course_count), r.name])) : 'No playlists.',
      };
    }

    case 'show': {
      const playlist = playlistJson(find(all(), args[0], program));
      return { data: { playlist, account }, text: playlistText(playlist) };
    }

    case 'create': {
      checkFree(all(), args[0], program);
      const resolved = await resolveCourses(ids, token, ctx);
      const items = itemsOf(resolved, new Set());
      if (dryRun) {
        const playlist = preview(null, cleanPlaylistName(args[0]), [], resolved);
        return { data: { action, dry_run: true, playlist, items, account }, text: `Nothing saved (--dry-run).\n\n${playlistText(playlist)}` };
      }
      checkFree(all(), args[0], program); // again: the lookups took a while
      const playlist = playlistJson(done(service.create(account.badge, args[0], resolved.map((r) => r.course))));
      return { data: { action, dry_run: false, playlist, items, account }, text: `Created ${playlist.id}.\n\n${playlistText(playlist)}` };
    }

    case 'add': {
      const target = find(all(), args[0], program);
      const resolved = await resolveCourses(ids, token, ctx);
      const current = all().find((p) => p.id === target.id);
      if (!current) throw REFUSALS.not_found();
      const items = itemsOf(resolved, new Set(current.courses.map((c) => c.id)));
      const playlist = dryRun
        ? preview(current.id, current.name, current.courses, resolved)
        : playlistJson(done(service.addCourses(account.badge, current.id, resolved.map((r) => r.course))));
      const added = items.filter((i) => i.changed).length;
      const head = dryRun ? 'Nothing saved (--dry-run).' : `Added: ${added}${added < items.length ? ` (${items.length - added} already there)` : ''}.`;
      return { data: { action, dry_run: dryRun, playlist, items, account }, text: `${head}\n\n${playlistText(playlist)}` };
    }

    case 'remove': {
      const target = find(all(), args[0], program);
      const items = keys.map((id) => {
        const course = target.courses.find((c) => c.id === id);
        return { ...storedCourseJson(course ?? { id, title: '' }), changed: !!course };
      });
      const playlist = playlistJson(done(service.removeCourses(account.badge, target.id, keys)));
      const removed = items.filter((i) => i.changed).length;
      return {
        data: { action, playlist, items, account },
        text: `Removed: ${removed}${removed < items.length ? ` (${items.length - removed} not in it)` : ''}.\n\n${playlistText(playlist)}`,
      };
    }

    case 'move': {
      const target = find(all(), args[0], program);
      if (!target.courses.some((c) => c.id === keys[0])) throw new CliError('not_found', `course ${keys[0]} is not in ${target.name}`);
      const playlist = playlistJson(done(service.moveCourse(account.badge, target.id, keys[0], to - 1)));
      return { data: { action, playlist, account }, text: playlistText(playlist) };
    }

    case 'rename': {
      const target = find(all(), args[0], program);
      checkFree(all().filter((p) => p.id !== target.id), args[1], program);
      const playlist = playlistJson(done(service.rename(account.badge, target.id, args[1])));
      return { data: { action, playlist, account }, text: `Renamed to ${playlist.name}.` };
    }

    case 'delete': {
      const target = find(all(), args[0], program);
      const playlist = playlistJson(target);
      if (!service.remove(account.badge, target.id)) throw REFUSALS.not_found();
      return { data: { action, playlist, account }, text: `Deleted ${target.name}.` };
    }
  }
}

export const appPlaylistsCommand: AppCommand = {
  summary: 'List, create, change or delete course playlists',
  args: '[list|show|create|add|remove|move|rename|delete] [playlist] [course id or link…]',
  description: [
    'Playlists are named, ordered lists of courses, such as the courses of',
    'another major. Their courses are not pinned or subscribed to. With no',
    'action, list them. Name a playlist by its id or its exact name; put a',
    'name with spaces in quotes. The app syncs them to the account\'s other',
    'devices in the background.',
    '',
    '  list                          List the playlists',
    '  show <playlist>               Its courses, in order',
    '  create <name> [course…]       Make one, with these courses in this order',
    '  add <playlist> <course…>      Add courses at the end; one already in it',
    '                                keeps its place',
    '  remove <playlist> <course…>   Take courses out',
    '  move <playlist> <course> --to <n>',
    '                                Put a course in place n (1 = first)',
    '  rename <playlist> <new name>  Rename it',
    '  delete <playlist>             Delete it, on every device',
    '',
    'create and add check every id first: if one is wrong, nothing is saved.',
  ],
  examples: [
    'playlists',
    'playlists create "Mathematics" 70101 70102 --dry-run --json',
    'playlists show "Mathematics"',
    'playlists move "Mathematics" 70102 --to 1',
  ],
  options: [
    { long: 'dry-run', description: 'With create or add: look the courses up and show the result; save nothing' },
    { long: 'to', value: 'n', description: 'With move: the new place, 1 = first' },
  ],
  positionals: { min: 0, max: Infinity },
  data:
    'list: { playlists: [{ id, name, course_count }], account }; show, move, rename, delete: { playlist: Playlist, account } (all but show with action); ' +
    'create, add: { action, dry_run, playlist, items: [Course & { level: string|null, changed: boolean }], account }; ' +
    'remove: { action, playlist, items: [Course & { changed: boolean }], account }; ' +
    `Playlist: { id (null for a create --dry-run), name, courses: [Course] }; Course: ${STORED_COURSE_DATA}`,
  dataSchema: PLAYLISTS_SCHEMA,
  serve,
};
