import { ref, computed, type Ref, type ShallowRef, type ComputedRef } from 'vue'
import { TaskQueue } from '@shared/services/taskQueueService'
import { TaskCoordinator, type TaskContext } from '@shared/orchestration/taskCoordinator'
import type { SlideExtractionHandle } from '@shared/processing'
import type { PlaybackData } from '@features/video/useVideoPlayer'
import type Hls from 'hls.js'
import { configStore } from '@shared/services/configStore'
import { formatEmptyRecording } from '@common/recordingProblems'
import { createLogger } from '@shared/utils/logger';
const log = createLogger('DownloadTaskQueue');

export interface UseTaskQueueOptions {
  mode: 'live' | 'recorded'
  sessionId?: string
  videoPlayer: Ref<HTMLVideoElement | null>
  hls: ShallowRef<Hls | null>
  playbackData: Ref<PlaybackData | null>
  selectedStream: Ref<string>
  loading: Ref<boolean>
  error: Ref<string | null>
  currentPlaybackRate: Ref<number>
  isSlideExtractionEnabled: Ref<boolean>
  slideExtractorInstance: ShallowRef<SlideExtractionHandle | null>
  slideExtractionStatus: Ref<{ isRunning: boolean }>
  extractedSlides: Ref<any[]>
  isRetrying: Ref<boolean>
  retryMessage: Ref<string>
  /** Streams the player found to hold no video; a task needs the screen one. */
  emptyStreamTypes: Ref<string[]>
  autoPostProcessing: Ref<boolean>
  switchStream: () => Promise<void>
  toggleSlideExtraction: () => Promise<void>
  resetErrorCounters: () => void
}

export interface UseTaskQueueReturn {
  // State
  currentTaskId: Ref<string | null>
  isTaskMode: Ref<boolean>
  taskSpeed: Ref<number>
  taskCompletionInProgress: Ref<string | null>

  // Computed
  isTaskRunning: ComputedRef<boolean>
  shouldDisableControls: ComputedRef<boolean>

  // Methods
  initializeTask: (taskId: string, retryCount?: number) => Promise<void>
  initializeTaskResume: (taskId: string) => Promise<void>
  initializeTaskAfterVideoLoad: (taskId: string, retryCount?: number) => Promise<void>
  waitForVideoReady: () => Promise<void>
  updateTaskProgress: () => void
  checkVideoCompletion: () => void
  onVideoEnded: () => void
  completeCurrentTask: () => Promise<void>
  handleTaskError: (errorMessage: string) => void
  cleanupTaskState: () => void
  setupEventListeners: () => void
  removeEventListeners: () => void
  initConfig: () => Promise<void>
}

export function useTaskQueue(options: UseTaskQueueOptions): UseTaskQueueReturn {
  const {
    mode,
    sessionId,
    videoPlayer,
    hls,
    playbackData,
    selectedStream,
    loading,
    error,
    currentPlaybackRate,
    isSlideExtractionEnabled,
    slideExtractorInstance,
    slideExtractionStatus,
    extractedSlides,
    isRetrying,
    retryMessage,
    emptyStreamTypes,
    autoPostProcessing: _autoPostProcessing, // No longer used - config is checked directly
    switchStream,
    toggleSlideExtraction,
    resetErrorCounters
  } = options

  // State
  const currentTaskId = ref<string | null>(null)
  const isTaskMode = ref(false)
  const taskSpeed = ref(16)
  const taskCompletionInProgress = ref<string | null>(null)

  // Track last reported progress
  let lastReportedProgress = -1

  // Unregister handle for the task driver (set in setupEventListeners)
  let unregisterDriver: (() => void) | null = null

  // Computed
  const isTaskRunning = computed(() => {
    return isTaskMode.value && currentTaskId.value !== null
  })

  const shouldDisableControls = computed(() => {
    return isTaskRunning.value
  })

  // Wait for video to be fully ready for task processing
  // `signal` (here and in the initializers below) aborts when the task is
  // paused or removed while it is still starting; each wait then ends and
  // nothing further is started. It is not a failure and is not retried.
  const waitForVideoReady = (signal?: AbortSignal): Promise<void> => {
    return new Promise((resolve, reject) => {
      const timeout = 20000
      const startTime = Date.now()
      let consecutiveReadyChecks = 0
      const requiredConsecutiveChecks = 3

      const checkVideoReady = () => {
        if (signal?.aborted) {
          reject(new Error('Task start cancelled'))
          return
        }

        // Retrying cannot help: the server has no video for this recording.
        if (emptyStreamTypes.value.includes('screen')) {
          reject(new Error(formatEmptyRecording()))
          return
        }

        if (Date.now() - startTime > timeout) {
          reject(new Error('Video readiness timeout'))
          return
        }

        const video = videoPlayer.value
        if (!video) {
          consecutiveReadyChecks = 0
          setTimeout(checkVideoReady, 200)
          return
        }

        if (video.readyState < 2) {
          consecutiveReadyChecks = 0
          setTimeout(checkVideoReady, 200)
          return
        }

        if (hls.value && hls.value.media !== video) {
          consecutiveReadyChecks = 0
          setTimeout(checkVideoReady, 200)
          return
        }

        if (video.duration && (video.duration === 0 || isNaN(video.duration))) {
          consecutiveReadyChecks = 0
          setTimeout(checkVideoReady, 200)
          return
        }

        if (!playbackData.value || !selectedStream.value || loading.value) {
          consecutiveReadyChecks = 0
          setTimeout(checkVideoReady, 200)
          return
        }

        if (error.value && error.value.includes('fatal')) {
          consecutiveReadyChecks = 0
          setTimeout(checkVideoReady, 200)
          return
        }

        consecutiveReadyChecks++

        if (consecutiveReadyChecks >= requiredConsecutiveChecks) {
          log.debug(`Video is fully ready for task processing (${consecutiveReadyChecks} consecutive checks)`)
          resolve()
        } else {
          setTimeout(checkVideoReady, 200)
        }
      }

      checkVideoReady()
    })
  }

  // Initialize task after video is confirmed ready
  const initializeTaskAfterVideoLoad = async (taskId: string, retryCount = 0, signal?: AbortSignal): Promise<void> => {
    const maxRetries = 3
    const retryDelay = 2000

    try {
      log.debug(`Initializing task after video load (attempt ${retryCount + 1}/${maxRetries + 1}):`, taskId)

      // Classroom-adaptive SSIM threshold is now resolved per-extraction inside
      // the pipeline from the run's own classrooms (carried via course.classrooms
      // → buildExtractionInput → input.classrooms), so concurrent tasks no longer
      // race on shared threshold state. No global mutation needed here.

      // Ensure we're on screen recording stream for task mode
      const screenStreamKey = Object.keys(playbackData.value?.streams || {}).find(
        key => playbackData.value?.streams[key].type === 'screen'
      )

      if (!screenStreamKey) {
        throw new Error('No screen recording stream available for task')
      }

      if (selectedStream.value !== screenStreamKey) {
        log.debug('Switching to screen recording for task:', taskId)
        selectedStream.value = screenStreamKey
        await switchStream()
        await new Promise(resolve => setTimeout(resolve, 1000))
        if (signal?.aborted) return
      }

      // Also covers a retry: never start extraction on a video that has not
      // loaded (the pipeline then reports "video element not found", which
      // hides the real cause).
      await waitForVideoReady(signal)
      if (signal?.aborted) return

      // Set task speed for playback rate (only for recorded mode)
      if (videoPlayer.value && mode === 'recorded') {
        currentPlaybackRate.value = taskSpeed.value
        videoPlayer.value.playbackRate = taskSpeed.value
        log.debug('Set task playback rate to:', taskSpeed.value)
      }

      // Initialize slide extraction if not already enabled
      if (!isSlideExtractionEnabled.value) {
        log.debug('Auto-starting slide extraction for task:', taskId)
        isSlideExtractionEnabled.value = true
        await toggleSlideExtraction()

        await new Promise(resolve => setTimeout(resolve, 1000))
        // Paused meanwhile: the pause already stopped extraction.
        if (signal?.aborted) return

        if (!slideExtractorInstance.value || !slideExtractionStatus.value.isRunning) {
          throw new Error('Failed to start slide extraction')
        }
      }

      // Update slide extractor with task speed
      if (slideExtractorInstance.value) {
        slideExtractorInstance.value.setPlaybackRate(taskSpeed.value)
      }

      // Auto-play the video if not already playing
      if (videoPlayer.value && videoPlayer.value.paused) {
        try {
          await videoPlayer.value.play()
          log.debug('Video playback started for task:', taskId)
        } catch (playError) {
          throw new Error('Failed to start video playback: ' + playError, { cause: playError })
        }
      }

      // Reset progress tracking for new task
      lastReportedProgress = -1

      log.debug('Task initialized successfully after video load:', taskId)
    } catch (initError) {
      if (signal?.aborted) return
      log.error(`Task initialization failed after video load (attempt ${retryCount + 1}):`, taskId, initError)

      if (retryCount < maxRetries) {
        const errorMessage = initError instanceof Error ? initError.message : String(initError)

        const isRecoverableError = errorMessage.includes('Video readiness timeout') ||
                                  errorMessage.includes('Failed to start slide extraction') ||
                                  errorMessage.includes('Failed to start video playback') ||
                                  errorMessage.includes('No screen recording stream available')

        if (isRecoverableError) {
          log.debug(`Retrying task initialization in ${retryDelay}ms (attempt ${retryCount + 2}/${maxRetries + 1})`)
          await new Promise(resolve => setTimeout(resolve, retryDelay))
          if (signal?.aborted) return
          return initializeTaskAfterVideoLoad(taskId, retryCount + 1, signal)
        }
      }

      const errorMessage = initError instanceof Error ? initError.message : String(initError)
      handleTaskError(`Task initialization failed after ${retryCount + 1} attempts: ${errorMessage}`)
    }
  }

  // Initialize task with improved error handling and video readiness check
  const initializeTask = async (taskId: string, retryCount = 0, signal?: AbortSignal): Promise<void> => {
    const maxRetries = 2
    const retryDelay = 3000

    try {
      log.debug(`Starting task initialization (attempt ${retryCount + 1}/${maxRetries + 1}):`, taskId)

      if (!playbackData.value || loading.value) {
        log.debug('Video data not ready, waiting for video to load...')
        await waitForVideoReady(signal)
      }
      if (signal?.aborted) return

      await initializeTaskAfterVideoLoad(taskId, 0, signal)
    } catch (initError) {
      if (signal?.aborted) return
      log.error(`Task initialization failed (attempt ${retryCount + 1}):`, taskId, initError)
      const errorMessage = initError instanceof Error ? initError.message : String(initError)

      if (retryCount < maxRetries) {
        const isRecoverableError = errorMessage.includes('Video readiness timeout') ||
                                  errorMessage.includes('Failed to start slide extraction') ||
                                  errorMessage.includes('Failed to start video playback')

        if (isRecoverableError) {
          log.debug(`Retrying task initialization in ${retryDelay}ms (attempt ${retryCount + 2}/${maxRetries + 1})`)
          await new Promise(resolve => setTimeout(resolve, retryDelay))
          if (signal?.aborted) return
          return initializeTask(taskId, retryCount + 1, signal)
        }
      }

      TaskQueue.updateTaskStatus(taskId, 'error', `Task initialization failed after ${retryCount + 1} attempts: ${errorMessage}`)
    }
  }

  // Initialize task resume with current video state
  const initializeTaskResume = async (taskId: string) => {
    try {
      log.debug('Resuming task:', taskId)

      // Classroom-adaptive threshold is resolved per-extraction in the pipeline
      // (see initializeTaskAfterVideoLoad); no global threshold mutation here.

      const isScreenRecordingSelected = playbackData.value?.streams[selectedStream.value]?.type === 'screen'
      if (!isScreenRecordingSelected) {
        const screenStreamKey = Object.keys(playbackData.value?.streams || {}).find(
          key => playbackData.value?.streams[key].type === 'screen'
        )

        if (screenStreamKey) {
          selectedStream.value = screenStreamKey
          await switchStream()
          await new Promise(resolve => setTimeout(resolve, 1000))
        } else {
          throw new Error('Screen recording not available for task resume')
        }
      }

      await waitForVideoReady()

      if (videoPlayer.value && mode === 'recorded') {
        currentPlaybackRate.value = taskSpeed.value
        videoPlayer.value.playbackRate = taskSpeed.value

        if (slideExtractorInstance.value) {
          slideExtractorInstance.value.setPlaybackRate(taskSpeed.value)
        }
      }

      if (!isSlideExtractionEnabled.value) {
        isSlideExtractionEnabled.value = true
        await toggleSlideExtraction()

        await new Promise(resolve => setTimeout(resolve, 500))

        if (!slideExtractorInstance.value || !slideExtractionStatus.value.isRunning) {
          throw new Error('Failed to start slide extraction on resume')
        }
      }

      if (videoPlayer.value && videoPlayer.value.paused) {
        await videoPlayer.value.play()
        log.debug('Video playback resumed for task:', taskId)
      }

      lastReportedProgress = -1

      log.debug('Task resumed successfully:', taskId)
    } catch (resumeError) {
      log.error('Failed to resume task:', taskId, resumeError)
      const errorMessage = resumeError instanceof Error ? resumeError.message : String(resumeError)
      TaskQueue.updateTaskStatus(taskId, 'error', 'Task resume failed: ' + errorMessage)
      currentTaskId.value = null
      isTaskMode.value = false
    }
  }

  // Update task progress based on video playback progress
  const updateTaskProgress = () => {
    if (!isTaskMode.value || !currentTaskId.value || !videoPlayer.value) return

    const video = videoPlayer.value
    const duration = video.duration
    const currentTime = video.currentTime

    if (duration > 0 && currentTime >= 0) {
      const progressPercentage = Math.min(99, Math.max(0, Math.floor((currentTime / duration) * 100)))

      if (progressPercentage !== lastReportedProgress) {
        lastReportedProgress = progressPercentage
        TaskQueue.updateTaskProgress(currentTaskId.value, progressPercentage)
      }
    }
  }

  const checkVideoCompletion = () => {
    if (!isTaskMode.value || !currentTaskId.value || !videoPlayer.value) return

    const video = videoPlayer.value
    const duration = video.duration
    const currentTime = video.currentTime

    // Play to the end: the trailing No Signal frames are left to the exclusion
    // list. The 5 s margin covers a stream that stops just short of `ended`.
    if (duration > 0 && currentTime >= duration - 5) {
      log.debug('Video completion detected via timeupdate for task:', currentTaskId.value)
      completeCurrentTask()
    }
  }

  const onVideoEnded = () => {
    if (isTaskMode.value && currentTaskId.value) {
      log.debug('Video completion detected via ended event for task:', currentTaskId.value)
      completeCurrentTask()
    }
  }

  const completeCurrentTask = async () => {
    if (!isTaskMode.value || !currentTaskId.value) return

    const taskId = currentTaskId.value

    if (taskCompletionInProgress.value === taskId) {
      log.debug('Task completion already in progress for:', taskId)
      return
    }

    taskCompletionInProgress.value = taskId
    log.debug('Completing task:', taskId)

    // Stop extraction and wait for its last slide before listing the files: a
    // slide still being written when the video ended would otherwise miss
    // post-processing.
    const extractor = slideExtractorInstance.value
    if (extractor) {
      extractor.stop()
      await extractor.settled()
      if (currentTaskId.value !== taskId) {
        // Paused or removed while the last slide was being written.
        taskCompletionInProgress.value = null
        return
      }
    }

    // Get slide extraction info for post-processing (non-blocking)
    // Check config directly to ensure we respect the latest setting value
    const config = configStore
    const autoPostProcessingEnabled = config.autoPostProcessing !== undefined ? config.autoPostProcessing : true
    if (autoPostProcessingEnabled && isSlideExtractionEnabled.value && extractedSlides.value.length > 0) {
      log.debug('Auto post-processing enabled, queuing post-processing for task:', taskId)
      try {
        // Get output path from slide extractor
        const outputPath = slideExtractorInstance.value?.getOutputPath()
        if (outputPath) {
          // Collect filenames from extracted slides
          const imageFiles = extractedSlides.value.map(slide => `${slide.title}.png`)

          // Start post-processing asynchronously (non-blocking)
          // This will run in parallel with the next task
          TaskQueue.startPostProcessing(taskId, outputPath, imageFiles)
          log.debug('Post-processing job queued for task:', taskId)
        } else {
          log.warn('No output path available for post-processing')
        }
      } catch (ppError) {
        log.error('Failed to queue post-processing for task:', taskId, ppError)
      }
    }

    TaskQueue.recordOutput(taskId, slideExtractorInstance.value?.getOutputPath())
    TaskQueue.updateTaskStatus(taskId, 'completed')

    cleanupTaskState()

    taskCompletionInProgress.value = null
  }

  const handleTaskError = (errorMessage: string) => {
    if (isTaskMode.value && currentTaskId.value) {
      log.debug('Task error occurred:', currentTaskId.value, errorMessage)
      TaskQueue.updateTaskStatus(currentTaskId.value, 'error', errorMessage)
      cleanupTaskState()
    }
  }

  const cleanupTaskState = () => {
    currentTaskId.value = null
    isTaskMode.value = false

    if (isSlideExtractionEnabled.value) {
      isSlideExtractionEnabled.value = false
      setTimeout(() => {
        toggleSlideExtraction()
      }, 100)
    }

    error.value = null
    isRetrying.value = false
    retryMessage.value = ''

    lastReportedProgress = -1

    resetErrorCounters()

    log.debug('Task state cleaned up')
  }

  // Task driver methods — the coordinator routes a task here by mode + sessionId,
  // so the per-event mode/session guards the old window handlers carried are now
  // the coordinator's job. `start` resolves once initialization completes (the
  // status is already 'in_progress', set by TaskQueue before runTask), replacing
  // the old acknowledgment + 30-retry handshake.
  const start = async (task: TaskContext, signal?: AbortSignal): Promise<void> => {
    if (currentTaskId.value === task.taskId && isTaskMode.value) {
      // Already running this task — nothing to do.
      return
    }

    log.debug('Task start received for:', task.taskId)

    currentTaskId.value = task.taskId
    isTaskMode.value = true

    // initializeTask handles its own retries and reports failure via
    // TaskQueue.updateTaskStatus(..., 'error'); it does not throw.
    await initializeTask(task.taskId, 0, signal)
  }

  const pause = (task: TaskContext): void => {
    log.debug('Task pause received for:', task.taskId)

    if (videoPlayer.value && !videoPlayer.value.paused) {
      log.debug('Pausing video playback for task:', task.taskId)
      videoPlayer.value.pause()
    }

    isTaskMode.value = false

    if (isSlideExtractionEnabled.value) {
      log.debug('Stopping slide extraction for task:', task.taskId)
      isSlideExtractionEnabled.value = false
      toggleSlideExtraction()
    }
  }

  const resume = async (task: TaskContext): Promise<void> => {
    isTaskMode.value = true
    await initializeTaskResume(task.taskId)
  }

  const setupEventListeners = () => {
    // Register this PlaybackPage as the task driver for its mode + session.
    unregisterDriver = TaskCoordinator.registerDriver({ mode, sessionId, start, pause, resume })
  }

  const removeEventListeners = () => {
    if (unregisterDriver) {
      unregisterDriver()
      unregisterDriver = null
    }
  }

  const initConfig = async () => {
    try {
      const config = configStore
      taskSpeed.value = config.taskSpeed || 16
    } catch (configError) {
      log.error('Failed to load task queue config:', configError)
    }
  }

  return {
    // State
    currentTaskId,
    isTaskMode,
    taskSpeed,
    taskCompletionInProgress,

    // Computed
    isTaskRunning,
    shouldDisableControls,

    // Methods
    initializeTask,
    initializeTaskResume,
    initializeTaskAfterVideoLoad,
    waitForVideoReady,
    updateTaskProgress,
    checkVideoCompletion,
    onVideoEnded,
    completeCurrentTask,
    handleTaskError,
    cleanupTaskState,
    setupEventListeners,
    removeEventListeners,
    initConfig
  }
}
