// Ported from autoslides/src/renderer/features/video/useSlideExtraction.ts.
// Web changes: output goes to an IndexedDB folder (no output directory /
// ensureDirectory), metadata is written via slideStore (always watch-mode —
// there is no task queue on the web), slides arrive through the adapter's
// onSlideExtracted callback instead of window CustomEvents. Post-processing
// runs automatically after each slide when enabled, or via the gallery
// button. It runs detached so navigation doesn't cancel it.

import { computed, ref, shallowRef, type Ref } from 'vue'
import {
  slideExtractionManager,
  CanvasTaintedError,
  type SlideExtractionHandle,
  type SlideExtractionInput,
  type ExtractedSlide,
} from '../../lib/processing'
import { resolveSsimThreshold } from '../../lib/extractionDefaults'
import { getSlideBlob, recordWatchExtraction, setFolderCourseNumber, slideId } from '../../lib/slideStore'
import { courseNumberOf } from '../../lib/courseNumberLookup'
import { authStore } from '../../stores/authStore'
import type { TrashReason } from '../../lib/slideStore'
import { sanitizeFileName } from '../../lib/sanitizeFileName'
import { buildLectureIdSuffix, parseSessionTitle } from '../../lib/toolFolders'
import {
  runPostProcessing,
  triggerAutoPostProcessing,
  postProcessingStatus,
} from '../../lib/postProcessing/runner'
import { configStore } from '../../stores/configStore'
import type { Course } from '../useCourseList'
import { courseTermKey, type SessionData } from '../../lib/api'
import { demoHooks } from '../../lib/demoRegistry'
import { rememberLiveSessionId, resolveLiveSessionId } from '../liveSessionIds'
import { createLogger } from '../../lib/logger'
const log = createLogger('VideoSlideExtraction')

export interface SlideExtractionStatus {
  isRunning: boolean
  slideCount: number
  verificationState: string
  currentVerification: number
}

export interface UseSlideExtractionOptions {
  mode: 'live' | 'recorded'
  course: Ref<Course | null>
  session: Ref<SessionData | null>
  currentPlaybackRate: Ref<number>
}

export function useSlideExtraction(options: UseSlideExtractionOptions) {
  const { mode, course, session, currentPlaybackRate } = options

  // State
  const isSlideExtractionEnabled = ref(false)
  const slideExtractionStatus = ref<SlideExtractionStatus>({
    isRunning: false,
    slideCount: 0,
    verificationState: 'none',
    currentVerification: 0,
  })
  const slideExtractorInstance = shallowRef<SlideExtractionHandle | null>(null)
  // Stable, unique id for THIS composable instance (one per PlaybackPage).
  const extractorInstanceId = ref<string>(
    `${mode}_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`,
  )
  const extractedSlides = ref<ExtractedSlide[]>([])
  // Direct accessor to THIS page's own <video> element, attached by the
  // component after useVideoPlayer is created.
  const videoElementProvider = shallowRef<(() => HTMLVideoElement | null) | null>(null)
  // The IndexedDB folder the current/last run writes into (drives the
  // post-processing status readout in the extraction panel).
  const currentFolder = ref<string | null>(null)
  // Set when frame capture is impossible in this browser (tainted canvas on
  // the Safari native-HLS path); the panel swaps the toggle for a notice.
  const captureNotSupported = ref(false)

  // Demo build: the player shows a poster rather than a video, so there are no
  // frames to compare. A run is a canned one: in progress with its captures on
  // the strip, what a real extraction looks like a third of the way through.
  const startDemoRun = () => {
    if (!demoHooks.playback) return
    const seed = demoHooks.playback.extraction()
    isSlideExtractionEnabled.value = true
    currentFolder.value = seed.folder
    extractedSlides.value = seed.slides.map((slide) => ({ ...slide, imageData: null }))
    slideExtractionStatus.value = {
      isRunning: true,
      slideCount: seed.slides.length,
      verificationState: 'none',
      currentVerification: 0,
    }
  }
  if (__DEMO__ && demoHooks.playback?.extractsOnOpen(mode, String(session.value?.session_id ?? ''))) {
    startDemoRun()
  }

  // Course titles are not unique (re-offered courses, parallel sections), and
  // the IndexedDB folder store is keyed by this name — without the id block two
  // distinct lectures would share one folder record. Mirrors the desktop app's
  // `buildSlideFolderName`; the `__` delimiter is safe because sanitizeFileName
  // collapses `_{2,}`, so it is appended after sanitizing.
  const buildFolderName = (liveSessionId?: string): string => {
    let folderName = 'slides'
    if (course.value?.title) {
      folderName += `_${sanitizeFileName(course.value.title)}`
    }
    if (session.value?.title) {
      folderName += `_${sanitizeFileName(session.value.title)}`
    } else if (course.value?.session?.section_group_title && mode === 'live') {
      folderName += `_${sanitizeFileName(course.value.session.section_group_title)}`
    }
    // Live: `course.id` is a broadcast id, not a course id — its own slot, so it
    // still makes the folder unique per broadcast without masquerading as a course.
    // The session id (from `/v1/live?id=`) rides along: `__c…s…l…` can be found
    // by session yet stays apart from the recorded extraction of that session.
    return `${folderName}${buildLectureIdSuffix(
      mode === 'live'
        ? { courseId: course.value?.courseId, sessionId: liveSessionId, liveId: course.value?.id }
        : { courseId: course.value?.id, sessionId: session.value?.session_id },
    )}`
  }

  /**
   * The recorded lecture's folder and metadata source, without starting an
   * extraction: where saved server slides go (the folder extraction of this
   * lecture writes).
   */
  const recordedLecture = () => ({
    folder: buildFolderName(),
    courseId: course.value?.id === undefined || course.value?.id === null ? '' : String(course.value.id),
    source: {
      courseId: course.value?.id,
      courseTitle: course.value?.title,
      sessionId: session.value?.session_id ? String(session.value.session_id) : undefined,
      sessionTitle: session.value?.title,
      instructor: course.value?.instructor,
      professors: course.value?.professors,
      semester: course.value?.semester,
      schoolYear: course.value?.school_year,
      college: course.value?.college_name,
      classrooms: course.value?.classrooms?.map((c) => c.name),
      weekNumber: session.value?.week_number,
      day: session.value?.day,
    },
  })

  /** Drop the strip's slides when their folder was replaced by something else. */
  const forgetSlidesOf = (folder: string) => {
    if (currentFolder.value !== folder) return
    for (const slide of extractedSlides.value) {
      if (slide.dataUrl?.startsWith('blob:')) URL.revokeObjectURL(slide.dataUrl)
    }
    extractedSlides.value = []
  }

  // The player holds the course id but not its registrar number, which every
  // folder keeps. Written after the metadata, so a slow or failed lookup never
  // holds it up. Same rule as the desktop's slideMetadataIpc.
  const addCourseNumber = async (folder: string, courseId: unknown): Promise<void> => {
    const id = courseId === undefined || courseId === null ? '' : String(courseId)
    if (!id) return
    // The page's course term, when this is that course (an earlier term asks the Index).
    const term = course.value && String(course.value.id) === id ? courseTermKey(course.value) : null
    const courseNumber = await courseNumberOf(id, authStore.token.value, term)
    if (courseNumber) await setFolderCourseNumber(folder, id, courseNumber)
  }

  // Build the SlideExtractionInput payload from current course/session state.
  const buildExtractionInput = async (): Promise<SlideExtractionInput> => {
    let liveSessionId: string | undefined
    if (mode === 'live') {
      rememberLiveSessionId(course.value?.id, course.value?.liveSessionId)
      liveSessionId = await resolveLiveSessionId(course.value?.id)
    }
    const folderName = buildFolderName(liveSessionId)
    currentFolder.value = folderName

    // Record per-folder metadata (best-effort). All web extractions are watch
    // mode: the user is watching, completeness is unverifiable.
    const sessionId =
      mode === 'live'
        ? liveSessionId
        : session.value?.session_id ? String(session.value.session_id) : undefined
    // Live rows have no `session` of their own, but `section_group_title` is the
    // same string a recorded session uses as its title and encodes week + day.
    const liveSessionTitle =
      mode === 'live' ? course.value?.session?.section_group_title : undefined
    const liveSessionParts = parseSessionTitle(liveSessionTitle)
    // Live folders get no number, as on the desktop (it skips a source with a liveId).
    const numberCourseId = mode === 'live' ? undefined : course.value?.id
    void recordWatchExtraction({
      folder: folderName,
      kind: mode === 'live' ? 'live' : 'recorded',
      ssimThreshold: resolveSsimThreshold(course.value?.classrooms ?? null),
      source: {
        // Live: `course.id` is a broadcast id and must not be stored as a
        // courseId; the real course is `course.courseId`.
        courseId: mode === 'live' ? course.value?.courseId : course.value?.id,
        liveId: mode === 'live' ? course.value?.id : undefined,
        courseTitle: course.value?.title,
        sessionId,
        sessionTitle: session.value?.title ?? liveSessionTitle,
        instructor: course.value?.instructor,
        professors: course.value?.professors,
        semester: course.value?.semester,
        schoolYear: course.value?.school_year,
        college: course.value?.college_name,
        classrooms: course.value?.classrooms?.map((c) => c.name),
        weekNumber: session.value?.week_number ?? liveSessionParts?.weekNumber,
        day: session.value?.day ?? liveSessionParts?.day,
      },
    })
      .then(() => addCourseNumber(folderName, numberCourseId))
      .catch((error) => {
        log.error('Failed to record extraction metadata:', error)
      })

    return {
      mode,
      instanceId: extractorInstanceId.value,
      sourceMode: 'video',
      videoElementProvider: videoElementProvider.value ?? undefined,
      outputPath: folderName,
      courseInfo: {
        courseName: course.value?.title,
        sessionTitle: session.value?.title || course.value?.session?.section_group_title,
        mode,
      },
      initialPlaybackRate: Number(currentPlaybackRate.value),
      classrooms: course.value?.classrooms ?? null,
    }
  }

  // Splice a post-processing-removed slide out of the reactive gallery mirror
  // (and release its object URL — the strip won't render it again).
  // Exception: ai_filtered_edit stays visible on the strip so the user can
  // still see the uncropped frame; IndexedDB still has the trash move.
  const removeSlideByFilename = (filename: string, reason: TrashReason) => {
    if (reason === 'ai_filtered_edit') return
    const index = extractedSlides.value.findIndex((slide) => `${slide.title}.png` === filename)
    if (index >= 0) {
      const [removed] = extractedSlides.value.splice(index, 1)
      if (removed?.dataUrl) URL.revokeObjectURL(removed.dataUrl)
    }
  }

  // After phase-3 in-place auto-crop, re-read the cropped PNG from IDB so the
  // strip/lightbox show cropped pixels instead of the pre-crop object URL.
  const refreshSlideAfterCrop = async (filename: string) => {
    const slide = extractedSlides.value.find((s) => `${s.title}.png` === filename)
    if (!slide) return
    const folder = currentFolder.value
    if (!folder) return
    try {
      const blob = await getSlideBlob(slideId(folder, filename))
      if (!blob) return
      const nextUrl = URL.createObjectURL(blob)
      const prevUrl = slide.dataUrl
      slide.dataUrl = nextUrl
      if (prevUrl && prevUrl.startsWith('blob:')) URL.revokeObjectURL(prevUrl)
    } catch (err) {
      log.warn(`Failed to refresh strip thumbnail after auto-crop for ${filename}:`, err)
    }
  }

  const galleryHooks = {
    onItemRemoved: removeSlideByFilename,
    onItemCropped: refreshSlideAfterCrop,
  }

  // Toggle slide extraction (bound to the panel checkbox's v-model + @change).
  const toggleSlideExtraction = async () => {
    if (__DEMO__ && demoHooks.playback) {
      if (isSlideExtractionEnabled.value) startDemoRun()
      else slideExtractionStatus.value.isRunning = false
      return
    }
    if (isSlideExtractionEnabled.value) {
      try {
        const input = await buildExtractionInput()
        const handle = await slideExtractionManager.run(input, {
          onStatusChanged: (status) => {
            slideExtractionStatus.value = {
              isRunning: status.isRunning,
              slideCount: status.slideCount,
              verificationState: status.verificationState,
              currentVerification: status.currentVerification,
            }
          },
          onSlideExtracted: (slide) => {
            extractedSlides.value.push(slide)
            const folder = currentFolder.value
            if (!folder) return
            if (configStore.autoPostProcessingLive !== false) {
              void triggerAutoPostProcessing(folder, mode, galleryHooks)
            }
          },
          onSlidesCleared: () => {
            extractedSlides.value = []
          },
          onError: (error) => {
            if (error instanceof CanvasTaintedError) {
              log.error('Frame capture unavailable (tainted canvas) — stopping extraction')
              captureNotSupported.value = true
              isSlideExtractionEnabled.value = false
              slideExtractorInstance.value?.stop()
            }
          },
        })
        if (!handle) {
          isSlideExtractionEnabled.value = false
          return
        }
        slideExtractorInstance.value = handle
        updateSlideExtractionStatus()
      } catch (error) {
        log.error('Failed to start slide extraction:', error)
        isSlideExtractionEnabled.value = false
      }
    } else {
      // Stop slide extraction
      if (slideExtractorInstance.value) {
        slideExtractorInstance.value.stop()
        slideExtractionStatus.value.isRunning = false
      }
    }
  }

  /** Whether the current folder has a post-processing run in flight. */
  const isPostProcessing = computed(
    () =>
      currentFolder.value !== null &&
      postProcessingStatus[currentFolder.value]?.state === 'running',
  )

  // Manual post-processing trigger (the panel's Post-process button, desktop
  // gallery parity). Detached: survives navigation away from the playback page.
  const executePostProcessing = () => {
    if (!currentFolder.value || isPostProcessing.value) return
    void runPostProcessing(currentFolder.value, mode, galleryHooks)
  }

  /** Stop extraction if running and flip the toggle off (stream-switch guard). */
  const forceStopSlideExtraction = () => {
    if (isSlideExtractionEnabled.value) {
      isSlideExtractionEnabled.value = false
      slideExtractorInstance.value?.stop()
      slideExtractionStatus.value.isRunning = false
    }
  }

  const updateSlideExtractionStatus = () => {
    if (slideExtractorInstance.value) {
      const status = slideExtractorInstance.value.getStatus()
      slideExtractionStatus.value = {
        isRunning: status.isRunning,
        slideCount: status.slideCount,
        verificationState: status.verificationState,
        currentVerification: status.currentVerification,
      }
    }
  }

  // Cleanup slide extraction (component unmount). A post-processing run
  // started via the button is detached and keeps going; un-post-processed
  // slides simply stay in the folder for the Slides page.
  const cleanupSlideExtraction = () => {
    if (isSlideExtractionEnabled.value && slideExtractorInstance.value) {
      slideExtractorInstance.value.stop()
    }
    slideExtractionManager.remove(extractorInstanceId.value)
  }

  return {
    // State
    isSlideExtractionEnabled,
    slideExtractionStatus,
    slideExtractorInstance,
    extractorInstanceId,
    extractedSlides,
    videoElementProvider,
    currentFolder,
    captureNotSupported,
    isPostProcessing,

    // Methods
    toggleSlideExtraction,
    executePostProcessing,
    recordedLecture,
    forgetSlidesOf,
    addCourseNumber,
    forceStopSlideExtraction,
    updateSlideExtractionStatus,
    cleanupSlideExtraction,
  }
}

export type UseSlideExtractionReturn = ReturnType<typeof useSlideExtraction>
