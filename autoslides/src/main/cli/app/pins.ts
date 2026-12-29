// `autoslides pins`: the signed-in account's pinned courses (its Yanhekt
// subscriptions), as the sidebar shows them. The app keeps them in step with
// Yanhekt, Yanhe 2.0 and the account's notes in the background, so a command
// answers as soon as the change is saved here.
import { belongsTo } from '@common/pins';
import { PINS_SCHEMA } from '../dataSchemas';
import { CliError } from '../errors';
import { table } from '../format';
import type { CommandInput, CommandResult } from '../types';
import { courseCells, courseIds, courseKeys, requireAccount, resolveCourses, STORED_COURSE_DATA, storedCourseJson } from './courseRefs';
import type { AppCommand, AppCommandContext } from './types';

const ACTIONS = ['list', 'add', 'remove'] as const;

async function serve(input: CommandInput, ctx: AppCommandContext): Promise<CommandResult> {
  const [action = 'list', ...args] = input.positionals;
  if (!(ACTIONS as readonly string[]).includes(action)) {
    throw new CliError('usage', `unknown action: ${action}`, `Actions: ${ACTIONS.join(', ')}. To pin a course: '${input.program} pins add <course>'.`);
  }
  if (action === 'list' && args.length) throw new CliError('usage', 'list takes no arguments');
  if (action !== 'list' && !args.length) throw new CliError('usage', `say which course to ${action}: course ids or links`);
  const { token, account } = await requireAccount(ctx);
  const pins = () => ctx.configService.getPinnedRecordedCourses().filter((p) => belongsTo(p, account.badge));

  if (action === 'list') {
    const rows = pins().map(storedCourseJson);
    return {
      data: { pins: rows, account },
      text: rows.length ? table(['ID', 'Course', 'Teacher', 'Term'], rows.map(courseCells)) : 'No pinned courses.',
    };
  }

  if (action === 'add') {
    const resolved = await resolveCourses(courseIds(args, input.program), token, ctx);
    const items = resolved.map(({ course, level }) => {
      // `toggle` would unpin one that is pinned already; nothing waits between
      // the check and the change.
      const changed = !pins().some((p) => p.id === course.id);
      if (changed) ctx.pinSyncService.toggle(account.badge, course);
      return { ...storedCourseJson(course), level, changed };
    });
    const added = items.filter((i) => i.changed).length;
    const already = items.length - added;
    return { data: { action, items, account }, text: `Pinned: ${added}${already ? ` (${already} already pinned)` : ''}.` };
  }

  const keys = courseKeys(args, input.program);
  const before = pins();
  const items = keys.map((id) => {
    const pin = before.find((p) => p.id === id);
    if (pin) ctx.pinSyncService.remove(account.badge, id);
    return { ...storedCourseJson(pin ?? { id, title: '' }), changed: !!pin };
  });
  const removed = items.filter((i) => i.changed).length;
  const absent = items.length - removed;
  return { data: { action, items, account }, text: `Unpinned: ${removed}${absent ? ` (${absent} not pinned)` : ''}.` };
}

export const appPinsCommand: AppCommand = {
  summary: 'List, add or remove pinned courses (Yanhekt subscriptions)',
  args: '[list|add|remove] [course id or link…]',
  description: [
    'The pinned courses in the AutoSlides sidebar. With no action, list them.',
    'Pinning a course of the current term also subscribes to it on Yanhekt;',
    'the app sends each change on in the background.',
    '',
    '  list    List the pinned courses',
    '  add     Pin courses. One already pinned stays pinned, so running it',
    '          again is safe. Every id is checked first: if one is wrong,',
    '          nothing is pinned',
    '  remove  Unpin courses; one that is not pinned is left out',
  ],
  examples: ['pins', 'pins add 70101 70102', 'pins remove 70101 --json'],
  options: [],
  positionals: { min: 0, max: 101 },
  data:
    `list: { pins: [Course], account }; add: { action, items: [Course & { level: string|null, changed: boolean }], account }; ` +
    `remove: { action, items: [Course & { changed: boolean }], account }; Course: ${STORED_COURSE_DATA}`,
  dataSchema: PINS_SCHEMA,
  serve,
};
