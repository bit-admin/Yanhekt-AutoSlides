import { courseNumberOf } from './courseNumber'
import { ref, computed, watch, type Ref, type ComputedRef } from 'vue'
import { ApiClient, type LiveStream, type LiveListResponse, type CourseData, type CourseListResponse } from '@shared/services/apiClient'
import { tokenManager } from '@shared/services/authService'
import { openCourse } from './courseSelection'
import { hydrateLiveTitles } from './liveCourseTitles'
import { enrolledCoursesOf, refreshEnrolledCourses } from './enrolledCourses'
import { isDemoMode } from '@shared/services/runtimeEnv'
import { createLatest } from '@shared/utils/latest'
import { createLogger } from '@shared/utils/logger';
import { localeTag, getCurrentLocale } from '@shared/i18n'
const log = createLogger('CourseList');

export interface Course {
  /**
   * Recorded: the course id. **Live: the BROADCAST id** — live rows are keyed by
   * broadcast, and this feeds `streamId`. Use `courseId` when you need
   * the actual course.
   */
  id: string
  /**
   * The real course id. Only set for live streams, where `id` is a broadcast id;
   * for recorded courses `id` already is the course id. Lets two broadcasts of
   * one course group together instead of looking like two courses.
   */
  courseId?: string
  /**
   * Live only: the session behind this broadcast, when the row carried it
   * (`GET /v1/live?id=` detail does; list rows do not). Naming resolves a
   * missing one through `liveSessionIds.ts`.
   */
  liveSessionId?: string
  /**
   * The Chinese course name (`name_zh`). **Canonical** — on-disk folder names,
   * download filenames, Drive note titles, metadata.json and Index uploads all
   * derive from this. Never swap it for a localized string.
   */
  title: string
  /**
   * The English course name (`name_en`), when Yanhekt supplied one. **Display
   * only** — render it through `courseDisplayTitle()`, never into a filename.
   */
  titleEn?: string
  /**
   * The registrar's course number (Yanhekt `number`, Yanhe 2.0 `kcwybm`), when
   * the row had it. Carried to metadata.json with the first write. Recorded
   * courses only; live rows have none.
   */
  number?: string
  instructor: string
  time: string
  status?: number
  subtitle?: string
  schedule_started_at?: string
  schedule_ended_at?: string
  participant_count?: number
  session?: {
    course_id?: number | string
    professor?: {
      name: string
    }
    section_group_title?: string
  }
  target?: string
  target_vga?: string
  /** Classroom camera (Video2). Playback shows it only in developer mode. */
  target_room?: string
  professors?: string[]
  classrooms?: { name: string }[]
  school_year?: string
  semester?: string
  college_name?: string
  /** Course cover URL from Yanhekt; resolve with the bundled default cover as fallback. */
  imageUrl?: string
}

/** Non-empty trimmed string, else undefined (API often sends ""). */
const trimImageUrl = (value?: string | null): string | undefined => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

// Transform functions (shared by the course grid, Home page rows, and Search page)
export const transformLiveStreamToCourse = (stream: LiveStream): Course => {
  const startTime = new Date(stream.schedule_started_at).toLocaleTimeString(localeTag(), {
    hour: '2-digit',
    minute: '2-digit'
  })
  const endTime = new Date(stream.schedule_ended_at).toLocaleTimeString(localeTag(), {
    hour: '2-digit',
    minute: '2-digit'
  })

  return {
    // Broadcast id — see Course.id. The real course id rides alongside so slide
    // folders can group by course while staying unique per broadcast.
    id: stream.id || stream.live_id || '',
    courseId: stream.session?.course_id != null ? String(stream.session.course_id) : undefined,
    liveSessionId: stream.session?.id != null ? String(stream.session.id) : undefined,
    title: stream.title || 'Untitled',
    instructor: stream.session?.professor?.name || 'Unknown',
    time: `${startTime} - ${endTime}`,
    status: stream.status,
    subtitle: stream.subtitle,
    schedule_started_at: stream.schedule_started_at,
    schedule_ended_at: stream.schedule_ended_at,
    participant_count: stream.participant_count,
    session: stream.session,
    target: stream.target,
    target_vga: stream.target_vga,
    target_room: stream.target_room,
    imageUrl: trimImageUrl(stream.img || stream.course?.image_url)
  }
}

export const transformCourseDataToCourse = (courseData: CourseData): Course => {
  const professors = courseData.professors ? courseData.professors.join(', ') : 'Unknown'

  const semesterText = courseData.semester === '1' ? 'Fall' : 'Spring'
  const timeInfo = `${courseData.school_year} ${semesterText}`

  return {
    id: courseData.id,
    title: courseData.name_zh,
    titleEn: courseData.name_en,
    number: courseNumberOf(courseData.number),
    instructor: professors,
    time: timeInfo,
    professors: courseData.professors,
    classrooms: courseData.classrooms,
    school_year: courseData.school_year,
    semester: courseData.semester,
    college_name: courseData.college_name,
    participant_count: courseData.participant_count,
    imageUrl: trimImageUrl(courseData.image_url)
  }
}

// Status helpers (shared by every surface that renders live course cards)
export const getCourseStatusClass = (status?: number): string => {
  switch (status) {
    case 0: return 'status-ended'
    case 1: return 'status-live'
    case 2: return 'status-upcoming'
    default: return 'status-unknown'
  }
}

export const getCourseStatusText = (status: number | undefined, t: (key: string) => string): string => {
  switch (status) {
    case 0: return t('courses.status.ended')
    case 1: return t('courses.status.live')
    case 2: return t('courses.status.upcoming')
    default: return t('courses.status.unknown')
  }
}

export interface UseCourseListOptions {
  mode: Ref<'live' | 'recorded'>
  t: (key: string) => string
  /** The signed-in account's badge; Recorded shows that account's stored enrolled list. */
  owner?: Ref<string>
}

export interface UseCourseListReturn {
  // State
  isLoading: Ref<boolean>
  courses: Ref<Course[]>
  currentPage: Ref<number>
  totalPages: Ref<number>
  errorMessage: Ref<string>

  // Computed
  paginatedCourses: ComputedRef<Course[]>

  // Methods
  fetchPersonalCourses: () => Promise<void>
  goToPage: (page: number) => Promise<void>
  selectCourse: (course: Course) => void
  getStatusClass: (status?: number) => string
  getStatusText: (status?: number) => string
}

export function useCourseList(options: UseCourseListOptions): UseCourseListReturn {
  const { mode, t, owner } = options

  const apiClient = new ApiClient()
  const coursesPerPage = 16

  // Core state
  const isLoading = ref(false)
  const courses = ref<Course[]>([])
  const currentPage = ref(1)
  const totalPages = ref(1)
  const errorMessage = ref('')

  // Computed
  const paginatedCourses = computed(() => courses.value)

  // Recorded reads the stored enrolled list (every term, newest first; main
  // keeps it) and pages it here. Demo mode keeps the server-paged list.
  const storedRecorded = (): boolean => mode.value === 'recorded' && !isDemoMode() && !!owner?.value
  const allRecorded = computed(() => (owner?.value ? enrolledCoursesOf(owner.value) : []))
  const showRecordedPage = () => {
    const all = allRecorded.value
    totalPages.value = Math.max(1, Math.ceil(all.length / coursesPerPage))
    if (currentPage.value > totalPages.value) currentPage.value = totalPages.value
    const start = (currentPage.value - 1) * coursesPerPage
    courses.value = all.slice(start, start + coursesPerPage)
  }
  // Earlier terms fill in after the refresh resolves; follow the store.
  watch(allRecorded, () => {
    if (storedRecorded()) showRecordedPage()
  })

  // Switching the UI to English must fill in the live titles that were skipped
  // while another locale was active — nothing else refetches this grid.
  watch(getCurrentLocale, () => {
    if (mode.value === 'live') void hydrateLiveTitles(courses.value)
  })

  // The grid belongs to its newest fetch. A fetch for another account, mode or
  // page takes over at once (a switch during a slow load must not be skipped,
  // or the old account's rows are what arrives); the one it replaced then
  // writes nothing. The same fetch asked again while it runs is that run:
  // navigation and the account watcher can both land during one load.
  const fetches = createLatest()
  let running: { key: string; done: Promise<void> } | null = null

  const cancelFetch = () => {
    fetches.cancel()
    running = null
    isLoading.value = false
  }

  // Another account (or none): what is loading or shown is no longer this
  // grid's. Recorded follows the stored list by itself (`allRecorded`).
  watch(() => owner?.value, () => {
    cancelFetch()
    errorMessage.value = ''
    if (!storedRecorded()) courses.value = []
  })

  const fetchPersonalCourses = (resetPage = true): Promise<void> => {
    const token = tokenManager.getToken()
    if (!token) {
      cancelFetch()
      errorMessage.value = ''
      return Promise.resolve()
    }

    // Reset to page 1 for new fetches, but not when navigating pages
    if (resetPage) {
      currentPage.value = 1
    }

    const key = [token, owner?.value ?? '', mode.value, currentPage.value].join('\n')
    if (running?.key === key) return running.done

    const current = fetches.begin()
    const done = runFetch(token, current).finally(() => {
      if (current()) running = null
    })
    running = { key, done }
    return done
  }

  const runFetch = async (token: string, current: () => boolean): Promise<void> => {
    if (storedRecorded()) {
      const who = owner!.value
      errorMessage.value = ''
      showRecordedPage()
      // The stored list shows at once; the spinner only covers a first load.
      isLoading.value = courses.value.length === 0
      try {
        const result = await refreshEnrolledCourses(who)
        if (current() && result.kind === 'failed' && enrolledCoursesOf(who).length === 0) {
          errorMessage.value = result.message || 'Failed to fetch personal courses'
        }
      } catch (error: unknown) {
        log.error('Failed to refresh enrolled courses:', error)
      } finally {
        if (current()) {
          isLoading.value = false
          showRecordedPage()
        }
      }
      return
    }

    isLoading.value = true
    errorMessage.value = ''

    try {
      if (mode.value === 'live') {
        const response: LiveListResponse = await apiClient.getPersonalLiveList(token, currentPage.value, coursesPerPage)
        if (!current()) return
        courses.value = response.data.map(transformLiveStreamToCourse)
        totalPages.value = response.last_page
        currentPage.value = response.current_page
        // Live rows carry no name_en; fill it per course id, in the background.
        // Never awaited — the grid renders on the Chinese title immediately.
        void hydrateLiveTitles(courses.value)
      } else {
        const requestOptions = {
          page: currentPage.value,
          pageSize: coursesPerPage
        }
        const response: CourseListResponse = await apiClient.getPersonalCourseList(token, requestOptions)
        if (!current()) return
        courses.value = response.data.map(transformCourseDataToCourse)
        totalPages.value = response.last_page
        currentPage.value = response.current_page
      }
    } catch (error: unknown) {
      log.error('Failed to fetch personal courses:', error)
      if (!current()) return
      errorMessage.value = (error instanceof Error && error.message) || 'Failed to fetch personal courses'
      courses.value = []
    } finally {
      if (current()) isLoading.value = false
    }
  }

  const goToPage = async (page: number) => {
    if (page >= 1 && page <= totalPages.value && page !== currentPage.value) {
      currentPage.value = page
      if (storedRecorded()) {
        showRecordedPage()
        return
      }
      await fetchPersonalCourses(false) // Don't reset page when navigating
    }
  }

  // Status helpers
  const getStatusClass = (status?: number): string => getCourseStatusClass(status)
  const getStatusText = (status?: number): string => getCourseStatusText(status, t)

  // Course selection
  const selectCourse = (course: Course) => {
    openCourse(mode.value, course)
  }

  return {
    // State
    isLoading,
    courses,
    currentPage,
    totalPages,
    errorMessage,

    // Computed
    paginatedCourses,

    // Methods
    fetchPersonalCourses,
    goToPage,
    selectCourse,
    getStatusClass,
    getStatusText
  }
}
