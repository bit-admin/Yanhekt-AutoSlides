// `autoslides downloads`: the app's Download panel from the terminal — list its
// rows, wait for them, and the panel's own buttons (cancel, retry, Clear
// Completed). The panel is the one in the window: what is done here shows
// there at once, and the other way round.
//
// Items are named by their item id (from `--json`), or by a session id or link,
// which takes every row of that session. A session id here is always Yanhekt's
// (the two sites' ids can collide), so a Yanhe 2.0 row with no Yanhekt session
// is named by its item id. An app-only command: `yhdl` has no queue. The
// renderer leaves transcripts out. Works while signed out, except `retry`,
// which downloads again.
//
// Each row carries the slide extraction after its download, if the app took
// one: `wait --wait-extraction` waits for it too, `cancel --extraction` and
// `cancel --ai-filter` are the extraction strip's and the phase bar's Cancel.
import type { CliDownloadUpdate, CliQueueItem } from '@common/cliControl';
import { parseSessionInput } from '@common/sessionInput';
import { CliError } from '../errors';
import { table } from '../format';
import type { CommandInput, CommandResult } from '../types';
import {
  EXTRACTION_SHAPE,
  POST_PROCESSING_SHAPE,
  WAIT_EXTRACTION_OPTION,
  extractionCutShort,
  extractionFailureOf,
  extractionIsActive,
  extractionProblem,
  extractionRow,
  extractionWords,
  type ExtractionRow,
} from './extraction';
import { followDownloads } from './followDownloads';
import { requireSignIn } from './signIn';
import type { AppCommand, AppCommandContext } from './types';
import { DOWNLOADS_SCHEMA } from '../dataSchemas';

const ACTIONS = ['list', 'wait', 'cancel', 'retry', 'clear'] as const;
type Action = (typeof ACTIONS)[number];

const isAction = (word: string): word is Action => (ACTIONS as readonly string[]).includes(word);

/** The panel's "Cancelled by user", told apart from a failure. */
const CANCELLED = 'Cancelled by user';

type Status = 'queued' | 'downloading' | 'processing' | 'completed' | 'failed' | 'cancelled' | 'removed';

interface Row {
  item_id: string;
  session_id: string;
  course_id: string | null;
  course_title: string;
  session_title: string;
  kind: CliQueueItem['kind'];
  source: CliQueueItem['source'];
  yanhe2: { course_id: string; session_id: string } | null;
  status: Status;
  progress: number;
  path: string | null;
  error?: string;
  added_at: string;
  completed_at: string | null;
  extraction: ExtractionRow | null;
}

const ROW_SHAPE =
  '{ item_id, session_id, course_id, course_title, session_title, kind: "screen"|"camera"|"audio"|"subtitles", source: "yanhekt"|"yanhe2", yanhe2: { course_id, session_id }|null, status: RowStatus, progress: 0-100, path: string|null (the file written; null until completed), error?, added_at, completed_at: string|null, extraction: Extraction }';

function statusOf(update: Pick<CliDownloadUpdate, 'state' | 'error'>): Status {
  if (update.state === 'error') return update.error === CANCELLED ? 'cancelled' : 'failed';
  return update.state;
}

/**
 * A row's file is the one the download wrote, as the app reported it when it
 * finished. Until then it is null: the folder is fixed when the download
 * starts, and guessing it from today's setting can name the wrong one.
 */
function rowOf(item: CliQueueItem): Row {
  const status = statusOf(item);
  return {
    item_id: item.itemId,
    session_id: item.sessionId,
    course_id: item.courseId,
    course_title: item.courseTitle,
    session_title: item.sessionTitle,
    kind: item.kind,
    source: item.source,
    yanhe2: item.yanhe2 ? { course_id: item.yanhe2.courseId, session_id: item.yanhe2.sessionId } : null,
    status,
    progress: item.progress,
    path: item.state === 'completed' ? (item.filePath ?? null) : null,
    ...(item.error && status !== 'cancelled' ? { error: item.error } : {}),
    added_at: new Date(item.addedAt).toISOString(),
    completed_at: item.completedAt ? new Date(item.completedAt).toISOString() : null,
    extraction: extractionRow(item.extraction),
  };
}

function rowsText(rows: readonly Row[]): string {
  if (rows.length === 0) return 'The download list is empty.';
  return table(
    ['STATUS', 'DONE', 'KIND', 'SLIDES', 'SESSION', 'LECTURE', 'ITEM'],
    rows.map((r) => [
      r.status,
      `${r.progress}%`,
      r.kind,
      extractionWords(r.extraction),
      r.session_id,
      `${r.course_title} · ${r.session_title}`,
      r.item_id,
    ])
  );
}

/** The rows the arguments name, in panel order. Every argument must match something. */
function select(rows: readonly Row[], selectors: readonly string[], program: string): Row[] {
  const picked = new Set<string>();
  for (const selector of selectors) {
    const exact = rows.find((r) => r.item_id === selector);
    if (exact) {
      picked.add(exact.item_id);
      continue;
    }
    const parsed = parseSessionInput(selector);
    if (parsed.kind !== 'session') {
      throw new CliError('usage', `not an item id, session id or session link: ${selector}`, `Item ids are in '${program} downloads --json'.`);
    }
    const matches = rows.filter((r) => r.session_id === parsed.sessionId);
    if (matches.length === 0) {
      throw new CliError('not_found', `nothing in the download list for session ${parsed.sessionId}`, `Run '${program} downloads' to see the list.`);
    }
    matches.forEach((r) => picked.add(r.item_id));
  }
  return rows.filter((r) => picked.has(r.item_id));
}

async function listRows(ctx: AppCommandContext): Promise<Row[]> {
  const { items } = await ctx.renderer.request('listDownloads', {});
  return items.map(rowOf);
}

const isUnfinished = (r: Row): boolean => r.status === 'queued' || r.status === 'downloading' || r.status === 'processing';

/** Its download is not over, or (with `untilExtracted`) the extraction after it is not. */
const isWaitable = (r: Row, untilExtracted: boolean): boolean =>
  isUnfinished(r) || (untilExtracted && r.status === 'completed' && extractionIsActive(r.extraction));

/** The extraction strip's Cancel, as the panel offers it. */
const extractionCancellable = (r: Row): boolean =>
  !!r.extraction &&
  (r.extraction.state === 'extracting' || r.extraction.state === 'normalizing' || (r.extraction.state === 'pending' && r.status !== 'failed' && r.status !== 'cancelled'));

const labelOf = (r: Row): string => `${r.session_title} (${r.kind})`;

/** Wait for the unsettled ones among `rows`; each row ends up with how it ended. */
async function waitFor(rows: Row[], input: CommandInput, ctx: AppCommandContext, untilExtracted: boolean): Promise<void> {
  const unfinished = rows.filter((r) => isWaitable(r, untilExtracted));
  if (unfinished.length === 0) return;
  const states = await ctx.renderer.request('followDownloads', { itemIds: unfinished.map((r) => r.item_id) });
  states.forEach((state) => ctx.renderer.seedDownload(state));

  const byId = new Map(rows.map((r, index) => [r.item_id, index]));
  const update = (itemId: string, change: Partial<Row>): void => {
    const index = byId.get(itemId);
    if (index !== undefined) rows[index] = { ...rows[index], ...change };
  };
  const following = unfinished.map((r) => ({ itemId: r.item_id, label: r.kind, row: r }));
  await followDownloads(following, ctx, {
    onEnd: (f, end) => {
      const status = statusOf(end);
      const error = status === 'failed' ? end.error || 'download failed' : undefined;
      const filePath = status === 'completed' ? (end.filePath ?? null) : null;
      update(f.itemId, { status, progress: end.progress, path: filePath, extraction: extractionRow(end.extraction), ...(error ? { error } : {}) });
      // Downloaded before the wait began: its path was printed by whoever waited then.
      if (f.row.status === 'completed') return;
      if (status === 'completed') {
        // With --json stdout is the one answer; the path is in its rows.
        if (filePath && !input.json) ctx.term.out(filePath);
      } else {
        ctx.term.info(`${labelOf(f.row)}: ${status === 'failed' ? error : status === 'removed' ? 'removed from the download list' : 'cancelled'}`);
      }
    },
    onExtracted: (f, end) => {
      const extraction = extractionRow(end.extraction);
      update(f.itemId, { extraction });
      const problem = extractionProblem(extraction);
      if (problem) ctx.term.info(`${labelOf(f.row)}: ${problem}`);
      else if (!input.json && extraction?.slides_dir) ctx.term.out(extraction.slides_dir);
    },
    onReset: (reason) => {
      for (const f of following) {
        const index = byId.get(f.itemId);
        if (index === undefined) continue;
        const row = rows[index];
        if (isUnfinished(row)) update(f.itemId, { status: 'failed', error: reason });
        else if (untilExtracted) update(f.itemId, { extraction: extractionCutShort(row.extraction, reason) });
      }
    },
  }, { untilExtracted });
}

/** The run's error when something it waited for did not complete: a download first, then an extraction. */
function failureOf(rows: readonly Row[], untilExtracted: boolean): CliError | undefined {
  const failed = rows.filter((r) => r.status === 'failed' || r.status === 'cancelled' || r.status === 'removed' || isUnfinished(r));
  if (failed.length === 1) {
    const [only] = failed;
    return new CliError('failed', `${labelOf(only)}: ${only.error ?? only.status}`);
  }
  if (failed.length > 1) return new CliError('failed', `${failed.length} downloads did not complete`);
  if (!untilExtracted) return undefined;
  return extractionFailureOf(rows.filter((r) => r.extraction).map((r) => ({ label: labelOf(r), extraction: r.extraction })));
}

type CancelTarget = 'download' | 'extraction' | 'ai_filter';

/**
 * `cancel --extraction`: the extraction strip's Cancel (a waiting, extracting
 * or colour-reducing extraction; the download is kept). `cancel --ai-filter`:
 * the phase bar's Cancel on AI filtering (an LLM classifier running; what it
 * already classified stays done, the rest stay slides, and the extraction
 * still completes). Rows the panel offers no such Cancel for are left alone.
 */
async function cancelExtractions(
  target: Exclude<CancelTarget, 'download'>,
  candidates: readonly Row[],
  all: boolean,
  ctx: AppCommandContext,
): Promise<CommandResult> {
  const eligible = target === 'extraction' ? extractionCancellable : (r: Row): boolean => r.extraction?.post_processing?.ai_cancellable === true;
  const picked = all ? candidates.filter(eligible) : [...candidates];
  const changes =
    picked.length > 0
      ? await ctx.renderer.request('changeExtractions', { action: target === 'extraction' ? 'cancel' : 'cancel_ai', itemIds: picked.map((r) => r.item_id) })
      : [];
  const byId = new Map(changes.map((c) => [c.itemId, c]));
  const items = picked.map((r) => {
    const c = byId.get(r.item_id);
    return c?.changed ? { ...r, extraction: extractionRow(c.extraction), changed: true } : { ...r, changed: false };
  });
  const done = items.filter((i) => i.changed).length;
  const unchanged = items.length - done;
  const what = target === 'extraction' ? 'extraction' : 'AI filtering';
  const nothing = target === 'extraction' ? 'had no extraction waiting or running' : 'had no AI filtering that can be cancelled';
  const text =
    items.length === 0
      ? `No ${what} to cancel.`
      : `Cancelled ${what}: ${done}${unchanged > 0 ? ` (${unchanged} ${nothing})` : ''}.`;
  return { data: { action: 'cancel', target, items }, text };
}

async function serve(input: CommandInput, ctx: AppCommandContext): Promise<CommandResult> {
  const [first, ...rest] = input.positionals;
  const action: Action = first === undefined ? 'list' : isAction(first) ? first : 'list';
  const selectors = first !== undefined && isAction(first) ? rest : input.positionals;
  const all = input.options.all === true;
  const untilExtracted = input.options['wait-extraction'] === true;
  const target: CancelTarget =
    input.options.extraction === true ? 'extraction' : input.options['ai-filter'] === true ? 'ai_filter' : 'download';

  if (first !== undefined && !isAction(first) && !/^\d+$/.test(first) && parseSessionInput(first).kind !== 'session') {
    // A session id or link alone lists that session; any other word is a typo.
    throw new CliError('usage', `unknown action: ${first}`, `Actions: ${ACTIONS.join(', ')}.`);
  }
  if (all && action !== 'cancel' && action !== 'retry') {
    throw new CliError('usage', '--all only applies to cancel and retry');
  }
  if (action === 'clear' && selectors.length > 0) {
    throw new CliError('usage', 'clear takes no arguments; it removes every finished and failed row');
  }
  if ((action === 'cancel' || action === 'retry') && selectors.length === 0 && !all) {
    throw new CliError('usage', `say what to ${action}: item ids, session ids or links, or --all`);
  }
  if (all && selectors.length > 0) {
    throw new CliError('usage', '--all takes no item or session arguments');
  }
  if (untilExtracted && action !== 'wait') throw new CliError('usage', '--wait-extraction only applies to wait');
  if (input.options.extraction === true && input.options['ai-filter'] === true) {
    throw new CliError('usage', '--extraction and --ai-filter do not go together; cancel one at a time');
  }
  if (target !== 'download' && action !== 'cancel') {
    throw new CliError('usage', `--${target === 'extraction' ? 'extraction' : 'ai-filter'} only applies to cancel`);
  }

  // Only a retry reaches Yanhekt (it downloads again); the rest is the panel's own business.
  if (action === 'retry') await requireSignIn(ctx);
  const rows = await listRows(ctx);
  const outputDir = ctx.configService.getConfig().outputDirectory || null;

  switch (action) {
    case 'list': {
      const shown = selectors.length > 0 ? select(rows, selectors, input.program) : rows;
      return { data: { output_dir: outputDir, items: shown }, text: rowsText(shown) };
    }

    case 'wait': {
      // Nothing named: everything unfinished now (not what is queued later).
      const picked = selectors.length > 0 ? select(rows, selectors, input.program) : rows.filter((r) => isWaitable(r, untilExtracted));
      if (picked.length === 0) {
        return { data: { output_dir: outputDir, items: [] }, text: untilExtracted ? 'Nothing is downloading or extracting.' : 'Nothing is downloading.' };
      }
      await waitFor(picked, input, ctx, untilExtracted);
      if (ctx.signal.aborted) throw new CliError('interrupted', 'stopped waiting; the downloads keep going');
      return { data: { output_dir: outputDir, items: picked }, error: failureOf(picked, untilExtracted) };
    }

    case 'cancel':
      if (target !== 'download') return cancelExtractions(target, all ? rows : select(rows, selectors, input.program), all, ctx);
    // falls through

    case 'retry': {
      const eligible = action === 'cancel' ? isUnfinished : (r: Row): boolean => r.status === 'failed' || r.status === 'cancelled';
      const picked = all ? rows.filter(eligible) : select(rows, selectors, input.program);
      const changes =
        picked.length > 0
          ? await ctx.renderer.request('changeDownloads', { action, itemIds: picked.map((r) => r.item_id) })
          : [];
      const byId = new Map(changes.map((c) => [c.itemId, c]));
      const items = picked.map((r) => {
        const c = byId.get(r.item_id);
        if (!c?.changed) return { ...r, changed: false };
        // A cancelled running row turns into the panel's "Cancelled by user".
        const status = statusOf({ state: c.state, error: action === 'cancel' ? CANCELLED : undefined });
        const { error: _error, ...rest } = r;
        return { ...rest, status, progress: action === 'retry' || status === 'cancelled' ? 0 : r.progress, changed: true };
      });
      const done = items.filter((i) => i.changed).length;
      const verb = action === 'cancel' ? 'Cancelled' : 'Queued again';
      const unchanged = items.length - done;
      const text =
        items.length === 0
          ? `Nothing to ${action}.`
          : `${verb}: ${done}${unchanged > 0 ? ` (${unchanged} ${action === 'cancel' ? 'had already finished' : 'had not failed'})` : ''}.`;
      const hints = action === 'retry' && done > 0 ? [`Run '${input.program} downloads wait' to follow them.`] : undefined;
      return { data: { action, target: 'download', items }, text, hints };
    }

    case 'clear': {
      const { removed } = await ctx.renderer.request('clearDownloads', {});
      return { data: { removed }, text: removed === 0 ? 'Nothing to clear.' : `Removed ${removed} finished or failed ${removed === 1 ? 'row' : 'rows'}.` };
    }
  }
}

export const appDownloadsCommand: AppCommand = {
  summary: 'List, wait for, cancel or retry what is in the Download panel',
  args: '[list|wait|cancel|retry|clear] [item, session id or link…]',
  description: [
    'The AutoSlides Download panel, as it is in the window. With no action,',
    'list its rows. Name rows by item id (from --json) or by a Yanhekt session',
    'id or link, which takes every row of that session.',
    '',
    '  list    List the rows (all, or the ones named)',
    '  wait    Wait until the named rows, or everything unfinished, end.',
    '          --wait-extraction also waits for the slide extraction and',
    '          post-processing after each download, failing with',
    '          extraction_failed when one does not complete.',
    '          Ctrl-C stops waiting; the downloads keep going',
    '  cancel  Stop unfinished rows (a waiting row leaves the list); --all for every one.',
    '          --extraction cancels the slide extraction instead (waiting, extracting',
    '          or reducing colours), keeping the download; --ai-filter cancels the',
    '          AI filtering of post-processing (LLM classifier only), keeping what',
    '          it already sorted; each as the Download panel\'s own Cancel does',
    '  retry   Queue failed or cancelled rows again; --all for every one',
    '  clear   Remove every finished and failed row (the panel\'s Clear Completed)',
  ],
  examples: [
    'downloads',
    'downloads --json',
    'downloads wait',
    'downloads wait 850101',
    'downloads cancel 850101',
    'downloads wait --wait-extraction',
    'downloads cancel --extraction 850101',
    'downloads cancel --ai-filter --all',
    'downloads retry --all',
    'downloads clear',
  ],
  options: [
    { long: 'all', description: 'With cancel or retry: every row it applies to' },
    { ...WAIT_EXTRACTION_OPTION, description: 'With wait: also wait for the slide extraction and post-processing after each download' },
    { long: 'extraction', description: 'With cancel: cancel the slide extraction, not the download' },
    { long: 'ai-filter', description: 'With cancel: cancel the AI filtering of post-processing (LLM classifier only)' },
  ],
  positionals: { min: 0, max: Infinity },
  data:
    `list / wait: { output_dir, items: [${ROW_SHAPE}] }; cancel / retry: { action, target: "download"|"extraction"|"ai_filter", items: [Row & { changed: boolean }] }; clear: { removed: number }; ` +
    `RowStatus: "queued"|"downloading"|"processing"|"completed"|"failed"|"cancelled"|"removed"; Extraction: ${EXTRACTION_SHAPE}; PostProcessing: ${POST_PROCESSING_SHAPE}`,
  dataSchema: DOWNLOADS_SCHEMA,
  serve,
};

export { rowOf, select };
