import { watch } from 'vue'
import {
  isFinalDownloadState,
  isSettled,
  isTaskSettled,
  type CliControlRequest,
  type CliDownloadUpdate,
  type CliExtractionChange,
  type CliQueueChange,
  type CliQueued,
  type CliTaskChange,
  type CliTaskQueued,
  type CliTaskUpdate,
  type CliYanhe2TaskRefusal,
  type CliYanhe2Queue,
  type CliYanhe2SubtitleQueue,
} from '@common/cliControl'
import { tokenManager, whenStartupAuthSettled } from '@shared/services/authService'
import { DownloadService, type DownloadItem, type DownloadQueueAddResult } from '@shared/services/downloadService'
import { ExtractionQueue } from '@shared/services/extractionQueueService'
import { PostProcessingService } from '@shared/services/postProcessingService'
import { TaskQueue, type TaskItem, type TaskQueueAddResult } from '@shared/services/taskQueueService'
import type { Yanhe2CalendarSession } from '@common/yanhe2Calendar'
import { createLogger } from '@shared/utils/logger'
import {
  aiCancellable,
  extractionCancellable,
  extractionOf,
  isCliItem,
  listed,
  snapshot as snapshotOf,
  type CliItem,
  type JobOf,
} from './cliQueueItems'
import { listedTask, taskRemovable, taskSnapshot } from './cliTaskItems'
import { countOutputFolderWork } from './outputFolderWork'
import { queueSessionDownload, queueSessionTask } from './queueSessionDownload'

const log = createLogger('CliControl')

// The panel finds a row's post-processing job by the row's id (its taskId).
const jobOf: JobOf = (itemId) => PostProcessingService.getJobByTaskId(itemId)

const snapshot = (itemId: string, item: DownloadItem | undefined): CliDownloadUpdate => snapshotOf(itemId, item, jobOf)

const findItem = (itemId: string): DownloadItem | undefined =>
  DownloadService.downloadItems.find((item) => item.id === itemId)

// Only the rows the command line may see (`isCliItem`).
const findCliItem = (itemId: string): CliItem | undefined => {
  const item = findItem(itemId)
  return item && isCliItem(item) ? item : undefined
}

/** What the Yanhe 2.0 domain answers when asked for a lecture's task (`yanhe2SlideSave.askYanhe2Task`). */
type Yanhe2TaskAnswer =
  | { kind: 'added'; taskId: string; method: 'server_slides' | 'playback' }
  | { kind: 'already_queued'; taskId: string }
  | { kind: CliYanhe2TaskRefusal['refused']; extraction?: true }

/** What `autoslides yanhe2` needs from the Yanhe 2.0 and account domains. */
export interface CliYanhe2Side {
  whenSessionSettled: () => Promise<void>
  queueStream: (request: CliYanhe2Queue) => DownloadQueueAddResult
  queueSubtitles: (request: CliYanhe2SubtitleQueue) => DownloadQueueAddResult
  queueTask: (request: { account: string; courseId: string; subId: string }, session: Yanhe2CalendarSession, serverOnly: boolean) => Promise<Yanhe2TaskAnswer>
}

const findTask = (taskId: string): TaskItem | undefined => TaskQueue.getTask(taskId) ?? undefined
const taskUpdate = (taskId: string): CliTaskUpdate => taskSnapshot(taskId, findTask(taskId), TaskQueue.getPostProcessJob(taskId))

// The Task panel's per-row buttons, applied to one task.
function changeTask(action: 'remove' | 'cancel_ai', taskId: string): CliTaskChange {
  const task = findTask(taskId)
  if (!task) return { taskId, changed: false, task: taskUpdate(taskId) }
  let changed = false
  if (action === 'remove') {
    if (taskRemovable(task)) {
      TaskQueue.removeTask(taskId)
      changed = true
    }
  } else {
    const job = TaskQueue.getPostProcessJob(taskId)
    if (aiCancellable(job)) {
      PostProcessingService.cancelJob(job.id)
      changed = job.cancelRequested === true
    }
  }
  return { taskId, changed, task: taskUpdate(taskId) }
}

// The panel's per-row buttons, applied to one item.
function change(action: 'cancel' | 'retry', itemId: string): CliQueueChange {
  const before = findCliItem(itemId)
  if (!before) return { itemId, changed: false, state: 'removed' }
  const wasFinal = isFinalDownloadState(before.status)
  if (action === 'cancel' && !wasFinal) DownloadService.removeFromQueue(itemId)
  else if (action === 'retry' && before.status === 'error') DownloadService.retryDownload(itemId)
  else return { itemId, changed: false, state: before.status }
  return { itemId, changed: true, state: snapshot(itemId, findItem(itemId)).state }
}

// The extraction strip's Cancel and the phase bar's Cancel on AI, applied to one item.
async function changeExtraction(action: 'cancel' | 'cancel_ai', itemId: string): Promise<CliExtractionChange> {
  const item = findCliItem(itemId)
  if (!item) return { itemId, changed: false, extraction: null }
  let changed = false
  if (action === 'cancel') {
    if (extractionCancellable(item)) changed = await ExtractionQueue.cancelExtraction(itemId)
  } else {
    const job = jobOf(itemId)
    if (aiCancellable(job)) {
      PostProcessingService.cancelJob(job.id)
      changed = job.cancelRequested === true
    }
  }
  const after = findItem(itemId)
  return { itemId, changed, extraction: after ? extractionOf(after, jobOf(itemId)) : null }
}

/**
 * The renderer's side of `autoslides` commands (`@common/cliControl`): answer
 * main's questions, and report every item queued for a command until it
 * settles (its download over, and the slide extraction after it, if any).
 * Installed once by App.vue, which hands in the Yanhe 2.0 side (the download
 * domain does not import it); returns an uninstall.
 */
export function installCliControlHandler(yanhe2: CliYanhe2Side): () => void {
  // One watcher per item, however many commands follow it.
  const stopFollowing = new Map<string, () => void>()

  const follow = (itemId: string): void => {
    if (stopFollowing.has(itemId)) return
    let last = ''
    // Also reads the row's post-processing job, which is reactive too, so its
    // phase and counts are reported as they move.
    const stop = watch(
      () => snapshot(itemId, findItem(itemId)),
      (update) => {
        const key = JSON.stringify(update)
        if (key === last) return
        last = key
        window.electronAPI.cli.controlDownloadUpdate(update)
        if (isSettled(update)) {
          stop()
          stopFollowing.delete(itemId)
        }
      },
    )
    stopFollowing.set(itemId, stop)
  }

  // One watcher per task too, until it settles (post-processing included).
  const stopFollowingTasks = new Map<string, () => void>()
  const followTask = (taskId: string): void => {
    if (stopFollowingTasks.has(taskId)) return
    let last = ''
    const stop = watch(
      () => taskUpdate(taskId),
      (update) => {
        const key = JSON.stringify(update)
        if (key === last) return
        last = key
        window.electronAPI.cli.controlTaskUpdate(update)
        if (isTaskSettled(update)) {
          stop()
          stopFollowingTasks.delete(taskId)
        }
      },
    )
    stopFollowingTasks.set(taskId, stop)
  }

  const answerTask = (taskId: string, added: boolean, kind: CliTaskQueued['kind']): CliTaskQueued => {
    const current = taskUpdate(taskId)
    if (!isTaskSettled(current)) followTask(taskId)
    return { ...current, added, kind }
  }
  const answerTaskAdded = (result: TaskQueueAddResult): CliTaskQueued => {
    const task = result.added ? result.item : result.existingItem
    return answerTask(task.id, result.added, task.external ? 'server_slides' : 'playback')
  }

  // The panel dedupes by lecture and stream, so the row already there may be
  // one the command line does not see: then it is not the command's to follow.
  const answerQueued = async (result: DownloadQueueAddResult): Promise<CliQueued | { blocked: true }> => {
    const queued = result.added ? result.item : result.existingItem
    if (!isCliItem(queued)) return { blocked: true }
    // After the extractor check `addToQueue` started, so a new row is already marked.
    const extractionPlan = await ExtractionQueue.planFor(findItem(queued.id) ?? queued)
    const current = snapshot(queued.id, findItem(queued.id) ?? queued)
    if (!isSettled(current)) follow(queued.id)
    return { ...current, added: result.added, extractionPlan }
  }

  const handle = async (request: CliControlRequest): Promise<unknown> => {
    switch (request.method) {
      case 'signInState': {
        await whenStartupAuthSettled()
        return { signedIn: tokenManager.hasToken() }
      }
      case 'yanhe2SignInState': {
        await whenStartupAuthSettled()
        await yanhe2.whenSessionSettled()
        return { settled: true }
      }
      case 'queueDownload': {
        const { lecture, stream } = request.params as CliControlRequest<'queueDownload'>['params']
        return answerQueued(queueSessionDownload(lecture, lecture.course.title, stream))
      }
      case 'queueYanhe2Download':
        return answerQueued(yanhe2.queueStream(request.params as CliControlRequest<'queueYanhe2Download'>['params']))
      case 'queueYanhe2Subtitles':
        return answerQueued(yanhe2.queueSubtitles(request.params as CliControlRequest<'queueYanhe2Subtitles'>['params']))
      case 'outputFolderWork':
        return countOutputFolderWork()
      case 'listDownloads':
        return { items: DownloadService.downloadItems.filter(isCliItem).map((item) => listed(item, jobOf)) }
      case 'followDownloads': {
        const { itemIds } = request.params as CliControlRequest<'followDownloads'>['params']
        return itemIds.map((itemId) => {
          // The caller only follows unsettled items; this answer is their state now.
          const current = snapshot(itemId, findCliItem(itemId))
          if (!isSettled(current)) follow(itemId)
          return current
        })
      }
      case 'changeDownloads': {
        const { action, itemIds } = request.params as CliControlRequest<'changeDownloads'>['params']
        return itemIds.map((itemId) => change(action, itemId))
      }
      case 'changeExtractions': {
        const { action, itemIds } = request.params as CliControlRequest<'changeExtractions'>['params']
        const changes: CliExtractionChange[] = []
        for (const itemId of itemIds) changes.push(await changeExtraction(action, itemId))
        return changes
      }
      case 'queueTask': {
        const { lecture } = request.params as CliControlRequest<'queueTask'>['params']
        return answerTaskAdded(queueSessionTask(lecture, lecture.course.title))
      }
      case 'queueYanhe2Task': {
        const { account, courseId, subId, session, serverOnly } = request.params as CliControlRequest<'queueYanhe2Task'>['params']
        const asked = await yanhe2.queueTask({ account, courseId, subId }, session, serverOnly)
        if (asked.kind === 'added') return answerTask(asked.taskId, true, asked.method)
        if (asked.kind === 'already_queued') {
          const task = findTask(asked.taskId)
          return answerTask(asked.taskId, false, task?.external ? 'server_slides' : 'playback')
        }
        return { refused: asked.kind, extraction: asked.extraction === true } as CliYanhe2TaskRefusal
      }
      case 'listTasks':
        return {
          items: TaskQueue.tasks.map((task) => listedTask(task, TaskQueue.getPostProcessJob(task.id))),
          running: TaskQueue.isProcessing,
        }
      case 'followTasks': {
        const { taskIds } = request.params as CliControlRequest<'followTasks'>['params']
        return taskIds.map((taskId) => {
          const current = taskUpdate(taskId)
          if (!isTaskSettled(current)) followTask(taskId)
          return current
        })
      }
      case 'runTasks': {
        const { action } = request.params as CliControlRequest<'runTasks'>['params']
        if (action === 'start') TaskQueue.startQueue()
        else TaskQueue.pauseQueue()
        return { running: TaskQueue.isProcessing }
      }
      case 'changeTasks': {
        const { action, taskIds } = request.params as CliControlRequest<'changeTasks'>['params']
        return taskIds.map((taskId) => changeTask(action, taskId))
      }
      case 'clearTasks': {
        const before = TaskQueue.tasks.length
        TaskQueue.clearCompleted()
        return { removed: before - TaskQueue.tasks.length }
      }
      case 'clearDownloads': {
        const before = DownloadService.downloadItems.length
        DownloadService.clearCompleted()
        return { removed: before - DownloadService.downloadItems.length }
      }
      default:
        throw new Error(`unknown request: ${String(request.method)}`)
    }
  }

  const unsubscribe = window.electronAPI.cli.onControlRequest((request) => {
    handle(request).then(
      (result) => window.electronAPI.cli.controlRespond({ id: request.id, ok: true, result }),
      (error: unknown) => {
        log.warn(`Command-line request ${request.method} failed:`, error)
        const message = error instanceof Error ? error.message : String(error)
        window.electronAPI.cli.controlRespond({ id: request.id, ok: false, message })
      },
    )
  })
  window.electronAPI.cli.controlReady()

  return () => {
    unsubscribe()
    for (const stop of stopFollowing.values()) stop()
    stopFollowing.clear()
    for (const stop of stopFollowingTasks.values()) stop()
    stopFollowingTasks.clear()
  }
}
