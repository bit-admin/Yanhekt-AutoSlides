import { queueErrorText } from '@common/recordingProblems'
import type {
  CliDownloadState,
  CliDownloadUpdate,
  CliExtraction,
  CliPostProcessing,
  CliQueueItem,
} from '@common/cliControl'
import type { DownloadItem } from '@shared/services/downloadService'
import type { PostProcessJob } from '@shared/services/postProcessingService'

// Which Download panel rows the command line sees, and what it is told about
// them. Pure (types only), so it is tested without the queue.

/** The post-processing job of a row, if it has one (the panel finds it by the row's id). */
export type JobOf = (itemId: string) => PostProcessJob | undefined

const PHASES = { phase1: 'duplicates', phase2: 'exclusions', phase3: 'ai' } as const

const JOB_STATES: Record<PostProcessJob['status'], CliPostProcessing['state']> = {
  queued: 'queued',
  processing: 'running',
  completed: 'completed',
  failed: 'failed',
}

/** The phase bar's Cancel: shown while an LLM classifier runs phase 3 (`PostProcessingService.cancelJob`). */
export const aiCancellable = (job: PostProcessJob | undefined): job is PostProcessJob =>
  !!job && job.status === 'processing' && job.classifierMode === 'llm' && job.progress.phase === 'phase3' && !job.cancelRequested

/**
 * The extraction strip's Cancel: shown while the extraction waits, runs or
 * reduces colours, never for a row whose download failed (the strip is hidden
 * then) and not once post-processing started (that has its own Cancel on AI).
 */
export const extractionCancellable = (item: DownloadItem): boolean => {
  const status = item.extractionStatus
  if (status === 'pending') return item.status !== 'error'
  return status === 'extracting' || status === 'normalizing'
}

/** A post-processing job, as primitives (a download row's or a task's). */
export function postProcessingOf(job: PostProcessJob): CliPostProcessing {
  const p = job.progress
  const phase = p.phase === 'phase1' || p.phase === 'phase2' || p.phase === 'phase3' ? PHASES[p.phase] : null
  const running = job.status === 'processing' && phase !== null
  const error = job.status === 'failed' ? job.errors[0]?.message : undefined
  return {
    state: JOB_STATES[job.status],
    phase: job.status === 'processing' ? phase : null,
    done: running ? p.currentIndex : 0,
    total: running ? p.total : 0,
    removed: { duplicates: p.duplicatesRemoved, excluded: p.excludedRemoved, ai: p.aiFiltered },
    failed: p.failed,
    aiCancellable: aiCancellable(job),
    aiCancelRequested: job.cancelRequested === true,
    ...(error ? { error: String(error) } : {}),
  }
}

/** A row's extraction, as primitives; null when none was taken. */
export function extractionOf(item: DownloadItem, job: PostProcessJob | undefined): CliExtraction | null {
  const status = item.extractionStatus
  if (!status || status === 'none') return null
  return {
    state: status,
    progress: item.extractionProgress ?? 0,
    ...(item.extractionError ? { error: queueErrorText(String(item.extractionError)) } : {}),
    slidesDir: item.slidesDir ? String(item.slidesDir) : null,
    postProcessing: job ? postProcessingOf(job) : null,
  }
}

// Read off the queue's reactive item into a fresh object of primitives: it
// crosses IPC (Recurring #1).
export function snapshot(itemId: string, item: DownloadItem | undefined, jobOf: JobOf = () => undefined): CliDownloadUpdate {
  if (!item) return { itemId, state: 'removed', progress: 0, extraction: null }
  const state: CliDownloadState = item.status
  return {
    itemId,
    state,
    progress: item.progress,
    ...(item.error ? { error: item.error } : {}),
    ...(state === 'completed' && item.filePath ? { filePath: String(item.filePath) } : {}),
    extraction: extractionOf(item, jobOf(itemId)),
  }
}

export type CliItem = DownloadItem & { videoType: CliQueueItem['kind'] }

/**
 * The command line sees recordings, from Yanhekt or Yanhe 2.0, and Yanhe 2.0
 * subtitles: never the Developer page's media, which is not listed, followed
 * or changed from there. Clear Completed is the panel's own button and clears
 * every finished row.
 */
export const isCliItem = (item: DownloadItem): item is CliItem => !item.devMedia

// A whole row, again as primitives only.
export function listed(item: CliItem, jobOf: JobOf = () => undefined): CliQueueItem {
  return {
    ...snapshot(item.id, item, jobOf),
    kind: item.videoType,
    source: item.yanhe2 ? 'yanhe2' : 'yanhekt',
    yanhe2: item.yanhe2 ? { courseId: String(item.yanhe2.courseId), sessionId: String(item.yanhe2.subId) } : null,
    name: item.name,
    sessionId: String(item.sessionId),
    courseId: item.courseId != null ? String(item.courseId) : null,
    courseTitle: item.courseTitle,
    sessionTitle: item.sessionTitle,
    addedAt: item.addedAt,
    completedAt: item.completedAt ?? null,
  }
}
