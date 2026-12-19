// `autoslides download`: put recorded sessions in the app's Download panel and
// follow them until they finish.
//
// Unlike `yhdl download`, which fetches the files itself, anonymously, on the
// route its own flags choose, everything here is the app's: its signed-in
// account, its network settings (route, prefer-anonymous), its output folder,
// and the queue itself — concurrency, auto-extraction, the panel's rows. The
// files are found and named the same way, so `--dry-run` and the skip of a
// file that is already there behave as in the terminal.
//
// Slide extraction after a screen download is the app's settings' call too;
// `--wait-extraction` also waits for it and reports how it ended.
//
// Ctrl-C in the terminal only stops waiting; what was queued keeps going.
import fs from 'node:fs';
import { isExtractionActive, type CliDownloadUpdate } from '@common/cliControl';
import { isDownloaded } from '@main/infra/unfinishedVideo';
import {
  ITEM_SHAPE,
  STREAM_OPTION,
  collectTargets,
  failureOf,
  itemBase,
  missingStreamMessage,
  plannedFile,
  resolveLecture,
  resolveStreamUrl,
  streamsOf,
  unresolvedItem,
  type CliStream,
  type Item,
  type Lecture,
} from '../downloadPlan';
import { CliError } from '../errors';
import type { CommandInput, CommandResult } from '../types';
import {
  EXTRACTION_PLAN_SHAPE,
  EXTRACTION_SHAPE,
  POST_PROCESSING_SHAPE,
  WAIT_EXTRACTION_OPTION,
  extractionFailureOf,
  extractionProblem,
  extractionCutShort,
  extractionRow,
  planNotice,
  planRow,
  type ExtractionPlanRow,
  type ExtractionRow,
} from './extraction';
import { followDownloads, type Followed } from './followDownloads';
import { requireSignIn } from './signIn';
import type { AppCommand, AppCommandContext } from './types';
import { DOWNLOAD_SCHEMA_APP } from '../dataSchemas';

/** A row of the answer: the terminal's, plus what the app said about extraction. */
type AppItem = Item & {
  /** Rows the app queued or already had: whether slides will be extracted after the download. */
  extraction_plan?: ExtractionPlanRow;
  /** Rows the app queued or already had: the extraction, as last seen. */
  extraction?: ExtractionRow | null;
};

/** An item the app is downloading for this command. */
interface Following extends Followed {
  /** Its row in `items`. */
  index: number;
  stream: CliStream;
  filePath: string;
}

export function outputDirOf(ctx: Pick<AppCommandContext, 'configService'>): string {
  // Not created here, as in the terminal: a missing folder is usually a disconnected drive.
  const dir = ctx.configService.getConfig().outputDirectory;
  if (!dir || !fs.existsSync(dir)) {
    throw new CliError(
      'failed',
      `the AutoSlides output folder is not available (${dir || 'not set'})`,
      'Choose one in Settings > General > Output Directory, or reconnect its drive.'
    );
  }
  return dir;
}

function finalItem(item: AppItem, follow: Following, update: CliDownloadUpdate): AppItem {
  const extraction = extractionRow(update.extraction);
  // The app's own word for where the file went; the planned path only if it gave none.
  if (update.state === 'completed') return { ...item, status: 'downloaded', path: update.filePath ?? follow.filePath, extraction };
  const message =
    update.state === 'removed' ? 'removed from the download list in AutoSlides' : update.error || 'download failed';
  return { ...item, status: 'failed', path: null, error: { code: 'failed', message }, extraction };
}

const labelOf = (item: Pick<Item, 'session_title' | 'session_id' | 'stream'>): string =>
  `${item.session_title ?? item.session_id} (${item.stream ?? 'screen'})`;

/** Wait for every followed item to end, recording how each one ended in `items`. */
function follow(following: Following[], items: AppItem[], input: CommandInput, ctx: AppCommandContext, untilExtracted: boolean): Promise<void> {
  return followDownloads(following, ctx, {
    onEnd: (f, update) => {
      const item = finalItem(items[f.index], f, update);
      items[f.index] = item;
      if (item.status === 'downloaded') {
        if (!input.json && item.path) ctx.term.out(item.path);
      } else {
        ctx.term.info(`${labelOf(item)}: ${item.error?.message}`);
      }
    },
    onExtracted: (f, update) => {
      const extraction = extractionRow(update.extraction);
      items[f.index] = { ...items[f.index], extraction };
      const problem = extractionProblem(extraction);
      if (problem) ctx.term.info(`${labelOf(items[f.index])}: ${problem}`);
      else if (!input.json && extraction?.slides_dir) ctx.term.out(extraction.slides_dir);
    },
    onReset: (reason) => {
      for (const f of following) {
        const item = items[f.index];
        if (item.status === 'queued') {
          items[f.index] = { ...item, status: 'failed', path: null, error: { code: 'failed', message: reason } };
        } else if (untilExtracted) {
          items[f.index] = { ...item, extraction: extractionCutShort(item.extraction, reason) };
        }
      }
    },
  }, { untilExtracted });
}

/** The run's error: a download that failed first, then an extraction waited for. */
export function appFailureOf(items: readonly AppItem[], waitedForExtraction: boolean): ReturnType<typeof failureOf> {
  const failed = failureOf(items);
  if (failed || !waitedForExtraction) return failed;
  return extractionFailureOf(
    items.filter((i) => i.status === 'downloaded' && i.extraction).map((i) => ({ label: labelOf(i), extraction: i.extraction ?? null }))
  );
}

async function serve(input: CommandInput, ctx: AppCommandContext): Promise<CommandResult> {
  const streams = streamsOf(input);
  const force = input.options.force === true;
  const dryRun = input.options['dry-run'] === true;
  const wait = input.options['no-wait'] !== true;
  const untilExtracted = input.options['wait-extraction'] === true;
  if (untilExtracted && !wait) throw new CliError('usage', '--wait-extraction and --no-wait do not go together');

  const { token } = await requireSignIn(ctx);
  const outputDir = outputDirOf(ctx);
  const { targets, skipped } = await collectTargets(input, {
    apiClient: ctx.apiClient,
    lookupToken: token,
    listToken: () => token,
    notice: ctx.term.info,
  });
  const items: AppItem[] = [...skipped];
  const following: Following[] = [];
  const many = targets.length > 1;

  for (const [index, target] of targets.entries()) {
    if (ctx.signal.aborted) break;
    let lecture: Lecture;
    try {
      lecture = await resolveLecture(target, ctx.apiClient, token);
    } catch (error) {
      if (ctx.signal.aborted) break;
      const item = unresolvedItem(target.sessionId, error);
      ctx.term.info(`${target.sessionId}: ${item.error?.message}`);
      items.push(item);
      continue;
    }

    ctx.term.info(`${many ? `[${index + 1}/${targets.length}] ` : ''}${lecture.course.title} · ${lecture.session.title}`);

    for (const stream of streams) {
      // Each stream queues something new: nothing more once the client has left.
      // What is already queued keeps going in the app.
      if (ctx.signal.aborted) break;
      const base = itemBase(target, lecture, stream);
      // The panel finds the mic address again when the row starts; asked here
      // only so a session without one is reported instead of failing in the panel.
      if (!(await resolveStreamUrl(lecture, stream, ctx.apiClient, token))) {
        if (ctx.signal.aborted) break;
        const message = missingStreamMessage(stream);
        ctx.term.info(message);
        items.push({ ...base, status: 'failed', path: null, error: { code: 'no_recording', message } });
        continue;
      }

      const { filePath } = plannedFile(outputDir, lecture, stream);
      if (!force && isDownloaded(filePath)) {
        ctx.term.info('Already downloaded. Use --force to queue it again.');
        items.push({ ...base, status: 'skipped', path: filePath });
        if (!input.json) ctx.term.out(filePath);
        continue;
      }
      if (dryRun) {
        items.push({ ...base, status: 'planned', path: filePath });
        if (!input.json) ctx.term.out(filePath);
        continue;
      }

      const queued = await ctx.renderer.request('queueDownload', {
        lecture: { session: lecture.session, course: lecture.course },
        stream,
      });
      if ('blocked' in queued) {
        // A row the command line does not see: reported, never followed.
        const message = 'AutoSlides already has this recording in a download row the command line cannot follow';
        ctx.term.info(message);
        items.push({ ...base, status: 'failed', path: null, error: { code: 'failed', message } });
        continue;
      }
      if (!queued.added) ctx.term.info('Already in the download list in AutoSlides; following that one.');
      const { added: _added, extractionPlan, ...update } = queued;
      const plan = { extraction_plan: planRow(extractionPlan), extraction: extractionRow(update.extraction) };
      // Downloaded already: followed only for the extraction still to come.
      if (update.state === 'completed' && !(untilExtracted && isExtractionActive(update))) {
        items.push({ ...base, status: 'downloaded', path: update.filePath ?? filePath, ...plan });
        if (!input.json) ctx.term.out(update.filePath ?? filePath);
        continue;
      }
      ctx.renderer.seedDownload(update);
      following.push({ index: items.length, itemId: update.itemId, label: stream, stream, filePath });
      items.push({ ...base, status: 'queued', path: filePath, ...plan });
    }
  }

  const plans = items.flatMap((i) => (i.extraction_plan ? [i.extraction_plan] : []));
  planNotice(plans, untilExtracted).forEach((line) => ctx.term.info(line));

  const data = { output_dir: outputDir, dry_run: dryRun, waited: wait, items };
  if (!wait) {
    const hints = following.length > 0 ? ['Queued in AutoSlides; the Download panel shows its progress.'] : undefined;
    return { data, hints, error: failureOf(items) };
  }
  await follow(following, items, input, ctx, untilExtracted);
  return { data, error: appFailureOf(items, untilExtracted) };
}

export const appDownloadCommand: AppCommand = {
  summary: 'Download recorded sessions through the app\'s Download panel',
  args: '<session link or id…>',
  description: [
    'Queue recorded Yanhekt lectures in the AutoSlides Download panel and wait',
    'until they finish. The app\'s account, network settings, output folder and',
    'auto-extraction apply. Ctrl-C stops waiting; the downloads keep going.',
    'When the app extracts slides after a screen download (config',
    'extract_after_download), --wait-extraction also waits for that and its',
    'post-processing, prints the slides folder, and fails with',
    'extraction_failed when one does not complete.',
    'With --stream audio, queue the classroom mic track (.aac) instead; only some',
    'rooms record one, and a session without it fails with no_recording.',
    '',
    'Give one or more session ids or session links (https://www.yanhekt.cn/session/<id>),',
    'or "-" to read them from stdin. A bare number is always a session id.',
    'To queue every recorded session of a course, use --course with its id or link.',
  ],
  examples: [
    'download https://www.yanhekt.cn/session/850101',
    'download 850101 850102 --stream both',
    'download --course 70101 --stream audio',
    'download --course 70101 --dry-run',
    'download --course 70101 --no-wait --json',
    'download 850101 --wait-extraction',
  ],
  options: [
    STREAM_OPTION,
    { long: 'course', value: 'course', description: 'Every recorded session of this course (id or link)' },
    { long: 'dry-run', description: 'Resolve everything and print the files it would write; queue nothing' },
    { long: 'force', short: 'f', description: 'Queue it even if the file is already in the output folder' },
    { long: 'no-wait', description: 'Return once queued instead of waiting for the downloads' },
    WAIT_EXTRACTION_OPTION,
  ],
  positionals: { min: 0, max: Infinity },
  data:
    `{ output_dir, dry_run, waited, items: [${ITEM_SHAPE.replace(/ }$/, '')}, extraction_plan?: ExtractionPlan, extraction?: Extraction }] }; ` +
    'ItemStatus: "downloaded"|"skipped"|"planned"|"queued"|"failed"; extraction_plan and extraction on rows the app queued or already had; ' +
    `ExtractionPlan: ${EXTRACTION_PLAN_SHAPE}; Extraction: ${EXTRACTION_SHAPE}; PostProcessing: ${POST_PROCESSING_SHAPE}`,
  dataSchema: DOWNLOAD_SCHEMA_APP,
  serve,
};
