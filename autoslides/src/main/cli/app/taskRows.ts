// The Task panel as the command line tells it: rows, the fields a followed
// task reports, status lines, and the run's error. Shared by `extract`,
// `yanhe2 extract` and `tasks`. Pure.
import type { CliTaskItem, CliTaskUpdate } from '@common/cliControl';
import { CliError, type CliErrorCode } from '../errors';
import { POST_PROCESSING_SHAPE, postProcessingRow, postProcessingWords, type PostProcessingRow } from './extraction';

/** A task's state; the panel's `error` reads `failed`. */
export type TaskStatus = 'queued' | 'in_progress' | 'completed' | 'failed' | 'removed';

/** What a followed task reports. */
export interface TaskFields {
  status: TaskStatus;
  progress: number;
  error?: string;
  slides_dir: string | null;
  post_processing: PostProcessingRow | null;
}

export interface TaskRow extends TaskFields {
  task_id: string;
  kind: CliTaskItem['kind'];
  source: CliTaskItem['source'];
  yanhe2: { course_id: string; session_id: string } | null;
  session_id: string;
  course_id: string | null;
  course_title: string;
  session_title: string;
  added_at: string;
  completed_at: string | null;
}

export const TASK_ROW_SHAPE =
  '{ task_id, kind: "playback"|"server_slides", source: "yanhekt"|"yanhe2", yanhe2: { course_id, session_id }|null, session_id, course_id: string|null, ' +
  'course_title, session_title, status: "queued"|"in_progress"|"completed"|"failed"|"removed", progress: 0-100, error?, slides_dir: string|null, ' +
  `post_processing: PostProcessing, added_at, completed_at: string|null }; PostProcessing: ${POST_PROCESSING_SHAPE}`;

export function taskFields(update: CliTaskUpdate): TaskFields {
  return {
    status: update.state === 'error' ? 'failed' : update.state,
    progress: update.progress,
    ...(update.error ? { error: update.error } : {}),
    slides_dir: update.slidesDir,
    post_processing: postProcessingRow(update.postProcessing),
  };
}

export function taskRow(item: CliTaskItem): TaskRow {
  return {
    task_id: item.taskId,
    kind: item.kind,
    source: item.source,
    yanhe2: item.yanhe2 ? { course_id: item.yanhe2.courseId, session_id: item.yanhe2.sessionId } : null,
    session_id: item.sessionId,
    course_id: item.courseId,
    course_title: item.courseTitle,
    session_title: item.sessionTitle,
    ...taskFields(item),
    added_at: new Date(item.addedAt).toISOString(),
    completed_at: item.completedAt ? new Date(item.completedAt).toISOString() : null,
  };
}

/** Running or waiting: the task, or the post-processing after it. */
export const taskIsActive = (task: Pick<TaskFields, 'status' | 'post_processing'>): boolean =>
  task.status === 'queued' ||
  task.status === 'in_progress' ||
  task.post_processing?.state === 'queued' ||
  task.post_processing?.state === 'running';

/** What a task is doing, in a few words; for a status line or a table cell. */
export function taskWords(task: Pick<TaskFields, 'status' | 'progress' | 'post_processing'>, kind: CliTaskItem['kind'] = 'playback'): string {
  const pp = postProcessingWords(task.post_processing);
  if (pp && task.status === 'completed') return pp;
  switch (task.status) {
    case 'queued':
      return 'waiting';
    case 'in_progress':
      return `${kind === 'server_slides' ? 'saving server slides' : 'extracting'} ${task.progress}%`;
    case 'completed':
      return task.post_processing?.state === 'failed' ? 'post-processing failed' : 'done';
    case 'failed':
      return 'failed';
    case 'removed':
      return 'removed';
  }
}

/** One status line for a followed task. */
export function taskStatusLine(task: Pick<TaskFields, 'status' | 'progress' | 'post_processing'>, kind: CliTaskItem['kind'], label: string): string {
  if (task.status === 'queued') return `Waiting in the task list (${label})…`;
  if (task.status === 'in_progress') {
    return kind === 'server_slides' ? `Saving server slides (${label})  ${task.progress}%` : `Extracting slides (${label})  ${task.progress}%`;
  }
  const pp = postProcessingWords(task.post_processing);
  return pp ? `Post-processing slides (${label}): ${pp}` : `Finishing (${label})…`;
}

/** How a settled task reads in a line of its own, or null when it produced slides. */
export function taskProblem(task: Pick<TaskFields, 'status' | 'error' | 'post_processing'>): { code: CliErrorCode; message: string } | null {
  if (task.status === 'failed') return { code: 'extraction_failed', message: `slide extraction failed: ${task.error || 'unknown error'}` };
  if (task.status === 'removed') return { code: 'failed', message: 'removed from the task list in AutoSlides' };
  if (task.post_processing?.state === 'failed') {
    return { code: 'extraction_failed', message: `post-processing failed: ${task.post_processing.error || 'unknown error'}` };
  }
  return null;
}

/** The run's error when a task it waited for did not end with slides: one reason keeps its code, a mix is `failed`. */
export function taskFailureOf(rows: ReadonlyArray<{ label: string; task: Pick<TaskFields, 'status' | 'error' | 'post_processing'> }>): CliError | undefined {
  const failed = rows.flatMap((r) => {
    const problem = taskProblem(r.task);
    return problem ? [{ label: r.label, ...problem }] : [];
  });
  if (failed.length === 0) return undefined;
  if (failed.length === 1) return new CliError(failed[0].code, `${failed[0].label}: ${failed[0].message}`);
  const codes = new Set(failed.map((f) => f.code));
  return new CliError(codes.size === 1 ? failed[0].code : 'failed', `${failed.length} slide extractions did not complete`);
}
