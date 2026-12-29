<template>
  <div class="main-content">
    <div class="content-area">
      <!-- Info tab: Home / Search / Live & Recorded browsing + sessions list.
           Shown whenever no playback tab is active (activeTabId === null). -->
      <div
        :class="['mode-container', { 'mode-hidden': tabStore.state.activeTabId !== null }]"
        :inert="tabStore.state.activeTabId !== null"
        data-tab="info"
      >
        <!-- Home Page -->
        <div
          :class="['mode-container', { 'mode-hidden': activeNav !== 'home' }]"
          :inert="activeNav !== 'home'"
          data-mode="home"
        >
          <HomePage />
        </div>

        <!-- Search Page -->
        <div
          :class="['mode-container', { 'mode-hidden': activeNav !== 'search' }]"
          :inert="activeNav !== 'search'"
          data-mode="search"
        >
          <SearchPage />
        </div>

        <!-- One course playlist (sidebar → Pinned) -->
        <div
          :class="['mode-container', { 'mode-hidden': activeNav !== 'playlist' }]"
          :inert="activeNav !== 'playlist'"
          data-mode="playlist"
        >
          <PlaylistPage v-if="playlistMounted" />
        </div>

        <!-- Yanhe 2.0 → Calendar (browsing page, three-panel like Live/Recorded).
             Lazily mounted; it reads aita only while it is the active page. -->
        <div
          :class="['mode-container', { 'mode-hidden': activeNav !== 'yanhe2-calendar' }]"
          :inert="activeNav !== 'yanhe2-calendar'"
          data-mode="yanhe2-calendar"
        >
          <Yanhe2CalendarPage v-if="yanhe2CalendarMounted" />
        </div>

        <!-- Yanhe 2.0 → Curriculum (enrolled courses → one course's sessions).
             Same shape as the Calendar: lazily mounted, reads only while active. -->
        <div
          :class="['mode-container', { 'mode-hidden': activeNav !== 'yanhe2-curriculum' }]"
          :inert="activeNav !== 'yanhe2-curriculum'"
          data-mode="yanhe2-curriculum"
        >
          <Yanhe2CurriculumPage v-if="yanhe2CurriculumMounted" />
        </div>

        <!-- Slides (Workspace page — full-width, right panel hidden).
             Merged review + PDF/PPTX export: the folder Select mode doubles
             as the export selection. -->
        <div
          :class="['mode-container', { 'mode-hidden': activeNav !== 'slides-review' }]"
          :inert="activeNav !== 'slides-review'"
          data-mode="slides-review"
        >
          <ResultsWindow />
        </div>

        <!-- Lectures (Workspace page — local .mp4 library + compress/rename).
             Lazily mounted; kept mounted so the compress queue UI stays alive. -->
        <div
          :class="['mode-container', { 'mode-hidden': activeNav !== 'lectures' }]"
          :inert="activeNav !== 'lectures'"
          data-mode="lectures"
        >
          <LecturesPage v-if="lecturesMounted" />
        </div>

        <!-- Developer (Workspace page — gated by Settings → General → Developer mode).
             Lazily mounted; kept mounted so an in-flight Auto Crop test survives
             a sidebar hop. -->
        <div
          :class="['mode-container', { 'mode-hidden': activeNav !== 'developer' }]"
          :inert="activeNav !== 'developer'"
          data-mode="developer"
        >
          <DeveloperPage
            v-if="developerMounted"
            :active="configStore.developerMode && activeNav === 'developer' && tabStore.state.activeTabId === null"
          />
        </div>

        <!-- Tools keep their guests mounted after first use, so a tab switch
             doesn't destroy browser history, capture, or export state. -->
        <div
          :class="['mode-container', 'tool-page', { 'mode-hidden': activeNav !== 'webcapture' }]"
          :inert="activeNav !== 'webcapture' || tabStore.state.activeTabId !== null"
          data-mode="webcapture"
        >
          <WebCaptureTab v-if="webCaptureMounted" />
        </div>
        <div
          :class="['mode-container', 'tool-page', { 'mode-hidden': activeNav !== 'yuketang' }]"
          :inert="activeNav !== 'yuketang' || tabStore.state.activeTabId !== null"
          data-mode="yuketang"
        >
          <YuketangTab v-if="yuketangMounted" />
        </div>

        <!-- Settings keeps the right panel. Lazily mounted so preparation
             (network interfaces, extractor verify, …) doesn't run at startup. -->
        <div
          :class="['mode-container', { 'mode-hidden': activeNav !== 'settings' }]"
          :inert="activeNav !== 'settings'"
          data-mode="settings"
        >
          <SettingsPage v-if="settingsMounted" />
        </div>

        <!-- Live Mode (browsing only — playback opens in a tab) -->
        <div
          :class="['mode-container', { 'mode-hidden': activeNav !== 'live' }]"
          :inert="activeNav !== 'live'"
          data-mode="live"
        >
          <CoursePage :mode="'live'" />
        </div>

        <!-- Recorded Mode (course grid → sessions list) -->
        <div
          :class="['mode-container', { 'mode-hidden': activeNav !== 'recorded' }]"
          :inert="activeNav !== 'recorded'"
          data-mode="recorded"
        >
          <CoursePage
            v-if="recordedState.page === 'courses'"
            :mode="'recorded'"
          />
          <SessionPage
            v-else
            :key="recordedState.selectedCourse?.id"
            :course="recordedState.selectedCourse"
            @session-selected="handleSessionSelected"
            @back-to-courses="backToCourses"
            @switch-to-download="handleSwitchToDownload"
            @switch-to-task="handleSwitchToTask"
          />
        </div>
      </div>

      <!-- Playback tabs — one PlaybackPage per open tab, kept mounted so
           background playback + slide extraction continue when not focused.
           A tab opened from a Yanhe 2.0 page gets the playback-only page. -->
      <div
        v-for="tab in tabStore.state.tabs"
        :key="tab.id"
        :class="['mode-container', { 'mode-hidden': tabStore.state.activeTabId !== tab.id }]"
        :inert="tabStore.state.activeTabId !== tab.id"
        data-tab="playback"
      >
        <Yanhe2PlaybackPage
          v-if="tab.yanhe2"
          :session="tab.yanhe2.session"
          :account="tab.yanhe2.account"
          :tabId="tab.id"
          :isVisible="tabStore.state.activeTabId === tab.id"
          @back="handleTabBack(tab.id)"
        />
        <PlaybackPage
          v-else
          :course="(tab.course as Course)"
          :session="(tab.session as Session | null)"
          :mode="tab.mode"
          :streamId="tab.streamId"
          :sessionId="tab.sessionId"
          :tabId="tab.id"
          :isVisible="tabStore.state.activeTabId === tab.id"
          @back="handleTabBack(tab.id)"
        />
      </div>
    </div>
    <AddToPlaylistDialog v-if="addingToPlaylist" :course="addingToPlaylist" />
  </div>
</template>

<script setup lang="ts">
import { isPlaybackTabClosable } from '@features/video/tabClosable'
import { createLogger } from '@shared/utils/logger';
const log = createLogger('MainContent');
import { ref, watch, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import CoursePage from '@renderer/components/course/CoursePage.vue'
import SessionPage from '@renderer/components/course/SessionPage.vue'
import PlaybackPage from '@renderer/components/video/PlaybackPage.vue'
import HomePage from '@renderer/components/course/HomePage.vue'
import Yanhe2CalendarPage from '@renderer/components/yanhe2/Yanhe2CalendarPage.vue'
import Yanhe2CurriculumPage from '@renderer/components/yanhe2/Yanhe2CurriculumPage.vue'
import Yanhe2PlaybackPage from '@renderer/components/yanhe2/Yanhe2PlaybackPage.vue'
import PlaylistPage from '@renderer/components/course/PlaylistPage.vue'
import AddToPlaylistDialog from '@renderer/components/course/AddToPlaylistDialog.vue'
import SearchPage from '@renderer/components/course/SearchPage.vue'
import ResultsWindow from '@renderer/components/results/ResultsWindow.vue'
import LecturesPage from '@renderer/components/lectures/LecturesPage.vue'
import DeveloperPage from '@renderer/components/developer/DeveloperPage.vue'
import WebCaptureTab from '@renderer/components/webCapture/WebCaptureTab.vue'
import YuketangTab from '@renderer/components/export/YuketangTab.vue'
import SettingsPage from '@renderer/components/settings/SettingsPage.vue'
import type { Course, Session } from '@features/video/useSlideExtraction'
import { TaskCoordinator, type TaskContext } from '@shared/orchestration/taskCoordinator'
import { taskQueueState } from '@shared/services/taskQueueService'
import { navigationStore } from '@features/course/navigationStore'
import { addingToPlaylist } from '@features/course/playlists'
import { tabStore, openPlaybackTab, yanhe2TabKey } from '@features/course/tabStore'
import type { SessionCourse } from '@features/course/useSessionPage'
import type { SessionSnapshot } from '@shared/services/sessionSnapshot'
import { configStore } from '@shared/services/configStore'

type Page = 'courses' | 'sessions'

interface RecordedState {
  page: Page;
  selectedCourse: any;
}

const { t } = useI18n()
const { activeNav, courseOpenRequest, recordedGridResetTick } = navigationStore

// Lectures mounts lazily; kept mounted so the in-page compress queue strip and
// list selection survive sidebar navigations away and back.
const lecturesMounted = ref(false)
watch(
  activeNav,
  (nav) => {
    if (nav === 'lectures') lecturesMounted.value = true
  },
  { immediate: true }
)

const playlistMounted = ref(false)
watch(
  activeNav,
  (nav) => {
    if (nav === 'playlist') playlistMounted.value = true
  },
  { immediate: true }
)

const yanhe2CalendarMounted = ref(false)
watch(
  activeNav,
  (nav) => {
    if (nav === 'yanhe2-calendar') yanhe2CalendarMounted.value = true
  },
  { immediate: true }
)

const yanhe2CurriculumMounted = ref(false)
watch(
  activeNav,
  (nav) => {
    if (nav === 'yanhe2-curriculum') yanhe2CurriculumMounted.value = true
  },
  { immediate: true }
)

const developerMounted = ref(false)
watch(
  activeNav,
  (nav) => {
    if (nav === 'developer') developerMounted.value = true
  },
  { immediate: true }
)
watch(
  () => configStore.developerMode,
  (enabled) => {
    if (!enabled && activeNav.value === 'developer') {
      navigationStore.navigate('home')
    }
  },
)

const webCaptureMounted = ref(false)
const yuketangMounted = ref(false)
watch(activeNav, (nav) => {
  if (nav === 'webcapture') webCaptureMounted.value = true
  if (nav === 'yuketang') yuketangMounted.value = true
}, { immediate: true })

// Settings likewise mounts lazily on first visit (its prepare loads network
// interfaces and verifies the extractor), then stays mounted.
const settingsMounted = ref(false)
watch(
  activeNav,
  (nav) => {
    if (nav === 'settings') settingsMounted.value = true
  },
  { immediate: true }
)

// Recorded mode keeps its own browse state (course grid → sessions list).
// Live mode has no intermediate page; playback is a tab.
const recordedState = ref<RecordedState>({
  page: 'courses',
  selectedCourse: null
})

// Mirror the recorded sub-page into the navigation store so the title bar's
// Info tab chip can label itself "Sessions" while the sessions list is shown.
watch(
  () => recordedState.value.page,
  (page) => {
    navigationStore.recordedOnSessions.value = page === 'sessions'
  },
  { immediate: true }
)

const notifyManualTabLimit = () => {
  void window.electronAPI?.dialog?.showMessageBox?.({
    type: 'info',
    title: t('tabs.limitTitle'),
    message: t('tabs.limitMessage'),
    buttons: [t('titlebar.ok')]
  })
}

// Course opens come from any surface (course grid, Home rows, Search results)
// via the navigation store. Live opens are handled directly by courseSelection
// (a tab); here we only route recorded courses to their sessions list.
// Clicking "Recorded" right after opening a pinned course returns to the course
// grid (otherwise the content, already in recorded mode, would look unchanged).
// Only fires for that pinned→recorded transition — a normal "Recorded" click
// leaves the current sessions/grid state alone.
watch(recordedGridResetTick, () => {
  recordedState.value.page = 'courses'
  recordedState.value.selectedCourse = null
})

watch(courseOpenRequest, (request) => {
  if (!request || request.mode !== 'recorded') return
  recordedState.value.selectedCourse = request.course
  recordedState.value.page = 'sessions'
})

// Task tabs are transient: once a task reaches a terminal state its playback
// tab is closed (post-processing runs independently in PostProcessingService).
watch(
  () => taskQueueState.value.tasks.map(task => ({ id: task.id, status: task.status })),
  (tasks) => {
    for (const task of tasks) {
      if (task.status === 'completed' || task.status === 'error') {
        tabStore.closeTabByTaskId(task.id)
      }
    }
  },
  { deep: true }
)

// The sessions page's merged course wins: a course opened by id alone arrives
// as a bare stub, and the player's course title becomes folder names.
const handleSessionSelected = (session: any, merged: SessionCourse | null) => {
  const course = merged ?? recordedState.value.selectedCourse
  const result = openPlaybackTab({
    mode: 'recorded',
    course,
    session,
    streamId: String(course?.id ?? ''),
    sessionId: session?.session_id?.toString(),
    title: session?.title || course?.title || t('navigation.recorded'),
    origin: 'manual'
  })
  if (!result.ok) notifyManualTabLimit()
}

const backToCourses = () => {
  recordedState.value.page = 'courses'
  recordedState.value.selectedCourse = null
  if (navigationStore.returnToPlaylist()) return
  // Returning to the course grid is recorded browsing again — drop any pinned
  // highlight so the "Recorded" navigator entry lights up instead.
  navigationStore.setActivePinned(null)
}

// The playback page's "Back" button closes its tab and returns to the Info tab
// (the old pre-tabs behavior: back went to the sessions/browse page). The tab
// chip's "×" keeps the browser-like neighbor fallback in tabStore.closeTab.
const handleTabBack = (tabId: string) => {
  const tab = tabStore.state.tabs.find((item) => item.id === tabId)
  if (tab && !isPlaybackTabClosable(tab)) return
  tabStore.closeTab(tabId)
  tabStore.activateTab(null)
}

const emit = defineEmits<{
  switchToDownload: [downloadItemId?: string]
  switchToTask: [taskId?: string]
}>()

const handleSwitchToDownload = (downloadItemId?: string) => {
  emit('switchToDownload', downloadItemId)
}

const handleSwitchToTask = (taskId?: string) => {
  emit('switchToTask', taskId)
}

// Task navigation handler — invoked by the task coordinator before it starts a
// task. Opens (or focuses) a recorded-mode playback tab so the matching
// PlaybackPage mounts and registers its TaskDriver. Does not steal focus from a
// tab the user is already watching — only the first task tab (opened while on
// the Info tab) auto-activates.
const handleTaskNavigation = (task: TaskContext) => {
  const { taskId, sessionId, courseId, courseTitle, sessionTitle } = task

  // A Yanhe 2.0 recording plays in the Yanhe 2.0 player, which registers a
  // driver for its aita session. The tab is the one a manual open would use.
  if (task.yanhe2) {
    const { account, session } = task.yanhe2
    const key = yanhe2TabKey(session.subId)
    openPlaybackTab(
      {
        mode: 'recorded',
        course: { id: key, title: session.title, instructor: session.teacher, time: '' },
        streamId: key,
        sessionId: key,
        title: sessionTitle || session.title || t('navigation.task'),
        origin: 'task',
        taskId,
        yanhe2: { account, session: { ...session } },
      },
      { activate: tabStore.state.activeTabId === null }
    )
    return
  }

  if (!task.session) {
    log.error('Task has no session to play:', sessionId)
    return
  }

  // A plain copy: the task list is reactive, and the player sends the session over IPC.
  const { session: sessionData, course: courseInfo } =
    JSON.parse(JSON.stringify(task.session)) as SessionSnapshot
  const course = {
    id: courseId,
    title: courseTitle,
    titleEn: courseInfo?.titleEn,
    number: courseInfo?.number,
    instructor: courseInfo?.instructor || 'Auto Task',
    time: courseInfo?.time || sessionData.started_at,
    status: 1,
    subtitle: sessionTitle,
    schedule_started_at: sessionData.started_at,
    schedule_ended_at: sessionData.ended_at,
    classrooms: courseInfo?.classrooms,
    college_name: courseInfo?.college_name,
    participant_count: courseInfo?.participant_count,
    professors: courseInfo?.professors,
    school_year: courseInfo?.school_year,
    semester: courseInfo?.semester
  }

  openPlaybackTab(
    {
      mode: 'recorded',
      course,
      session: sessionData,
      streamId: String(courseId),
      sessionId,
      title: sessionTitle || courseTitle || t('navigation.task'),
      origin: 'task',
      taskId
    },
    { activate: tabStore.state.activeTabId === null }
  )

  log.debug('Task navigation completed:', { taskId, courseId, sessionId, courseTitle, sessionTitle })
}

let unregisterNavigator: (() => void) | null = null

onMounted(() => {
  // Register the navigation handler with the task coordinator.
  unregisterNavigator = TaskCoordinator.registerNavigator(handleTaskNavigation)
})

onUnmounted(() => {
  if (unregisterNavigator) {
    unregisterNavigator()
    unregisterNavigator = null
  }
})
</script>

<style scoped>
.main-content {
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: var(--bg-page);
  color: var(--text-primary);
}

.content-area {
  flex: 1;
  overflow: hidden;
  position: relative;
}

.mode-container {
  height: 100%;
  width: 100%;
  position: absolute;
  top: 0;
  left: 0;
  transition: opacity 0.2s ease-in-out;
}

/* Keep the guest's viewport full-width even when another page shows the
   right panel. Its layout and capture coordinates must not change on a tab hop. */
.tool-page {
  width: calc(100% + var(--right-panel-width, 0px));
}

.mode-container.mode-hidden {
  opacity: 0;
  pointer-events: none;
  z-index: -1;
}
</style>
