import { ref, shallowRef, type Ref, type ShallowRef } from 'vue'
import {
  slideExtractionManager,
  type SlideExtractionHandle,
  type SlideExtractionInput,
  type ExtractedSlide,
} from '@shared/processing'
import { ssimThresholdService } from '@shared/services/ssimThresholdService'
import { recordRecordedExtraction } from '@shared/services/slideMetadataClient'
import { buildSlideFolderName, LIVE_FOLDER_MARK, parseSessionTitle } from '@common/lectureNaming'
import type { SlideMetadataSource } from '@common/slideMetadataTypes'
import { createLogger } from '@shared/utils/logger';
const log = createLogger('VideoSlideExtraction');

// Types for slide extraction
export interface SlideExtractionStatus {
  isRunning: boolean
  slideCount: number
  verificationState: string
  currentVerification: number
}

export type { Course } from '@features/course/useCourseList'
import type { Course } from '@features/course/useCourseList'
import { configStore } from '@shared/services/configStore'
import { readExtractionSettings } from '@shared/services/stepSettings'
import { knownLiveCourseNumber, rememberLiveSessionId, resolveLiveSessionId } from '@features/course/liveSessionIds'

import type { SessionData } from '@common/apiTypes'
/** Recorded session row from /v1/course (alias kept for existing importers). */
export type Session = SessionData

type ExtractionMode = 'live' | 'recorded'

export interface UseSlideExtractionOptions {
  /** A function where one page can show either: read at each start. */
  mode: ExtractionMode | (() => ExtractionMode)
  course: Ref<Course | null>
  session: Ref<Session | null>
  currentPlaybackRate: Ref<number>
  // Whether the current extraction is driven by the task queue (unattended) vs.
  // the user actively watching. Determines the `trigger` recorded in metadata
  // ('auto' for tasks, 'watch' for manual playback). Lazily read at extraction
  // start so it can reference a sibling composable created after this one.
  isTaskExtraction?: () => boolean
  // A lecture that is not a Yanhekt course/session pair (a Yanhe 2.0
  // recording or live class): asked at each start for the folder's identity
  // and its metadata, in place of `course` / `session`. Null means it could
  // not be had, and extraction does not start.
  resolveLecture?: (mode: ExtractionMode) => Promise<ExtractionLecture | null>
}

/** Where a resolved lecture's slides go and what its `metadata.json` says. */
export interface ExtractionLecture {
  courseTitle: string
  sessionTitle: string
  /** '' when there is none: the folder name then leaves it out. */
  courseId: string
  sessionId: string
  /** Live only: the Yanhekt broadcast id, when there is one. */
  liveId?: string
  source: SlideMetadataSource
}

export interface UseSlideExtractionReturn {
  // State
  isSlideExtractionEnabled: Ref<boolean>
  slideExtractionStatus: Ref<SlideExtractionStatus>
  slideExtractorInstance: ShallowRef<SlideExtractionHandle | null>
  extractorInstanceId: Ref<string | null>
  extractedSlides: Ref<ExtractedSlide[]>
  /** Name of the `slides_*` folder the latest start writes to; null before the first. */
  slidesFolderName: Ref<string | null>
  videoElementProvider: ShallowRef<(() => HTMLVideoElement | null) | null>

  // Methods
  toggleSlideExtraction: () => Promise<void>
  initializeSlideExtraction: () => Promise<void>
  updateSlideExtractionStatus: () => void
  updateSSIMThresholdForClassrooms: () => void
  onSlideExtracted: (event: CustomEvent) => Promise<void>
  onSlidesCleared: (event: CustomEvent) => void
  cleanupSlideExtraction: () => void
  setupEventListeners: () => void
  removeEventListeners: () => void
}

export function useSlideExtraction(options: UseSlideExtractionOptions) {
  const { course, session, currentPlaybackRate, isTaskExtraction, resolveLecture } = options
  const modeNow = (): ExtractionMode => (typeof options.mode === 'function' ? options.mode() : options.mode)

  // State
  const isSlideExtractionEnabled = ref(false)
  const slideExtractionStatus = ref<SlideExtractionStatus>({
    isRunning: false,
    slideCount: 0,
    verificationState: 'none',
    currentVerification: 0
  })
  const slideExtractorInstance = shallowRef<SlideExtractionHandle | null>(null)
  // Stable, unique id for THIS composable instance (one per PlaybackPage),
  // generated eagerly so it can be stamped on the DOM (data-extractor-instance)
  // before extraction starts. The random suffix is essential: parallel tasks of
  // the SAME course share mode + courseId, so a `${mode}_${courseId}_${Date.now()}`
  // id could collide (same ms) and make both tabs reuse one shared pipeline.
  const extractorInstanceId = ref<string | null>(
    `${modeNow()}_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`
  )
  const extractedSlides = ref<ExtractedSlide[]>([])
  const slidesFolderName = ref<string | null>(null)
  // Direct accessor to THIS PlaybackPage's own <video> element, attached by the
  // component after useVideoPlayer is created (see PlaybackPage wiring order).
  // Passed into the pipeline so concurrent tabs each capture their own element
  // instead of falling back to a global-DOM querySelector that can match another
  // tab's <video>.
  const videoElementProvider = shallowRef<(() => HTMLVideoElement | null) | null>(null)

  // Every switch on or off takes a new number: a start whose lookup is still
  // out when the switch moves again must not run.
  let startTicket = 0
  let lastMode: ExtractionMode | null = null

  // Event handlers stored for cleanup
  let slideExtractedHandler: ((event: CustomEvent) => Promise<void>) | null = null
  let slidesClearedHandler: ((event: CustomEvent) => void) | null = null

  // Update SSIM threshold based on classroom information
  // Kept as a standalone method so PlaybackPage can refresh the adaptive
  // threshold display even when extraction is not running.
  const updateSSIMThresholdForClassrooms = () => {
    try {
      const classrooms = course.value?.classrooms

      if (classrooms && classrooms.length > 0) {
        log.debug('Setting classroom context for SSIM threshold:', classrooms.map(c => c.name).join(', '))
        ssimThresholdService.setCurrentClassrooms(classrooms)
      } else {
        log.debug('No classroom information available, clearing SSIM classroom context')
        ssimThresholdService.setCurrentClassrooms(null)
      }
    } catch (error) {
      log.error('Failed to update SSIM threshold for classrooms:', error)
    }
  }

  // Build the SlideExtractionInput payload from current course/session state.
  const buildExtractionInput = async (): Promise<SlideExtractionInput> => {
    const outputDir = configStore.outputDirectory || '~/Downloads/AutoSlides'
    const mode = modeNow()
    if (resolveLecture) return buildResolvedInput(outputDir, mode)
    const classrooms = course.value?.classrooms ?? null
    // Read once for the run, the metadata below included.
    const settings = readExtractionSettings(classrooms)

    // Course titles are not unique, so the folder carries the course/session
    // ids — otherwise two same-titled lectures resolve to one path and this
    // extraction's slides merge into the other course's folder (mkdir -p).
    //
    // In live mode `course.id` is a BROADCAST id, not a course id
    // (transformLiveStreamToCourse). The real course id rides on
    // `course.courseId` (from the live row's `session.course_id`), and the
    // session id comes from `/v1/live?id=` (the session exists before class).
    // A live folder carries all three, `__c<course>s<session>l<live>`: the
    // session id lets it be found by session, the live id keeps it apart from
    // the recorded extraction of the same session. If the lookup fails the
    // name falls back to `__c<course>l<live>`.
    const isLive = mode === 'live'
    let liveSessionId: string | undefined
    if (isLive) {
      rememberLiveSessionId(course.value?.id, course.value?.liveSessionId)
      liveSessionId = await resolveLiveSessionId(course.value?.id)
    }
    const folderName = buildSlideFolderName(
      {
        courseTitle: course.value?.title,
        sessionTitle: session.value?.title,
        sectionGroupTitle: isLive ? course.value?.session?.section_group_title : undefined,
      },
      isLive
        ? { courseId: course.value?.courseId, sessionId: liveSessionId, liveId: course.value?.id }
        : { courseId: course.value?.id, sessionId: session.value?.session_id },
    )

    const slideOutputPath = `${outputDir}/${folderName}`
    await window.electronAPI.slideExtraction.ensureDirectory(slideOutputPath)

    // Record per-folder metadata (best-effort). Playback extraction is "watch
    // mode" (the user is watching — completeness unverifiable), whether live or
    // recorded; the task queue drives the same composable but is unattended, so
    // it records 'auto'. Live folders now get metadata too (kind: 'live').
    // Offline/web-capture paths don't use this composable and stay metadata-free.
    {
      const sessionId = isLive
        ? liveSessionId
        : session.value?.session_id ? String(session.value.session_id) : undefined
      // Live rows carry no `session` object of their own, but their
      // `section_group_title` ("第21周 星期日 第2大节") is the same string a
      // recorded session uses as its title, and encodes week + weekday.
      const liveSessionTitle = isLive ? course.value?.session?.section_group_title : undefined
      const liveSessionParts = parseSessionTitle(liveSessionTitle)
      void recordRecordedExtraction({
        folderPath: slideOutputPath,
        extractor: 'builtin',
        kind: mode === 'live' ? 'live' : 'recorded',
        trigger: isTaskExtraction?.() ? 'auto' : 'watch',
        ssimThreshold: settings.ssimThreshold,
        source: {
          // Live: `course.id` is a broadcast id and must NOT be written as a
          // courseId — the Index keys on courseId/sessionId and would treat each
          // broadcast as its own course. The real course id is `course.courseId`.
          courseId: isLive ? course.value?.courseId : course.value?.id,
          liveId: isLive ? course.value?.id : undefined,
          // Live rows carry no number; the live detail read for the session id has it.
          courseNumber: isLive ? knownLiveCourseNumber(course.value?.id) : course.value?.number,
          courseTitle: course.value?.title,
          sessionId,
          sessionTitle: session.value?.title ?? liveSessionTitle,
          instructor: course.value?.instructor,
          professors: course.value?.professors,
          semester: course.value?.semester,
          schoolYear: course.value?.school_year,
          college: course.value?.college_name,
          classrooms: course.value?.classrooms?.map(c => c.name),
          weekNumber: session.value?.week_number ?? liveSessionParts?.weekNumber,
          day: session.value?.day ?? liveSessionParts?.day,
        },
      })
    }

    // Reuse the stable per-composable id (set eagerly above). Keeping it stable
    // across start/stop means the manager reuses this PlaybackPage's own pipeline
    // and the DOM's data-extractor-instance keeps matching it.
    const instanceId = extractorInstanceId.value as string

    return {
      mode,
      instanceId,
      sourceMode: 'video',
      videoElementProvider: videoElementProvider.value ?? undefined,
      outputPath: slideOutputPath,
      courseInfo: {
        courseName: course.value?.title,
        sessionTitle: session.value?.title || course.value?.session?.section_group_title,
        mode,
      },
      initialPlaybackRate: Number(currentPlaybackRate.value),
      settings,
    }
  }

  // The same input for a lecture named by `resolveLecture`: the folder a
  // Yanhekt extraction of it would use, and the metadata it was given. A live
  // class without a broadcast id is marked in its name instead, so its slides
  // never join those of the recording; a session id would claim that
  // recording's extraction as done, so it stays out too.
  const buildResolvedInput = async (outputDir: string, mode: ExtractionMode): Promise<SlideExtractionInput> => {
    const lecture = await resolveLecture!(mode)
    if (!lecture) throw new Error('The lecture could not be looked up')
    const unmatchedLive = mode === 'live' && !lecture.liveId
    const folderName = buildSlideFolderName(
      {
        courseTitle: lecture.courseTitle,
        sessionTitle: unmatchedLive
          ? [lecture.sessionTitle, LIVE_FOLDER_MARK].filter(Boolean).join('_')
          : lecture.sessionTitle,
      },
      unmatchedLive
        ? { courseId: lecture.courseId }
        : { courseId: lecture.courseId, sessionId: lecture.sessionId, liveId: lecture.liveId },
    )
    const slideOutputPath = `${outputDir}/${folderName}`
    await window.electronAPI.slideExtraction.ensureDirectory(slideOutputPath)
    const settings = readExtractionSettings((lecture.source.classrooms ?? []).map(name => ({ name })))
    void recordRecordedExtraction({
      folderPath: slideOutputPath,
      extractor: 'builtin',
      kind: mode === 'live' ? 'live' : 'recorded',
      trigger: isTaskExtraction?.() ? 'auto' : 'watch',
      ssimThreshold: settings.ssimThreshold,
      source: lecture.source,
    })
    return {
      mode,
      instanceId: extractorInstanceId.value as string,
      sourceMode: 'video',
      videoElementProvider: videoElementProvider.value ?? undefined,
      outputPath: slideOutputPath,
      courseInfo: { courseName: lecture.courseTitle, sessionTitle: lecture.sessionTitle, mode },
      // Live always plays at 1x, whatever rate a recording was left at.
      initialPlaybackRate: mode === 'live' ? 1 : Number(currentPlaybackRate.value),
      settings,
    }
  }

  // Preserved for callers that still invoke initializeSlideExtraction()
  // directly (e.g. setting up output paths before toggling). The new run()
  // path also rebuilds the input internally, so this is now a no-op success
  // path on the data we'd hand to the pipeline.
  const initializeSlideExtraction = async () => {
    try {
      updateSSIMThresholdForClassrooms()
      // Rebuild the input as a side effect (validates directory + sets instanceId).
      await buildExtractionInput()
    } catch (error) {
      log.error('Failed to initialize slide extraction:', error)
      throw error
    }
  }

  // Toggle slide extraction
  const toggleSlideExtraction = async () => {
    const ticket = ++startTicket
    if (isSlideExtractionEnabled.value) {
      try {
        const input = await buildExtractionInput()
        if (ticket !== startTicket) return
        // The other mode's slides are in another folder: they leave the gallery.
        if (lastMode && lastMode !== input.mode) extractedSlides.value = []
        lastMode = input.mode
        // Set before the run, whose first status already reports it running.
        slidesFolderName.value = input.outputPath?.split('/').at(-1) ?? null
        const handle = await slideExtractionManager.run(input, {
          onStatusChanged: (status) => {
            slideExtractionStatus.value = {
              isRunning: status.isRunning,
              slideCount: status.slideCount,
              verificationState: status.verificationState,
              currentVerification: status.currentVerification,
            }
          },
        })
        if (ticket !== startTicket) {
          // Switched off while it was starting.
          handle?.stop()
          return
        }
        if (!handle) {
          isSlideExtractionEnabled.value = false
          return
        }
        slideExtractorInstance.value = handle
        updateSlideExtractionStatus()
      } catch (error) {
        log.error('Failed to start slide extraction:', error)
        if (ticket === startTicket) isSlideExtractionEnabled.value = false
      }
    } else {
      // Stop slide extraction
      if (slideExtractorInstance.value) {
        slideExtractorInstance.value.stop()
        slideExtractionStatus.value.isRunning = false
      }
    }
  }

  // Update slide extraction status
  const updateSlideExtractionStatus = () => {
    if (slideExtractorInstance.value) {
      const status = slideExtractorInstance.value.getStatus()
      slideExtractionStatus.value = {
        isRunning: status.isRunning,
        slideCount: status.slideCount,
        verificationState: status.verificationState,
        currentVerification: status.currentVerification
      }
    }
  }

  // Handle slide extracted event
  const onSlideExtracted = async (event: CustomEvent) => {
    const { slide, instanceId, mode: eventMode } = event.detail
    // Only handle events from our instance
    if (instanceId === extractorInstanceId.value && eventMode === modeNow()) {
      extractedSlides.value.push(slide)
      updateSlideExtractionStatus()
    }
  }

  // Handle slides cleared event
  const onSlidesCleared = (event: CustomEvent) => {
    const { instanceId, mode: eventMode } = event.detail
    // Only handle events from our instance
    if (instanceId === extractorInstanceId.value && eventMode === modeNow()) {
      extractedSlides.value = []
      updateSlideExtractionStatus()
    }
  }

  // Setup event listeners
  const setupEventListeners = () => {
    slideExtractedHandler = onSlideExtracted
    slidesClearedHandler = onSlidesCleared
    window.addEventListener('slideExtracted', slideExtractedHandler as unknown as EventListener)
    window.addEventListener('slidesCleared', slidesClearedHandler as EventListener)
  }

  // Remove event listeners
  const removeEventListeners = () => {
    if (slideExtractedHandler) {
      window.removeEventListener('slideExtracted', slideExtractedHandler as unknown as EventListener)
    }
    if (slidesClearedHandler) {
      window.removeEventListener('slidesCleared', slidesClearedHandler as EventListener)
    }
  }

  // Cleanup slide extraction
  const cleanupSlideExtraction = () => {
    startTicket++
    // Stop slide extraction if running
    if (isSlideExtractionEnabled.value && slideExtractorInstance.value) {
      slideExtractorInstance.value.stop()
    }

    // Clean up extractor instance if it was created specifically for this component
    if (extractorInstanceId.value) {
      slideExtractionManager.remove(extractorInstanceId.value)
    }

    // Remove event listeners
    removeEventListeners()
  }

  return {
    // State
    isSlideExtractionEnabled,
    slideExtractionStatus,
    slideExtractorInstance,
    extractorInstanceId,
    extractedSlides,
    slidesFolderName,
    videoElementProvider,

    // Methods
    toggleSlideExtraction,
    initializeSlideExtraction,
    updateSlideExtractionStatus,
    updateSSIMThresholdForClassrooms,
    onSlideExtracted,
    onSlidesCleared,
    cleanupSlideExtraction,
    setupEventListeners,
    removeEventListeners
  }
}
