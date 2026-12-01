// Slide extraction and post-processing after an app download, as the command
// line tells them: the panel's extraction strip and phase bar in answer fields,
// status lines and errors. Whether a row is extracted is the app's settings'
// call (`extract_after_download`, `post_process_after_extraction`); the
// commands only report it, wait for it (`--wait-extraction`) and cancel it as
// the panel's buttons do. Pure.
import type { CliExtraction, CliExtractionPlan, CliPostProcessing } from '@common/cliControl';
import { CliError } from '../errors';

export interface PostProcessingRow {
  state: 'queued' | 'running' | 'completed' | 'failed';
  phase: 'duplicates' | 'exclusions' | 'ai' | null;
  done: number;
  total: number;
  removed: { duplicates: number; excluded: number; ai: number };
  failed: number;
  ai_cancellable: boolean;
  ai_cancel_requested: boolean;
  error?: string;
}

export interface ExtractionRow {
  state: CliExtraction['state'];
  progress: number;
  error?: string;
  slides_dir: string | null;
  post_processing: PostProcessingRow | null;
}

export type ExtractionPlanRow =
  | { will_extract: true; post_process: boolean }
  | { will_extract: false; reason: Extract<CliExtractionPlan, { willExtract: false }>['reason'] };

export const EXTRACTION_SHAPE =
  '{ state: "pending"|"extracting"|"normalizing"|"post_processing"|"completed"|"error"|"cancelled", progress: 0-100, error?, ' +
  'slides_dir: string|null, post_processing: PostProcessing }|null';

export const EXTRACTION_PLAN_SHAPE =
  '{ will_extract: true, post_process: boolean } | { will_extract: false, reason: "not_screen"|"setting_off"|"extractor_not_ready"|"not_taken" }';

export const WAIT_EXTRACTION_OPTION = {
  long: 'wait-extraction',
  description: 'Also wait for the slide extraction and post-processing the app runs after a screen download (when its settings say so)',
} as const;

export const POST_PROCESSING_SHAPE =
  '{ state: "queued"|"running"|"completed"|"failed", phase: "duplicates"|"exclusions"|"ai"|null, done, total, removed: { duplicates, excluded, ai }, failed, ai_cancellable, ai_cancel_requested, error? }|null';

export function postProcessingRow(pp: CliPostProcessing | null): PostProcessingRow | null {
  if (!pp) return null;
  return {
    state: pp.state,
    phase: pp.phase,
    done: pp.done,
    total: pp.total,
    removed: { ...pp.removed },
    failed: pp.failed,
    ai_cancellable: pp.aiCancellable,
    ai_cancel_requested: pp.aiCancelRequested,
    ...(pp.error ? { error: pp.error } : {}),
  };
}

export function extractionRow(extraction: CliExtraction | null): ExtractionRow | null {
  if (!extraction) return null;
  return {
    state: extraction.state,
    progress: extraction.progress,
    ...(extraction.error ? { error: extraction.error } : {}),
    slides_dir: extraction.slidesDir,
    post_processing: postProcessingRow(extraction.postProcessing),
  };
}

/** What the post-processing is doing, in a few words; null when none is running or waiting. */
export function postProcessingWords(pp: PostProcessingRow | null): string | null {
  if (!pp || pp.state === 'completed' || pp.state === 'failed') return null;
  if (pp.state === 'queued' || !pp.phase) return 'waiting to post-process';
  const cancelling = pp.ai_cancel_requested && pp.phase === 'ai' ? ' (cancelling)' : '';
  return `${PHASE_NAMES[pp.phase]} ${pp.done}/${pp.total}${cancelling}`;
}

export function planRow(plan: CliExtractionPlan): ExtractionPlanRow {
  return plan.willExtract ? { will_extract: true, post_process: plan.postProcess } : { will_extract: false, reason: plan.reason };
}

const PHASE_NAMES = { duplicates: 'removing duplicates', exclusions: 'exclusion list', ai: 'AI filtering' } as const;

/** What the extraction is doing, in a few words; for a status line or a table cell. */
export function extractionWords(extraction: ExtractionRow | null): string {
  if (!extraction) return '-';
  switch (extraction.state) {
    case 'pending':
      return 'waiting';
    case 'extracting':
      return `extracting ${extraction.progress}%`;
    case 'normalizing':
      return 'reducing colours';
    case 'post_processing': {
      const pp = extraction.post_processing;
      return pp?.state === 'running' && pp.phase ? (postProcessingWords(pp) ?? 'post-processing') : 'post-processing';
    }
    case 'completed':
      return 'done';
    case 'error':
      return 'failed';
    case 'cancelled':
      return 'cancelled';
  }
}

/** One status line for an item whose download is over and whose slides are not. */
export function extractionStatusLine(extraction: ExtractionRow | null, label: string): string {
  if (!extraction || extraction.state === 'pending') return `Waiting to extract slides (${label})…`;
  if (extraction.state === 'extracting') return `Extracting slides (${label})  ${extraction.progress}%`;
  if (extraction.state === 'normalizing') return `Reducing slide colours (${label})…`;
  const pp = extraction.post_processing;
  if (!pp || pp.state === 'queued' || !pp.phase) return `Waiting to post-process slides (${label})…`;
  return `Post-processing slides (${label}): ${extractionWords(extraction)}`;
}

const REASONS: Record<Extract<ExtractionPlanRow, { will_extract: false }>['reason'], string> = {
  not_screen: 'only screen recordings are extracted',
  setting_off: 'extract_after_download is off',
  extractor_not_ready: 'the C++ extractor is not installed or did not verify (Settings > Download & Playback)',
  not_taken: 'it was already in the download list, queued without extraction',
};

/**
 * One line per run about what follows the downloads: said when slides will be
 * extracted, and with `--wait-extraction` also why a screen row will not be.
 */
export function planNotice(plans: readonly ExtractionPlanRow[], waiting: boolean): string[] {
  const lines: string[] = [];
  const taken = plans.filter((p): p is Extract<ExtractionPlanRow, { will_extract: true }> => p.will_extract);
  if (taken.length > 0) {
    const then = taken.some((p) => p.post_process) ? ', then post-processed' : '';
    lines.push(`Slides will be extracted after the download${then}${waiting ? '.' : ' (--wait-extraction waits for them).'}`);
  }
  if (waiting) {
    const reasons = new Set(plans.flatMap((p) => (p.will_extract || p.reason === 'not_screen' ? [] : [p.reason])));
    for (const reason of reasons) lines.push(`No slides will be extracted for a screen recording: ${REASONS[reason]}.`);
    if (taken.length === 0 && reasons.size === 0 && plans.length > 0) lines.push(`No slides will be extracted: ${REASONS.not_screen}.`);
  }
  return lines;
}

const ACTIVE: ReadonlySet<ExtractionRow['state']> = new Set(['pending', 'extracting', 'normalizing', 'post_processing']);

/** Still to come or running. */
export const extractionIsActive = (extraction: ExtractionRow | null | undefined): boolean => !!extraction && ACTIVE.has(extraction.state);

/**
 * An extraction the renderer took with it (a reload clears the panel) ends
 * there: it will not finish.
 */
export function extractionCutShort<T extends ExtractionRow | null | undefined>(extraction: T, reason: string): T | ExtractionRow {
  if (!extraction || !ACTIVE.has(extraction.state)) return extraction;
  return { ...extraction, state: 'error', error: reason };
}

/** How a settled extraction reads in a line of its own, or null when it produced slides. */
export function extractionProblem(extraction: ExtractionRow | null): string | null {
  if (!extraction) return null;
  if (extraction.state === 'error') return `slide extraction failed: ${extraction.error || 'unknown error'}`;
  if (extraction.state === 'cancelled') return extraction.error ? `slide extraction did not run: ${extraction.error}` : 'slide extraction was cancelled';
  return null;
}

/**
 * The run's error when every download it followed completed but an extraction
 * it waited for did not end with slides. `labels` name the rows.
 */
export function extractionFailureOf(rows: ReadonlyArray<{ label: string; extraction: ExtractionRow | null }>): CliError | undefined {
  const failed = rows.flatMap((r) => {
    const problem = extractionProblem(r.extraction);
    return problem ? [{ label: r.label, problem }] : [];
  });
  if (failed.length === 0) return undefined;
  if (failed.length === 1) return new CliError('extraction_failed', `${failed[0].label}: ${failed[0].problem}`);
  return new CliError('extraction_failed', `${failed.length} slide extractions did not complete`);
}
