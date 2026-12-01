import type { CliTaskItem, CliTaskState, CliTaskUpdate } from '@common/cliControl'
import type { PostProcessJob } from '@shared/services/postProcessingService'
import type { TaskItem } from '@shared/services/taskQueueService'
import { postProcessingOf } from './cliQueueItems'

// What the command line is told about the Task panel's rows. Pure (types
// only), so it is tested without the queue; every answer is a fresh object of
// primitives, since it crosses IPC (Recurring #1).

export function taskSnapshot(taskId: string, task: TaskItem | undefined, job: PostProcessJob | undefined): CliTaskUpdate {
  if (!task) return { taskId, state: 'removed', progress: 0, slidesDir: null, postProcessing: null }
  const state: CliTaskState = task.status
  return {
    taskId,
    state,
    progress: task.progress,
    ...(task.error ? { error: String(task.error) } : {}),
    slidesDir: task.outputPath ? String(task.outputPath) : null,
    postProcessing: job ? postProcessingOf(job) : null,
  }
}

/** A Yanhekt id as the task holds it: the course page puts 'unknown' where it had none. */
const idOrNull = (id: unknown): string | null => {
  const text = id == null ? '' : String(id)
  return text && text !== 'unknown' ? text : null
}

export function listedTask(task: TaskItem, job: PostProcessJob | undefined): CliTaskItem {
  const yanhe2 = task.yanhe2
    ? { courseId: String(task.yanhe2.session.courseId), sessionId: String(task.yanhe2.session.subId) }
    : task.yanhe2Lecture
      ? { courseId: task.yanhe2Lecture.courseId, sessionId: task.yanhe2Lecture.subId }
      : null
  return {
    ...taskSnapshot(task.id, task, job),
    kind: task.external ? 'server_slides' : 'playback',
    source: yanhe2 ? 'yanhe2' : 'yanhekt',
    yanhe2,
    sessionId: idOrNull(task.sessionId) ?? '',
    courseId: idOrNull(task.courseId),
    courseTitle: task.courseTitle,
    sessionTitle: task.sessionTitle,
    addedAt: task.createdAt,
    completedAt: task.completedAt ?? null,
  }
}

/** The panel's Remove: offered on every task but a running one. */
export const taskRemovable = (task: TaskItem): boolean => task.status !== 'in_progress'
