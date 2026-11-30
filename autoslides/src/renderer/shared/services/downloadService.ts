import { reactive, ref, watch } from 'vue'
import { buildDownloadFileName } from './downloadNaming'
import { downloadRowIsUnfinished } from './downloadRowState'
import { ExtractionQueue } from './extractionQueueService'
import { ApiClient } from './apiClient'
import { tokenManager } from './authService'
import { configStore } from './configStore'
import { overrides } from '../overrideRegistry'
import type { SessionSnapshot } from './sessionSnapshot'
import { createLogger } from '@shared/utils/logger';
import { courseTermKey } from '@common/searchSources'
const log = createLogger('Download');

const apiClient = new ApiClient()

export type DownloadStatus = 'queued' | 'downloading' | 'processing' | 'completed' | 'error'

// Extraction state added by the Qt AutoSlides Extractor integration. Canonical
// home for the union — extractionQueueService imports it from here (it already
// imports DownloadItem from this module, so there is no circular-type concern).
export type ExtractionStatus =
  | 'none'
  | 'pending'
  | 'extracting'
  | 'normalizing'
  | 'post_processing'
  | 'completed'
  | 'error'
  | 'cancelled'

export interface DownloadItem {
  id: string
  name: string
  courseTitle: string
  sessionTitle: string
  sessionId: string
  // Needed to disambiguate the .mp4 path (course titles are not unique) and to
  // stamp the extracted folder's metadata. Optional because a queued item may
  // predate a known course (e.g. a thin/pinned course with no id).
  courseId?: string
  // The registrar's course number (Yanhekt `number`, Yanhe 2.0 `kcwybm`), for
  // the extracted folder's metadata.json. Set from the course that queued it.
  courseNumber?: string
  // 'audio' is Yanhekt's classroom mic stem (a plain .aac sidecar), not a
  // stream. Modelling it here rather than as a parallel queue is deliberate:
  // dedupe, the item id and the queue panel all keep working untouched, and
  // extractionOrchestrator already gates auto-extract on 'screen', so audio
  // items are excluded from slide extraction for free.
  //
  // 'subtitles' is a Yanhe 2.0 transcript written as an `.srt`. It is not
  // fetched by this service at all: whoever adds it passes the function that
  // does the work (`addToQueue`'s second argument), and the queue only runs it.
  // It carries `yanhe2` for dedupe and listing only.
  videoType: 'camera' | 'screen' | 'audio' | 'subtitles'
  // A Yanhe 2.0 recording: the stream comes from aita (main signs and fetches
  // it), while every other field is the same lecture's on Yanhekt, so the file,
  // dedupe and auto-extraction are exactly a Yanhekt download's.
  yanhe2?: Yanhe2DownloadSource
  // A media URL pasted on the Developer page. It has no lecture, so no ids, no
  // metadata and no extraction; `name` is the file stem main chose.
  devMedia?: DevMediaSource
  // The Yanhekt session as it was queued: its stream URLs are what this service
  // downloads, and its course facts go into the extracted folder's
  // metadata.json. Absent on Yanhe 2.0 rows and on rows with their own runner.
  session?: SessionSnapshot
  status: DownloadStatus
  progress: number
  error?: string
  addedAt: number
  startedAt?: number
  completedAt?: number
  // The finished file, as main reported it (the folder is fixed when the
  // download starts). Absent until then; a row with its own runner sets it
  // when that work names one (subtitles do).
  filePath?: string

  // Qt extractor state (populated only when auto-extract is enabled and the binary is ready)
  extractionStatus?: ExtractionStatus
  extractionProgress?: number
  extractionError?: string
  videoFilePath?: string
  slidesDir?: string
  ssimThreshold?: number
  extractionEnableDownsampling?: boolean
  extractionDownsampleWidth?: number
  extractionDownsampleHeight?: number
  autoPostProcessAfter?: boolean
  extractorOutputDir?: string
  postProcessJobId?: string
}

/** Where a Yanhe 2.0 row's stream comes from: the account and aita's own ids. */
export interface Yanhe2DownloadSource {
  account: string
  courseId: string
  subId: string
}

export interface DevMediaSource {
  url: string
  account: string
  outputName: string
}

/**
 * Which lecture a row is, for dedupe: the Yanhekt session id, or for a Yanhe
 * 2.0 lecture Yanhekt has no session for, aita's own session id.
 */
function lectureKeyOf(item: Pick<DownloadItem, 'sessionId' | 'yanhe2' | 'devMedia'>): string {
  if (item.devMedia) return item.devMedia.outputName
  if (item.sessionId) return String(item.sessionId)
  return item.yanhe2 ? `yanhe2-${item.yanhe2.subId}` : ''
}

/** The work of an item this service does not download itself. A throw is the item's error. */
export type DownloadRunner = (item: DownloadItem) => Promise<void>

export type DownloadQueueAddResult =
  | { added: true; item: DownloadItem }
  | { added: false; existingItem: DownloadItem }

class DownloadServiceClass {
  private items = reactive<DownloadItem[]>([])
  private activeDownloads = new Set<string>()
  private maxConcurrent = ref(5)
  // Items that bring their own work instead of a stream URL, by item id.
  private runners = new Map<string, DownloadRunner>()

  constructor() {
    // The extraction orchestrator reads the queue through this provider rather
    // than importing DownloadService as a value (breaks the import cycle).
    ExtractionQueue.setJobProvider(() => this.items)
    // The limit can change outside Settings (`autoslides config
    // concurrent_downloads`); apply whatever is stored.
    watch(() => configStore.maxConcurrentDownloads, (max) => {
      if (typeof max === 'number') this.setMaxConcurrent(max)
    })
  }

  // Queue management
  // `run`, when given, is the whole download: the item still queues, counts
  // against the concurrency limit, and can be retried or removed like any other.
  addToQueue(
    item: Omit<DownloadItem, 'id' | 'status' | 'progress' | 'addedAt'>,
    run?: DownloadRunner,
  ): DownloadQueueAddResult {
    // Check for duplicates
    const key = lectureKeyOf(item)
    const duplicate = this.items.find(existing =>
      lectureKeyOf(existing) === key &&
      existing.videoType === item.videoType &&
      existing.status !== 'error'
    )

    if (duplicate) {
      return { added: false, existingItem: duplicate }
    }

    const downloadItem: DownloadItem = {
      ...item,
      id: `${key}_${item.videoType}_${Date.now()}`,
      status: 'queued',
      progress: 0,
      addedAt: Date.now()
    }

    if (run) this.runners.set(downloadItem.id, run)
    this.items.push(downloadItem)
    this.processQueue()
    // Hook into the extraction queue. The extraction queue handles its own
    // state transitions, and the download begins immediately regardless.
    this.notifyExtractionQueueAdded(downloadItem)
    return { added: true, item: downloadItem }
  }

  private notifyExtractionQueueAdded(item: DownloadItem): void {
    // markPendingIfApplicable is async (it may await the binary-status probe),
    // but we don't block the download on it — it wakes the worker itself.
    void ExtractionQueue.markPendingIfApplicable(item)
    ExtractionQueue.ensureWorker()
  }

  private notifyExtractionQueueChange(): void {
    ExtractionQueue.notifyChange()
  }

  removeFromQueue(id: string): void {
    const item = this.items.find(item => item.id === id)
    if (item) {
      if (item.status === 'downloading' || item.status === 'processing') {
        // Cancel the actual download in main process
        window.electronAPI.download.cancel(id).catch(log.error)

        // Mark as error
        item.status = 'error'
        item.error = 'Cancelled by user'
        item.progress = 0
        this.activeDownloads.delete(id)
        log.debug(`Force cancelling active download: ${item.name}`)

      } else {
        // Only remove if not actively processing
        const index = this.items.findIndex(item => item.id === id)
        if (index !== -1) {
          this.items.splice(index, 1)
        }
        this.runners.delete(id)
      }
      this.processQueue()
      this.notifyExtractionQueueChange()
    }
  }

  cancelAll(): void {
    this.items.forEach(item => {
      if (item.status === 'queued' || item.status === 'downloading' || item.status === 'processing') {
        // Cancel the actual download in main process (for active downloads)
        if (item.status === 'downloading' || item.status === 'processing') {
          window.electronAPI.download.cancel(item.id).catch(log.error)
          this.activeDownloads.delete(item.id)
        }

        // Mark all non-completed/non-error items as error
        item.status = 'error'
        item.error = 'Cancelled by user'
        item.progress = 0
        log.debug(`Force cancelling: ${item.name} (was ${item.status})`)
      }
    })

    this.processQueue()
    this.notifyExtractionQueueChange()
  }

  /** Whether this lecture's stream still has a row that will write. */
  isLectureBusy(sessionId: string, videoType: DownloadItem['videoType']): boolean {
    return this.items.some(item =>
      lectureKeyOf(item) === String(sessionId) &&
      item.videoType === videoType &&
      downloadRowIsUnfinished(item)
    )
  }

  /** Drop this lecture's finished rows, so a requested fresh run can be queued. */
  dropFinishedLecture(sessionId: string, videoType: DownloadItem['videoType']): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i]
      if (lectureKeyOf(item) !== String(sessionId) || item.videoType !== videoType) continue
      if (item.status !== 'completed' || downloadRowIsUnfinished(item)) continue
      this.items.splice(i, 1)
      this.runners.delete(item.id)
    }
  }

  clearCompleted(): void {
    // A finished video whose extraction is waiting or running is not finished.
    const toRemove = this.items.filter(item =>
      (item.status === 'completed' || item.status === 'error') && !downloadRowIsUnfinished(item)
    )
    toRemove.forEach(item => {
      // Errored/cancelled downloads (cancel maps to 'error') leave orphaned temp
      // files behind, since cleanup only runs on success. Remove them on Clear.
      // Completed items already had their temp files cleaned by the success path.
      if (item.status === 'error') {
        window.electronAPI.download.cleanupTempFiles(buildDownloadFileName(item))
          .catch(log.error)
      }
      const index = this.items.indexOf(item)
      if (index !== -1) {
        this.items.splice(index, 1)
      }
      this.runners.delete(item.id)
    })
  }

  retryDownload(id: string): boolean {
    const item = this.items.find(item => item.id === id)
    if (!item || item.status !== 'error') {
      return false // Item not found or not in error state
    }

    // Reset the item to queued state
    item.status = 'queued'
    item.progress = 0
    item.error = undefined
    item.startedAt = undefined
    item.completedAt = undefined
    item.filePath = undefined

    // Move the item to the end of the queue by removing and re-adding it
    const index = this.items.indexOf(item)
    if (index !== -1) {
      this.items.splice(index, 1)
      this.items.push(item)
    }

    // The extraction the failed download took down comes back with it. One the
    // student cancelled stays cancelled.
    const row = this.items.find(entry => entry.id === id)
    if (row) ExtractionQueue.restoreAfterDownloadRetry(row)

    // Process the queue to start the retry if there's capacity
    this.processQueue()
    this.notifyExtractionQueueChange()
    return true
  }

  private processQueue(): void {
    if (overrides.suppressRealWork) return // demo mode never runs real downloads
    const queuedItems = this.items.filter(item => item.status === 'queued')
    const canStart = this.maxConcurrent.value - this.activeDownloads.size

    for (let i = 0; i < Math.min(canStart, queuedItems.length); i++) {
      const item = queuedItems[i]
      this.startDownload(item)
    }
  }

  private async startDownload(item: DownloadItem): Promise<void> {
    item.status = 'downloading'
    item.startedAt = Date.now()
    this.activeDownloads.add(item.id)

    try {
      log.debug(`Starting download: ${item.name}`)

      const run = this.runners.get(item.id)
      if (run) {
        await run(item)
        // Removed or cancelled while it ran: leave what that set.
        if (item.status === 'downloading') {
          item.status = 'completed'
          item.progress = 100
          item.completedAt = Date.now()
        }
        this.activeDownloads.delete(item.id)
        this.processQueue()
        // A runner that stands in for a download (an existing video, issue
        // #45) leads to extraction like a real one.
        this.notifyExtractionQueueChange()
        return
      }

      const dev = item.devMedia
      if (dev) {
        // Plain strings only: the item is reactive.
        const { url, account, outputName } = { url: String(dev.url), account: String(dev.account), outputName: String(dev.outputName) }
        await this.startRealDownload(item, () => window.electronAPI.download.startDev(item.id, url, account, outputName))
        return
      }

      const source = item.yanhe2
      if (source) {
        if (item.videoType === 'subtitles') throw new Error('Not a Yanhe 2.0 stream')
        // Plain strings only: the item is reactive, and a proxy cannot cross the bridge.
        const account = String(source.account)
        const query = { courseId: String(source.courseId), subId: String(source.subId) }
        const kind = item.videoType
        await this.startRealDownload(item, (name) =>
          window.electronAPI.download.startYanhe2(item.id, account, query, kind, name))
        return
      }

      // Get video stream URL from session data
      const sessionData = await this.getSessionVideoUrl(item)
      if (!sessionData) {
        throw new Error('Video stream URL not found')
      }

      // Start actual download using IPC
      const url = sessionData.url
      await this.startRealDownload(item, (name) => item.videoType === 'audio'
        ? window.electronAPI.download.startAudio(item.id, url, name)
        : window.electronAPI.download.start(item.id, url, name))

    } catch (error) {
      item.status = 'error'
      item.error = error instanceof Error ? error.message : 'Unknown error'
      log.error(`Download failed: ${item.name}`, error)
      this.activeDownloads.delete(item.id)
      this.processQueue()
    }
  }

  private async getSessionVideoUrl(item: DownloadItem): Promise<{ url: string } | null> {
    const { sessionId, videoType } = item
    try {
      const sessionData = item.session?.session
      if (!sessionData) {
        log.error('Download has no session data:', sessionId)
        return null
      }

      // The stored session data has no mic URL (the snapshot drops it), so it
      // is resolved from the video id; main answers a listed one without a request.
      if (videoType === 'audio') {
        const token = tokenManager.getToken()
        const audioUrl = await apiClient.getMicAudioUrl(sessionData.video_id, token || '', {
          courseId: String(item.courseId ?? item.session?.course?.id ?? ''),
          term: courseTermKey(item.session?.course),
        })
        if (!audioUrl) {
          log.error('No mic audio for session:', sessionId)
          return null
        }
        return { url: audioUrl }
      }

      // Get the appropriate video URL based on type
      // For downloads, we need the original URLs from the session data
      const videoUrl = videoType === 'camera' ? sessionData.main_url : sessionData.vga_url
      if (!videoUrl) {
        log.error(`${videoType} URL not found in session data`)
        return null
      }

      return { url: videoUrl }
    } catch (error) {
      log.error('Error getting session video URL:', error)
      return null
    }
  }

  // `start` asks main for the download, given the file stem; main reports on
  // the shared progress / completed / error channels.
  private async startRealDownload(item: DownloadItem, start: (outputName: string) => Promise<void>): Promise<void> {
    return new Promise((resolve, reject) => {
      let completed = false
      let cleanupListeners = () => {}

      const progressListener = (downloadId: string, { current, total, phase }: { current: number; total: number; phase: number }) => {
        if (downloadId !== item.id || completed || (item.status !== 'downloading' && item.status !== 'processing')) return
        // Only the completion event (with the final file path) can set 100%.
        if (phase !== 0 && phase !== 1) return
        if (phase === 0 && item.status === 'processing') return

        const ratio = total > 0 ? current / total : 0
        const fraction = Number.isFinite(ratio) ? Math.max(0, Math.min(ratio, 1)) : 0
        const overall = phase === 0 ? fraction * 90 : 90 + fraction * 10
        // A retry within the same attempt (e.g. FFmpeg fallback) can report a lower fraction.
        item.progress = Math.max(item.progress, Math.min(99, Math.floor(overall)))
        if (phase === 1) item.status = 'processing'
      }

      const completedListener = (downloadId: string, filePath?: string) => {
        if (downloadId === item.id && !completed) {
          completed = true
          cleanupListeners()

          // Check if the item was already cancelled
          if (item.status === 'error' && item.error === 'Cancelled by user') {
            log.debug(`Ignoring completion signal for cancelled download: ${item.name}`)
            this.activeDownloads.delete(item.id)
            this.processQueue()
            resolve()
            return
          }

          item.status = 'completed'
          item.progress = 100
          item.completedAt = Date.now()
          if (filePath) item.filePath = filePath
          log.debug(`Completed: ${item.name}`)


          // Clean up by removing this specific item from active downloads
          this.activeDownloads.delete(item.id)
          this.processQueue()
          // Wake the extraction queue so it can pick up this completed item
          // (or skip past it if the next-in-line is still downloading).
          this.notifyExtractionQueueChange()
          resolve()
        }
      }

      const errorListener = (downloadId: string, error: string) => {
        if (downloadId === item.id && !completed) {
          completed = true
          cleanupListeners()
          item.status = 'error'
          item.error = error
          log.error(`Download failed: ${item.name}`, error)


          // Clean up by removing this specific item from active downloads
          this.activeDownloads.delete(item.id)
          this.processQueue()
          this.notifyExtractionQueueChange()
          reject(new Error(error))
        }
      }

      // Register listeners - these are global listeners that handle all downloads
      // The IPC events are broadcast to all listeners, so we filter by downloadId
      const removeProgressListener = window.electronAPI.download.onProgress(progressListener)
      const removeCompletedListener = window.electronAPI.download.onCompleted(completedListener)
      const removeErrorListener = window.electronAPI.download.onError(errorListener)
      cleanupListeners = () => {
        removeProgressListener()
        removeCompletedListener()
        removeErrorListener()
        cleanupListeners = () => {}
      }

      // Start the download with sanitized file name. Every channel broadcasts
      // on the same progress/completed/error events, so the listeners above
      // serve any kind.
      start(buildDownloadFileName(item))
        .catch((error: Error) => {
          if (!completed) {
            completed = true
            cleanupListeners()
            log.error('Failed to start download:', error)
            this.activeDownloads.delete(item.id)
            this.processQueue()
            reject(error)
          }
        })
    })
  }


  // Getters
  get downloadItems(): DownloadItem[] {
    return this.items
  }

  get queuedCount(): number {
    return this.items.filter(item => item.status === 'queued').length
  }

  get activeCount(): number {
    return this.activeDownloads.size
  }

  get completedCount(): number {
    return this.items.filter(item => item.status === 'completed').length
  }

  get errorCount(): number {
    return this.items.filter(item => item.status === 'error').length
  }

  // Settings
  setMaxConcurrent(max: number): void {
    this.maxConcurrent.value = Math.max(1, Math.min(10, max))
    this.processQueue()
  }

  get maxConcurrentDownloads(): number {
    return this.maxConcurrent.value
  }

}

export const DownloadService = new DownloadServiceClass()
