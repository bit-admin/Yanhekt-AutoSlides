// Make Video queue for the Lectures workspace: up to `parallel` slide videos at
// once (main runs one FFmpeg per video; the menu chooses how many). Module
// singleton like DownloadService, so it keeps going while the user is on
// another page, and lives in shared/services so the output-folder lock and the
// close guard can count it. Jobs live in memory only; a reload drops the queue
// (accepted limit, same as the other renderer queues).

import { computed, reactive, ref } from 'vue'
import { SLIDE_VIDEO_MAX_PARALLEL, type SlideVideoOptions } from '@common/slideVideo'
import { createLogger } from '@shared/utils/logger'
import { overrides } from '@shared/overrideRegistry'

const log = createLogger('SlideVideoQueue')

/** One session's inputs (`features/lectures/slideVideoModel` picks them). */
export interface SlideVideoTarget {
  key: string
  displayName: string
  slidesFolder: string
  screenPath: string | null
  micPath: string | null
}

export type SlideVideoJobStatus = 'queued' | 'running' | 'completed' | 'error' | 'cancelled'

export interface SlideVideoJob {
  id: string
  target: SlideVideoTarget
  options: SlideVideoOptions
  status: SlideVideoJobStatus
  progress: number
  error?: string
}

const isPending = (job: SlideVideoJob) => job.status === 'queued' || job.status === 'running'
const isFinished = (job: SlideVideoJob) => job.status === 'completed' || job.status === 'error'

/** The batch as one: finished videos count as 100%, queued ones as 0. */
export interface SlideVideoBatchProgress {
  /** Videos in the batch, not counting cancelled ones. */
  total: number
  /** Made or failed. */
  done: number
  running: number
  /** 0–100 over the whole batch. */
  percent: number
}

export function slideVideoBatchProgress(jobs: readonly SlideVideoJob[]): SlideVideoBatchProgress {
  const counted = jobs.filter((job) => job.status !== 'cancelled')
  let sum = 0
  let done = 0
  let running = 0
  for (const job of counted) {
    if (isFinished(job)) {
      done += 1
      sum += 100
    } else if (job.status === 'running') {
      running += 1
      sum += job.progress
    }
  }
  return { total: counted.length, done, running, percent: counted.length ? Math.floor(sum / counted.length) : 0 }
}

class SlideVideoQueueClass {
  private items = reactive<SlideVideoJob[]>([])
  /** How many run at once; set by each Make Video press, never saved. */
  private parallel = 1
  private unsubscribe: (() => void) | null = null

  readonly runningJobs = computed(() => this.items.filter((job) => job.status === 'running'))
  /** The one running video, when only one is. */
  readonly activeJob = computed(() => (this.runningJobs.value.length === 1 ? this.runningJobs.value[0] : null))
  readonly queuedCount = computed(() => this.items.filter((job) => job.status === 'queued').length)
  /** Queued or running: each will still write into the output folder. */
  readonly pendingFolders = computed(() => new Set(this.items.filter(isPending).map((job) => job.target.slidesFolder)))
  readonly pendingCount = computed(() => this.pendingFolders.value.size)
  readonly hasWork = computed(() => this.pendingCount.value > 0)
  readonly batch = computed(() => slideVideoBatchProgress(this.items))
  /** Jobs that failed in the last batch, until the next one starts. */
  readonly failed = computed(() => this.items.filter((job) => job.status === 'error'))

  /** How many videos the last Cancel stopped, until the next batch. */
  readonly cancelledCount = ref(0)

  /**
   * Queue each target once and make up to `parallel` at once (a press while a
   * batch runs changes it for the rest); returns how many were added.
   */
  enqueue(targets: SlideVideoTarget[], options: SlideVideoOptions, parallel = 1): number {
    this.cancelledCount.value = 0
    if (!this.hasWork.value) this.clearFinished()
    this.parallel = Math.max(1, Math.min(SLIDE_VIDEO_MAX_PARALLEL, Math.floor(parallel) || 1))
    const pendingFolders = new Set(this.pendingFolders.value)
    let added = 0
    for (const target of targets) {
      if (pendingFolders.has(target.slidesFolder)) continue
      pendingFolders.add(target.slidesFolder)
      this.items.push({
        id: `slidevideo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        // Plain copies: the job is sent over IPC (Recurring #1).
        target: { ...target },
        options: { ...options },
        status: 'queued',
        progress: 0,
      })
      added += 1
    }
    this.pump()
    return added
  }

  async cancelCurrent(): Promise<void> {
    // Queued jobs go too: Cancel means stop making videos.
    let stopped = this.runningJobs.value.length
    for (const job of this.items) {
      if (job.status === 'queued') {
        job.status = 'cancelled'
        stopped += 1
      }
    }
    this.cancelledCount.value = stopped
    try {
      await window.electronAPI.slideVideo.cancel()
    } catch (error) {
      log.warn('cancel failed', error)
    }
  }

  private clearFinished(): void {
    for (let i = this.items.length - 1; i >= 0; i--) if (!isPending(this.items[i])) this.items.splice(i, 1)
  }

  /** Start queued videos up to the limit; when none is left running, end the batch. */
  private pump(): void {
    if (overrides.suppressRealWork) return // demo mode never makes videos
    this.unsubscribe ??= window.electronAPI.slideVideo.onProgress((progress) => {
      const job = this.items.find((item) => item.id === progress.jobId)
      if (job?.status === 'running') job.progress = Math.max(0, Math.min(100, Math.round(progress.percent)))
    })
    while (this.runningJobs.value.length < this.parallel) {
      const next = this.items.find((job) => job.status === 'queued')
      if (!next) break
      void this.runJob(next).finally(() => this.pump())
    }
    if (this.runningJobs.value.length === 0 && this.queuedCount.value === 0) this.endBatch()
  }

  private endBatch(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
    // Done and cancelled rows go; failed ones stay so the page can say so.
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (this.items[i].status === 'completed' || this.items[i].status === 'cancelled') this.items.splice(i, 1)
    }
  }

  private async runJob(job: SlideVideoJob): Promise<void> {
    job.status = 'running'
    job.progress = 0
    try {
      await window.electronAPI.slideVideo.make({
        slidesFolder: job.target.slidesFolder,
        screenPath: job.target.screenPath,
        micPath: job.target.micPath,
        options: { ...job.options },
        jobId: job.id,
        parallel: this.parallel,
      })
      job.status = 'completed'
      job.progress = 100
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (/cancelled/i.test(message)) {
        job.status = 'cancelled'
      } else {
        job.status = 'error'
        // IPC wraps the message ("Error invoking remote method …: Error: …").
        job.error = message.replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, '')
        log.error('Slide video failed', job.target.displayName, error)
      }
    }
  }
}

export const SlideVideoQueue = new SlideVideoQueueClass()
