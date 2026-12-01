// What `extract` and `yanhe2 extract` share once their lectures are in the
// Task panel: the answer's items, starting the queue (the panel's Start),
// following the tasks to the end and the run's error.
import { isTaskSettled, type CliTaskQueued, type CliTaskUpdate } from '@common/cliControl';
import { failureOf } from '../downloadPlan';
import { CliError, type CliErrorCode } from '../errors';
import type { CommandInput, CommandResult } from '../types';
import type { OptionSpec } from '../args';
import { POST_PROCESSING_SHAPE, type PostProcessingRow } from './extraction';
import { followTasks, type FollowedTask } from './followTasks';
import { taskFields, taskProblem, type TaskFields } from './taskRows';
import type { AppCommandContext } from './types';

export type ExtractStatus = 'extracted' | 'skipped' | 'planned' | 'queued' | 'failed';

export interface ExtractItem {
  session_id: string;
  course_id: string | null;
  course_title: string | null;
  session_title: string | null;
  /** The Task panel row; null when nothing was queued. */
  task_id: string | null;
  /** How the slides come: the recording played and extracted, or Yanhe 2.0's server slides saved. */
  method: 'playback' | 'server_slides' | null;
  status: ExtractStatus;
  /** The slides folder: once extracted, or the one already there (skipped), or where server slides would go (planned). */
  slides_dir: string | null;
  /** Skipped because already extracted: how many slides that folder holds. */
  slide_count?: number;
  post_processing: PostProcessingRow | null;
  error?: { code: CliErrorCode; message: string };
}

export const EXTRACT_ITEM_SHAPE =
  '{ session_id, course_id, course_title, session_title, task_id: string|null, method: "playback"|"server_slides"|null, status: ExtractStatus, ' +
  'slides_dir: string|null, slide_count?, post_processing: PostProcessing, error?: { code, message } }';

export const EXTRACT_DATA =
  `{ output_dir, dry_run, started, waited, items: [${EXTRACT_ITEM_SHAPE}] }; ` +
  'ExtractStatus: "extracted"|"skipped"|"planned"|"queued"|"failed"; ' +
  `PostProcessing: ${POST_PROCESSING_SHAPE}`;

export const EXTRACT_OPTIONS = {
  dryRun: { long: 'dry-run', description: 'Resolve everything and say what each lecture would become; queue nothing' },
  noWait: { long: 'no-wait', description: 'Return once queued (and the queue started) instead of waiting for the slides' },
  noStart: {
    long: 'no-start',
    description: 'Queue only; do not press Start in the Task panel (implies --no-wait). Server slides are saved anyway',
  },
} satisfies Record<string, OptionSpec>;

/** An item the app is working on for this command. */
export interface FollowingTask extends FollowedTask {
  index: number;
}

export interface ExtractRun {
  items: ExtractItem[];
  following: FollowingTask[];
}

export interface ExtractFlags {
  dryRun: boolean;
  wait: boolean;
  start: boolean;
}

export function extractFlags(input: CommandInput): ExtractFlags {
  const dryRun = input.options['dry-run'] === true;
  const start = input.options['no-start'] !== true;
  const noWait = input.options['no-wait'] === true;
  return { dryRun, start, wait: start && !noWait };
}

const labelOf = (item: ExtractItem): string => item.session_title ?? item.session_id;

/** The item once its task settled. */
function settledItem(item: ExtractItem, fields: TaskFields): ExtractItem {
  const problem = taskProblem(fields);
  const base = { ...item, slides_dir: fields.slides_dir ?? item.slides_dir, post_processing: fields.post_processing };
  if (fields.status === 'completed') return problem ? { ...base, status: 'extracted', error: problem } : { ...base, status: 'extracted' };
  return { ...base, status: 'failed', error: problem ?? { code: 'failed', message: 'the task did not complete' } };
}

/**
 * Note a task the renderer answered for a queue request: followed until it
 * settles, unless it already has.
 */
export function noteQueuedTask(
  run: ExtractRun,
  base: Omit<ExtractItem, 'task_id' | 'method' | 'status' | 'slides_dir' | 'post_processing'>,
  queued: CliTaskQueued,
  input: CommandInput,
  ctx: AppCommandContext,
): void {
  if (!queued.added) ctx.term.info('Already in the task list in AutoSlides; following that one.');
  const { added: _added, kind, ...update } = queued;
  const item: ExtractItem = { ...base, task_id: update.taskId, method: kind, status: 'queued', slides_dir: null, post_processing: null };
  if (isTaskSettled(update)) {
    const done = settledItem(item, taskFields(update));
    run.items.push(done);
    report(done, input, ctx);
    return;
  }
  ctx.renderer.seedTask(update);
  run.following.push({ index: run.items.length, taskId: update.taskId, kind, label: base.session_title ?? base.session_id });
  run.items.push(item);
}

function report(item: ExtractItem, input: CommandInput, ctx: AppCommandContext): void {
  if (item.error) ctx.term.info(`${labelOf(item)}: ${item.error.message}`);
  if (item.status === 'extracted' && item.slides_dir && !input.json) ctx.term.out(item.slides_dir);
}

/** Start the queue if it has work for it, follow what was queued, and build the answer. */
export async function finishExtractRun(
  run: ExtractRun,
  flags: ExtractFlags,
  outputDir: string,
  input: CommandInput,
  ctx: AppCommandContext,
): Promise<CommandResult> {
  const { items, following } = run;
  const playback = following.some((f) => f.kind === 'playback');
  let started = false;
  if (flags.start && playback && !ctx.signal.aborted) {
    ({ running: started } = await ctx.renderer.request('runTasks', { action: 'start' }));
  }
  const data = { output_dir: outputDir, dry_run: flags.dryRun, started, waited: flags.wait, items };

  if (!flags.wait) {
    const hints: string[] = [];
    if (following.length > 0) hints.push('Queued in AutoSlides; the Task panel shows its progress.');
    if (playback && !flags.start) hints.push(`Press Start in the Task panel, or run '${input.program} tasks start'.`);
    return { data, hints: hints.length > 0 ? hints : undefined, error: runError(items) };
  }

  await followTasks(following, ctx, {
    onSettled: (f, update: CliTaskUpdate) => {
      const item = settledItem(items[f.index], taskFields(update));
      items[f.index] = item;
      report(item, input, ctx);
    },
    onReset: (reason) => {
      for (const f of following) {
        if (items[f.index].status === 'queued') {
          items[f.index] = { ...items[f.index], status: 'failed', error: { code: 'failed', message: reason } };
        }
      }
    },
  });
  if (ctx.signal.aborted) throw new CliError('interrupted', 'stopped waiting; the tasks keep going');
  return { data, error: runError(items) };
}

/** A lecture that failed first (one reason keeps its code); then slides that came but whose post-processing failed. */
function runError(items: readonly ExtractItem[]): CliError | undefined {
  const failed = failureOf(items, 'lectures');
  if (failed) return failed;
  const unprocessed = items.filter((i) => i.status === 'extracted' && i.error);
  if (unprocessed.length === 0) return undefined;
  if (unprocessed.length === 1) return new CliError('extraction_failed', `${labelOf(unprocessed[0])}: ${unprocessed[0].error?.message}`);
  return new CliError('extraction_failed', `${unprocessed.length} lectures' post-processing failed`);
}
