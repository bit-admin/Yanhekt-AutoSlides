// `autoslides tasks`: the app's Task panel from the terminal — list its rows,
// wait for them, and the panel's own buttons (Start / Pause, Remove, Cancel
// on AI filtering, Clear Completed). The panel is the one in the window: what
// is done here shows there at once, and the other way round.
//
// Tasks are named by their task id (from `--json`), or by a Yanhekt session
// id or link, which takes every task of that session. A Yanhe 2.0 lecture with
// no Yanhekt session is named by its task id. An app-only command that works
// while signed out, except `start`, whose tasks play recordings.
import { parseSessionInput } from '@common/sessionInput';
import { TASKS_SCHEMA } from '../dataSchemas';
import { CliError } from '../errors';
import { table } from '../format';
import type { CommandInput, CommandResult } from '../types';
import { followTasks } from './followTasks';
import { requireSignIn } from './signIn';
import { TASK_ROW_SHAPE, taskFailureOf, taskFields, taskIsActive, taskProblem, taskRow, taskWords, type TaskRow } from './taskRows';
import type { AppCommand, AppCommandContext } from './types';

const ACTIONS = ['list', 'wait', 'start', 'pause', 'remove', 'cancel', 'clear'] as const;
type Action = (typeof ACTIONS)[number];

const isAction = (word: string): word is Action => (ACTIONS as readonly string[]).includes(word);

function rowsText(rows: readonly TaskRow[], running: boolean): string {
  if (rows.length === 0) return 'The task list is empty.';
  const lines = table(
    ['STATUS', 'SLIDES', 'KIND', 'SESSION', 'LECTURE', 'TASK'],
    rows.map((r) => [
      r.status,
      taskWords(r, r.kind),
      r.kind === 'server_slides' ? 'server' : 'playback',
      r.session_id || '-',
      `${r.course_title} · ${r.session_title}`,
      r.task_id,
    ])
  );
  const waiting = rows.some((r) => r.status === 'queued' && r.kind === 'playback');
  return waiting && !running ? `${lines}\nThe queue is paused.` : lines;
}

/** The rows the arguments name, in panel order. Every argument must match something. */
function select(rows: readonly TaskRow[], selectors: readonly string[], program: string): TaskRow[] {
  const picked = new Set<string>();
  for (const selector of selectors) {
    const exact = rows.find((r) => r.task_id === selector);
    if (exact) {
      picked.add(exact.task_id);
      continue;
    }
    const parsed = parseSessionInput(selector);
    if (parsed.kind !== 'session') {
      throw new CliError('usage', `not a task id, session id or session link: ${selector}`, `Task ids are in '${program} tasks --json'.`);
    }
    const matches = rows.filter((r) => r.session_id === parsed.sessionId);
    if (matches.length === 0) {
      throw new CliError('not_found', `nothing in the task list for session ${parsed.sessionId}`, `Run '${program} tasks' to see the list.`);
    }
    matches.forEach((r) => picked.add(r.task_id));
  }
  return rows.filter((r) => picked.has(r.task_id));
}

const labelOf = (r: TaskRow): string => `${r.course_title} · ${r.session_title}`;

/** Wait for the unsettled ones among `rows`; each row ends up with how it ended. */
async function waitFor(rows: TaskRow[], input: CommandInput, ctx: AppCommandContext): Promise<void> {
  const unsettled = rows.filter(taskIsActive);
  if (unsettled.length === 0) return;
  const states = await ctx.renderer.request('followTasks', { taskIds: unsettled.map((r) => r.task_id) });
  states.forEach((state) => ctx.renderer.seedTask(state));

  const byId = new Map(rows.map((r, index) => [r.task_id, index]));
  const following = unsettled.map((r) => ({ taskId: r.task_id, kind: r.kind, label: r.session_title, row: r }));
  await followTasks(following, ctx, {
    onSettled: (f, update) => {
      const index = byId.get(f.taskId);
      if (index === undefined) return;
      const fields = taskFields(update);
      rows[index] = { ...rows[index], ...fields };
      const problem = taskProblem(fields);
      if (problem) ctx.term.info(`${labelOf(f.row)}: ${problem.message}`);
      // With --json stdout is the one answer; the folders are in its rows.
      else if (fields.slides_dir && !input.json) ctx.term.out(fields.slides_dir);
    },
    onReset: (reason) => {
      for (const f of following) {
        const index = byId.get(f.taskId);
        if (index !== undefined && taskIsActive(rows[index])) rows[index] = { ...rows[index], status: 'failed', error: reason, post_processing: null };
      }
    },
  });
}

async function serve(input: CommandInput, ctx: AppCommandContext): Promise<CommandResult> {
  const [first, ...rest] = input.positionals;
  const action: Action = first === undefined ? 'list' : isAction(first) ? first : 'list';
  const selectors = first !== undefined && isAction(first) ? rest : input.positionals;
  const all = input.options.all === true;
  const aiFilter = input.options['ai-filter'] === true;

  if (first !== undefined && !isAction(first) && !/^\d+$/.test(first) && parseSessionInput(first).kind !== 'session') {
    throw new CliError('usage', `unknown action: ${first}`, `Actions: ${ACTIONS.join(', ')}.`);
  }
  if ((action === 'start' || action === 'pause' || action === 'clear') && selectors.length > 0) {
    throw new CliError('usage', `${action} takes no arguments; it applies to the whole task list`);
  }
  if (all && action !== 'remove' && action !== 'cancel') throw new CliError('usage', '--all only applies to remove and cancel');
  if (aiFilter && action !== 'cancel') throw new CliError('usage', '--ai-filter only applies to cancel');
  if (action === 'cancel' && !aiFilter) {
    throw new CliError('usage', 'cancel needs --ai-filter: the Task panel cancels only AI filtering', 'To stop the queue use pause; to take a task off the list, remove.');
  }
  if ((action === 'remove' || action === 'cancel') && selectors.length === 0 && !all) {
    throw new CliError('usage', `say what to ${action}: task ids, session ids or links, or --all`);
  }
  if (all && selectors.length > 0) throw new CliError('usage', '--all takes no task or session arguments');

  if (action === 'start') {
    // Its tasks play recordings, which needs the account.
    await requireSignIn(ctx);
    const { running } = await ctx.renderer.request('runTasks', { action: 'start' });
    return { data: { action, running }, text: running ? 'The task queue is running.' : 'Nothing to start.' };
  }
  if (action === 'pause') {
    const { running } = await ctx.renderer.request('runTasks', { action: 'pause' });
    return { data: { action, running }, text: 'The task queue is paused; running tasks went back to waiting.' };
  }
  if (action === 'clear') {
    const { removed } = await ctx.renderer.request('clearTasks', {});
    return { data: { removed }, text: removed === 0 ? 'Nothing to clear.' : `Removed ${removed} finished or failed ${removed === 1 ? 'task' : 'tasks'}.` };
  }

  const { items, running } = await ctx.renderer.request('listTasks', {});
  const rows = items.map(taskRow);
  const outputDir = ctx.configService.getConfig().outputDirectory || null;

  switch (action) {
    case 'list': {
      const shown = selectors.length > 0 ? select(rows, selectors, input.program) : rows;
      return { data: { output_dir: outputDir, running, items: shown }, text: rowsText(shown, running) };
    }

    case 'wait': {
      // Nothing named: everything unsettled now (not what is queued later).
      const picked = selectors.length > 0 ? select(rows, selectors, input.program) : rows.filter(taskIsActive);
      if (picked.length === 0) return { data: { output_dir: outputDir, running, items: [] }, text: 'No task is running or waiting.' };
      if (!running && picked.some((r) => r.status === 'queued' && r.kind === 'playback')) {
        ctx.term.info(`The task queue is paused; waiting tasks start after '${input.program} tasks start' or Start in the Task panel.`);
      }
      await waitFor(picked, input, ctx);
      if (ctx.signal.aborted) throw new CliError('interrupted', 'stopped waiting; the tasks keep going');
      return { data: { output_dir: outputDir, running, items: picked }, error: taskFailureOf(picked.map((r) => ({ label: labelOf(r), task: r }))) };
    }

    case 'remove':
    case 'cancel': {
      const eligible = action === 'remove'
        ? (r: TaskRow): boolean => r.status !== 'in_progress'
        : (r: TaskRow): boolean => r.post_processing?.ai_cancellable === true;
      const picked = all ? rows.filter(eligible) : select(rows, selectors, input.program);
      const changes =
        picked.length > 0
          ? await ctx.renderer.request('changeTasks', { action: action === 'remove' ? 'remove' : 'cancel_ai', taskIds: picked.map((r) => r.task_id) })
          : [];
      const byId = new Map(changes.map((c) => [c.taskId, c]));
      const result = picked.map((r) => {
        const c = byId.get(r.task_id);
        return c?.changed ? { ...r, ...taskFields(c.task), changed: true } : { ...r, changed: false };
      });
      const done = result.filter((r) => r.changed).length;
      const unchanged = result.length - done;
      const what = action === 'remove' ? 'Removed' : 'Cancelled AI filtering';
      const why = action === 'remove' ? 'running; pause first' : 'had no AI filtering that can be cancelled';
      const text =
        result.length === 0
          ? action === 'remove' ? 'Nothing to remove.' : 'No AI filtering to cancel.'
          : `${what}: ${done}${unchanged > 0 ? ` (${unchanged} ${why})` : ''}.`;
      return { data: { action, target: action === 'remove' ? 'task' : 'ai_filter', items: result }, text };
    }
  }
}

export const appTasksCommand: AppCommand = {
  summary: 'List, wait for, start, pause or remove what is in the Task panel',
  args: '[list|wait|start|pause|remove|cancel|clear] [task, session id or link…]',
  description: [
    'The AutoSlides Task panel, as it is in the window. With no action, list',
    'its rows. Name rows by task id (from --json) or by a Yanhekt session id or',
    'link, which takes every task of that session.',
    '',
    '  list    List the rows (all, or the ones named)',
    '  wait    Wait until the named rows, or everything running or waiting,',
    '          end, post-processing included; prints each slides folder.',
    '          Ctrl-C stops waiting; the tasks keep going',
    '  start   Start the queue (the panel\'s Start)',
    '  pause   Pause it; running tasks go back to waiting',
    '  remove  Take tasks off the list (not a running one; pause first); --all',
    '  cancel  --ai-filter: cancel the AI filtering of post-processing (LLM',
    '          classifier only), keeping what it already sorted; --all',
    '  clear   Remove finished and failed tasks (the panel\'s Clear Completed)',
  ],
  examples: ['tasks', 'tasks --json', 'tasks start', 'tasks wait', 'tasks wait 850101', 'tasks remove --all', 'tasks cancel --ai-filter --all', 'tasks clear'],
  options: [
    { long: 'all', description: 'With remove or cancel: every row it applies to' },
    { long: 'ai-filter', description: 'With cancel: cancel the AI filtering of post-processing (LLM classifier only)' },
  ],
  positionals: { min: 0, max: Infinity },
  data:
    `list / wait: { output_dir, running, items: [Row] }; start / pause: { action, running }; ` +
    'remove / cancel: { action, target: "task"|"ai_filter", items: [Row & { changed: boolean }] }; clear: { removed: number }; ' +
    `Row: ${TASK_ROW_SHAPE}`,
  dataSchema: TASKS_SCHEMA,
  serve,
};
