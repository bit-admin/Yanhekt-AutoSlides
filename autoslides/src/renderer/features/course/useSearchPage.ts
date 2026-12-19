import { computed, ref, watch } from 'vue'
import { ApiClient, type LiveListResponse, type CourseListResponse, type SemesterOption } from '@shared/services/apiClient'
import { tokenManager } from '@shared/services/authService'
import { navigationStore } from './navigationStore'
import { openCourse } from './courseSelection'
import { transformLiveStreamToCourse, transformCourseDataToCourse, type Course } from './useCourseList'
import { hydrateLiveTitles } from './liveCourseTitles'
import { getCurrentLocale } from '@shared/i18n'
import { configStore } from '@shared/services/configStore'
import { fillIndexCourses, indexRowToCourse } from './courseIndexSearch'
import { isEarlierTermOption as isEarlierTerm, termKeyOfOption, termOptionsBackFrom } from '@common/termOptions'
import { createLogger } from '@shared/utils/logger';
import { createLatest } from '@shared/utils/latest';
const log = createLogger('SearchPage');

const SEARCH_DEBOUNCE_MS = 400
/** Settle time for semester checkbox runs — shorter than typing. */
const SEMESTER_DEBOUNCE_MS = 250
const RESULTS_PER_PAGE = 16

const apiClient = new ApiClient()

// Module-singleton search state: the left-panel search bar writes the keyword,
// SearchPage.vue renders the results, and results persist across navigation.
const keyword = ref('')
/**
 * `yanhe2` is the Yanhe 2.0 catalogue. This module only holds the switch for
 * it: that search, its terms and its results live in `features/yanhe2`
 * (`useYanhe2Search`), which SearchPage.vue feeds this keyword.
 */
export type SearchMode = 'live' | 'recorded' | 'yanhe2'
const mode = ref<SearchMode>('recorded')
/** The current term back to 2023 Fall; see `availableSemesters` for what the picker lists. */
const baseSemesters = ref<SemesterOption[]>([])
// The one term searched, as a one-element array (the picker's shape). There is
// no "all semesters" search on Yanhekt any more (Yanhe 2.0 keeps its own).
// `semesterInitialized` keeps the auto-pick of the current term to the first time.
const selectedSemesterIds = ref<number[]>([])
const semesterInitialized = ref(false)
/**
 * Why a course index search shows no grid: `type` before any keyword (the
 * index has no "everything" listing), `local-missing` when the chosen copy on
 * this computer lacks the term, `online-term` when the AutoSlides Index does
 * not cover it, `online-failed` when it did not answer, `online-busy` when it
 * asked this account to wait (HTTP 429), `online-blocked` when a block or
 * challenge page came back, `online-account-blocked` when AutoSlides blocked this
 * account, `online-sign-in` when it did not accept the sign-in. Null otherwise.
 */
export type IndexNotice = 'type' | 'local-missing' | 'online-term' | 'online-failed' | 'online-busy' | 'online-blocked' | 'online-account-blocked' | 'online-sign-in'
const indexNotice = ref<IndexNotice | null>(null)

/** What the term picker lists: the current term back to 2023 Fall. */
const availableSemesters = computed<SemesterOption[]>(() => baseSemesters.value)

const results = ref<Course[]>([])

// Results persist across navigation, so a language switch has to fill in the
// live titles that were skipped while another locale was active.
watch(getCurrentLocale, () => {
  if (mode.value === 'live') void hydrateLiveTitles(results.value)
})
const currentPage = ref(1)
const totalPages = ref(1)
const isLoading = ref(false)
const errorMessage = ref('')
const hasSearched = ref(false)
const resultsStale = ref(false)

let debounceTimer: ReturnType<typeof setTimeout> | null = null
// Only the newest search writes. A search goes stale the moment what is asked
// for changes (keyword, term, mode), not when the debounced replacement starts,
// and also when the account it was sent for is no longer the one signed in.
const searches = createLatest()

/** What is being asked for changed: nothing in flight may write any more. */
const dropInFlight = () => {
  searches.cancel()
  isLoading.value = false
  // The rows on screen answer the previous question until the new one lands.
  resultsStale.value = true
}

const cancelPendingSearch = () => {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
}

const ensureSemesters = async () => {
  if (baseSemesters.value.length > 0) return
  try {
    // Yanhekt names only the current term; earlier ones are listed from it.
    const [current] = await apiClient.getAvailableSemesters()
    baseSemesters.value = current ? termOptionsBackFrom(current) : []
  } catch (error) {
    log.error('Failed to load available semesters:', error)
  }
}

const selectLatestSemester = async () => {
  await ensureSemesters()
  if (availableSemesters.value.length > 0) {
    selectedSemesterIds.value = [availableSemesters.value[0].id]
  }
  semesterInitialized.value = true
}

const executeSearch = async (resetPage = true) => {
  cancelPendingSearch()

  // Not a Yanhekt search: `useYanhe2Search` follows the keyword on its own.
  if (mode.value === 'yanhe2') {
    dropInFlight()
    resultsStale.value = false
    return
  }

  const token = tokenManager.getToken()
  if (!token) {
    dropInFlight()
    errorMessage.value = ''
    results.value = []
    hasSearched.value = false
    isLoading.value = false
    resultsStale.value = false
    return
  }

  if (resetPage) {
    currentPage.value = 1
  }

  const newest = searches.begin()
  const current = () => newest() && tokenManager.getToken() === token
  errorMessage.value = ''
  hasSearched.value = true
  indexNotice.value = null

  // The course index answers earlier terms (Yanhekt's search covers only the
  // current one), and the current term too when Settings → General → Search
  // picks it over Yanhekt. `begin` above already made any in-flight search stale.
  if (mode.value === 'recorded') {
    const picked = availableSemesters.value.find((t) => t.id === selectedSemesterIds.value[0])
    if (picked && (isEarlierTerm(picked.id) || configStore.currentTermSearchSource !== 'yanhekt')) {
      await searchIndex(termKeyOfOption(picked), token, current, !isEarlierTerm(picked.id))
      // An answer for an account that has since changed ends its own spinner.
      if (newest()) {
        isLoading.value = false
        resultsStale.value = false
      }
      return
    }
  }

  isLoading.value = true

  try {
    if (mode.value === 'live') {
      const response: LiveListResponse = await apiClient.searchLiveList(token, keyword.value.trim(), currentPage.value, RESULTS_PER_PAGE)
      if (!current()) return
      results.value = response.data.map(transformLiveStreamToCourse)
      // Live rows have no name_en — fill it per course, in the background.
      void hydrateLiveTitles(results.value)
      totalPages.value = response.last_page
      currentPage.value = response.current_page
    } else {
      const response: CourseListResponse = await apiClient.getCourseList(token, {
        keyword: keyword.value.trim(),
        semesters: [...selectedSemesterIds.value],
        page: currentPage.value,
        pageSize: RESULTS_PER_PAGE
      })
      if (!current()) return
      results.value = response.data.map(transformCourseDataToCourse)
      totalPages.value = response.last_page
      currentPage.value = response.current_page
    }
  } catch (error: unknown) {
    if (!current()) return
    log.error('Search failed:', error)
    errorMessage.value = (error instanceof Error && error.message) || 'Failed to search courses'
    results.value = []
  } finally {
    if (newest()) {
      isLoading.value = false
      resultsStale.value = false
    }
  }
}

/** Clear the grid and say why the index shows nothing. */
const showIndexNotice = (notice: IndexNotice) => {
  results.value = []
  totalPages.value = 1
  currentPage.value = 1
  isLoading.value = false
  indexNotice.value = notice
}

/**
 * `fill`: whether the cards are filled from Yanhekt's `/v1/course`. Not for an
 * earlier term, whose course detail Yanhekt refuses (`12121028`).
 */
const searchIndex = async (term: string, token: string, current: () => boolean, fill: boolean) => {
  const text = keyword.value.trim()
  if (!text) {
    showIndexNotice('type')
    return
  }
  isLoading.value = true
  try {
    const answer = await apiClient.searchCourseIndex(token, term, text, currentPage.value, RESULTS_PER_PAGE)
    if (!current()) return
    if (!answer.ok) {
      if (answer.reason === 'sign-in' || answer.reason === 'yanhekt') results.value = []
      else if (answer.reason === 'local-missing') showIndexNotice('local-missing')
      else if (answer.code === 'term-not-indexed') showIndexNotice('online-term')
      else if (answer.code === 'bad-param' || answer.code === 'term-required') results.value = []
      else if (answer.code === 'rate-limited') showIndexNotice('online-busy')
      else if (answer.code === 'blocked') showIndexNotice('online-blocked')
      else if (answer.code === 'account-blocked') showIndexNotice('online-account-blocked')
      else if (answer.code === 'sign-in') showIndexNotice('online-sign-in')
      else showIndexNotice('online-failed')
      return
    }
    results.value = answer.courses.map((row) => indexRowToCourse(row, term))
    totalPages.value = answer.lastPage
    currentPage.value = answer.page
    // Names and teachers show at once; the rest arrives card by card.
    if (fill) void fillIndexCourses(results.value, apiClient, token, current)
  } catch (error: unknown) {
    if (!current()) return
    log.error('Course index search failed:', error)
    errorMessage.value = (error instanceof Error && error.message) || 'Failed to search courses'
    results.value = []
  } finally {
    if (current()) {
      isLoading.value = false
      resultsStale.value = false
    }
  }
}

// A changed search source re-runs a recorded search in view.
watch(() => [configStore.currentTermSearchSource, configStore.earlierTermSearchSource], () => {
  if (hasSearched.value && mode.value === 'recorded') void executeSearch()
})

// Search-as-you-type: debounce while the Search page is active.
watch(keyword, () => {
  dropInFlight()
  currentPage.value = 1
  if (navigationStore.activeNav.value !== 'search') return
  cancelPendingSearch()
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    executeSearch()
  }, SEARCH_DEBOUNCE_MS)
})

// Text typed elsewhere waits for this page; coming back by any route runs it,
// so the grid is never left dimmed and locked.
watch(() => navigationStore.activeNav.value, (nav) => {
  if (nav === 'search' && resultsStale.value && hasSearched.value && debounceTimer === null) void executeSearch()
})

const goToPage = async (page: number) => {
  if (resultsStale.value) return
  if (page >= 1 && page <= totalPages.value && page !== currentPage.value) {
    currentPage.value = page
    await executeSearch(false)
  }
}

const setMode = async (m: SearchMode) => {
  if (mode.value === m) return
  dropInFlight()
  mode.value = m
  if (m === 'recorded' && !semesterInitialized.value) {
    await selectLatestSemester()
  }
  await executeSearch()
}

/**
 * One term at a time. Debounced so flicking through terms costs one search.
 *
 * Reuses `debounceTimer` (and so `cancelPendingSearch`) rather than adding a
 * second timer, so a keystroke and a term change cannot both be pending.
 */
const setSemesters = (ids: number[]) => {
  if (ids.length === 0) return
  selectedSemesterIds.value = ids.slice(0, 1)
  semesterInitialized.value = true
  dropInFlight()
  cancelPendingSearch()
  debounceTimer = setTimeout(() => {
    debounceTimer = null
    void executeSearch()
  }, SEMESTER_DEBOUNCE_MS)
}


// Clicking the sidebar search bar opens the Search page; the first visit runs
// an initial search immediately (empty keyword is a valid search). Focus alone
// does nothing: tabbing past the field must not leave the page.
const handleSidebarFocus = async () => {
  navigationStore.navigate('search')
  // Text typed on another page has not been searched yet.
  if (resultsStale.value && hasSearched.value) {
    await executeSearch()
    return
  }
  if (!hasSearched.value && !isLoading.value) {
    if (mode.value === 'recorded' && !semesterInitialized.value) {
      await selectLatestSemester()
    }
    await executeSearch()
  }
}

const handleSidebarEnter = () => {
  navigationStore.navigate('search')
  executeSearch()
}

// Home page saved-course click: prefill and run.
const openSavedSearch = async (kw: string, m: 'live' | 'recorded') => {
  cancelPendingSearch()
  dropInFlight()
  keyword.value = kw
  mode.value = m
  navigationStore.navigate('search')
  if (m === 'recorded') {
    await selectLatestSemester()
  }
  // The keyword watcher scheduled a debounce; run immediately instead.
  await executeSearch()
}

const selectResult = (course: Course) => {
  if (mode.value === 'yanhe2') return
  openCourse(mode.value, course)
}

export function useSearchPage() {
  return {
    keyword,
    mode,
    availableSemesters,
    selectedSemesterIds,
    indexNotice,
    results,
    currentPage,
    totalPages,
    isLoading,
    resultsStale,
    errorMessage,
    hasSearched,
    executeSearch,
    goToPage,
    setMode,
    setSemesters,
    handleSidebarFocus,
    handleSidebarEnter,
    openSavedSearch,
    selectResult
  }
}
