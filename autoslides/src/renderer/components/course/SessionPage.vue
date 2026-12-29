<template>
  <div class="session-page">
    <PageErrorNotice v-if="errorMessage && isLoggedIn" :error="errorMessage" />
    <div class="header">
      <div class="header-main">
        <button @click="goBack" class="btn back-btn">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="15,18 9,12 15,6"/>
          </svg>
          {{ $t('sessions.backToCourses') }}
        </button>
        <!-- The merged course: an id-only open (Search page id box) has no title
             until the course detail fills it in. -->
        <h2>{{ courseDetails ? courseDisplayTitle(courseDetails) : '' }}</h2>
        <!-- The same course's sessions on Yanhe 2.0. -->
        <button
          @click="findOnYanhe2"
          class="btn twin-search-btn"
          :title="$t('courseTwin.findOnYanhe2')"
          :disabled="findingTwin"
        >
          <span v-if="findingTwin" class="twin-spinner" aria-hidden="true"></span>
          <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="11" cy="11" r="8"/>
            <line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
        </button>
        <button
          @click="togglePin"
          class="btn pin-btn"
          :class="{ active: pinned }"
          :title="pinned ? $t('sessions.unpin') : $t('sessions.pin')"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" :fill="pinned ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 17v5"/>
            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
          </svg>
        </button>
        <button
          v-if="playlistsAvailable"
          type="button"
          class="btn pin-btn"
          :title="$t('playlists.add')"
          :aria-label="$t('playlists.add')"
          :disabled="!courseDetails?.title"
          @click="addToPlaylist"
        >
          <PlaylistAddIcon />
        </button>
        <button @click="toggleCourseDetails" class="btn expand-btn" :aria-expanded="showCourseDetails" :aria-label="$t('sessions.courseDetails')" :title="$t('sessions.courseDetails')">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" :class="{ 'rotated': showCourseDetails }">
            <polyline points="6,9 12,15 18,9"/>
          </svg>
        </button>
      </div>
      <div v-show="showCourseDetails" class="course-details">
        <div class="course-detail-item" v-if="courseDetails?.instructor">
          <span class="detail-label">{{ $t('playback.instructor') }}</span>
          <span class="detail-value">{{ courseDetails.instructor }}</span>
        </div>
        <div class="course-detail-item" v-if="courseDetails?.professors && courseDetails.professors.length > 0">
          <span class="detail-label">{{ $t('playback.professors') }}</span>
          <span class="detail-value">{{ courseDetails.professors.join(', ') }}</span>
        </div>
        <div class="course-detail-item" v-if="courseDetails?.time">
          <span class="detail-label">{{ $t('sessions.academicTerm') }}</span>
          <span class="detail-value">{{ academicTermLabel(courseDetails.school_year, courseDetails.semester, courseDetails.time) }}</span>
        </div>
        <div class="course-detail-item" v-if="courseDetails?.classrooms && courseDetails.classrooms.length > 0">
          <span class="detail-label">{{ $t('sessions.classrooms') }}</span>
          <span class="detail-value">{{ courseDetails.classrooms.map((c: { name: string }) => c.name).join(', ') }}</span>
        </div>
        <div class="course-detail-item" v-if="courseDetails?.college_name">
          <span class="detail-label">{{ $t('sessions.college') }}</span>
          <span class="detail-value">{{ courseDetails.college_name }}</span>
        </div>
        <div class="course-detail-item" v-if="participantCount(courseDetails?.participant_count) !== null">
          <span class="detail-label">{{ $t('sessions.participants') }}</span>
          <span class="detail-value">{{ $t('sessions.participantsCount', { count: participantCount(courseDetails?.participant_count) ?? 0 }) }}</span>
        </div>
      </div>
    </div>

    <div class="content">
      <SignedOutPanel v-if="!isLoggedIn" :title="$t('sessions.signInToView')" />

      <div v-else-if="isLoading" class="loading-state">
        <div class="spinner"></div>
        <p>{{ $t('sessions.loadingSessions') }}</p>
      </div>

      <!-- Yanhekt answers an empty list both for a course with no recordings and
           for one this account may not watch; it does not say which. -->
      <EmptySetState
        v-else-if="!errorMessage && sessions.length === 0"
        :title="$t('sessions.noSessions')"
        :hint="$t('sessions.noSessionsHint')"
      />

      <div v-else-if="!errorMessage" class="main-content">

        <div class="sessions-container">
          <div class="batch-actions">
            <!-- [verb] label [target]: the leading glyph is the action (+ / download),
                 the trailing glyph is where it lands (Task queue / camera / screen).
                 The same pairs repeat per row below, so the row icons need no labels. -->
            <button @click="addAllToQueue" class="btn batch-btn add-all-btn">
              <svg class="batch-lead" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14"/>
              </svg>
              <span class="batch-label">{{ $t('sessions.addAllToTasks') }}</span>
              <svg class="batch-trail" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9 11l3 3 8-8"/>
                <path d="M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9c1.66 0 3.22.45 4.56 1.24"/>
              </svg>
            </button>
            <button @click="downloadAllCamera" class="btn batch-btn download-camera-btn">
              <svg class="batch-lead" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7,10 12,15 17,10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              <span class="batch-label">{{ $t('sessions.downloadAllCamera') }}</span>
              <svg class="batch-trail" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                <circle cx="12" cy="13" r="4"/>
              </svg>
            </button>
            <button @click="downloadAllScreen" class="btn batch-btn download-screen-btn">
              <svg class="batch-lead" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7,10 12,15 17,10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              <span class="batch-label">{{ $t('sessions.downloadAllScreen') }}</span>
              <svg class="batch-trail" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/>
                <line x1="8" y1="21" x2="16" y2="21"/>
                <line x1="12" y1="17" x2="12" y2="21"/>
              </svg>
            </button>
            <button @click="downloadAllAudio" class="btn batch-btn download-audio-btn">
              <svg class="batch-lead" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7,10 12,15 17,10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              <span class="batch-label">{{ $t('sessions.downloadAllAudio') }}</span>
              <svg class="batch-trail" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="9" y="2" width="6" height="11" rx="3"/>
                <path d="M5 10v1a7 7 0 0 0 14 0v-1"/>
                <line x1="12" y1="18" x2="12" y2="22"/>
              </svg>
            </button>
          </div>
          <div class="sessions-list custom-scrollbar">
            <div
              v-for="session in sessions"
              :key="session.session_id"
              v-press="session.title"
              class="session-item"
              @click="selectSession(session)"
            >
              <div class="session-main">
                <div class="session-icon">
                  <!-- Same generic-video glyph the Lectures list uses. -->
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="3" y="5" width="18" height="14" rx="2"/>
                    <path d="M10 9l5 3-5 3V9z" fill="currentColor" stroke="none"/>
                  </svg>
                </div>
                <div class="session-info">
                  <div class="session-title">{{ session.title }}</div>
                  <div class="session-meta" :title="session.started_at ? formatDate(session.started_at) : undefined">
                    <!-- When it was, then how long and how far watched. -->
                    <span class="session-when">
                      <span v-if="session.week_number && session.day" class="session-time">
                        {{ $t('sessions.weekNumber', { n: session.week_number }) }}, {{ getDayName(session.day) }}
                      </span>
                      <span v-if="session.started_at" class="session-date session-date--full">
                        {{ formatDate(session.started_at) }}
                      </span>
                      <span v-if="session.started_at" class="session-date session-date--short">
                        {{ formatShortDate(session.started_at) }}
                      </span>
                    </span>
                    <span v-if="session.duration" class="session-duration">
                      {{ formatDuration(session.duration) }}
                    </span>
                    <span v-if="watchStates.has(String(session.session_id))" class="session-watched">
                      <span class="watched-track" aria-hidden="true">
                        <span class="watched-fill" :style="{ width: `${watchStates.get(String(session.session_id))?.percent}%` }"></span>
                      </span>
                      <span class="watched-text--full">{{ watchedLabel(String(session.session_id)) }}</span>
                      <span class="watched-text--short">{{ watchStates.get(String(session.session_id))?.percent }}%</span>
                    </span>
                  </div>
                </div>
              </div>
              <div class="session-actions">
                <!-- [+ ✓] : add to the Task queue -->
                <button @click.stop="addToQueue(session)" class="action-btn action-pair add-btn" :title="$t('sessions.addToTask')">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M12 5v14M5 12h14"/>
                  </svg>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M9 11l3 3 8-8"/>
                    <path d="M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9c1.66 0 3.22.45 4.56 1.24"/>
                  </svg>
                </button>
                <!-- [⤓ 📷] : download the camera stream -->
                <button @click.stop="downloadCamera(session)" class="action-btn action-pair camera-btn" :title="$t('sessions.downloadCamera')">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7,10 12,15 17,10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                    <circle cx="12" cy="13" r="4"/>
                  </svg>
                </button>
                <!-- [⤓ 🖥] : download the screen stream -->
                <button @click.stop="downloadScreen(session)" class="action-btn action-pair screen-btn" :title="$t('sessions.downloadScreen')">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7,10 12,15 17,10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/>
                    <line x1="8" y1="21" x2="16" y2="21"/>
                    <line x1="12" y1="17" x2="12" y2="21"/>
                  </svg>
                </button>
                <!-- [⤓ 🎙] : download the classroom mic audio (resolved on click) -->
                <button @click.stop="downloadAudio(session)" class="action-btn action-pair audio-btn" :title="$t('sessions.downloadAudio')">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7,10 12,15 17,10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <rect x="9" y="2" width="6" height="11" rx="3"/>
                    <path d="M5 10v1a7 7 0 0 0 14 0v-1"/>
                    <line x1="12" y1="18" x2="12" y2="22"/>
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { vPress } from '@shared/ui/press'
import { computed, onMounted, ref, toRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSessionPage, type SessionCourse, type Session } from '@features/course/useSessionPage'
import { isPinned, togglePinnedCourse } from '@features/course/pinnedCourses'
import { openAddToPlaylist, playlistsAvailable } from '@features/course/playlists'
import PlaylistAddIcon from './PlaylistAddIcon.vue'
import { courseDisplayTitle, academicTermLabel } from '@shared/i18n/displayNames'
import { participantCount } from '@shared/i18n/participantCount'
import { useAuth } from '@features/platform/useAuth'
import { yanhe2ActiveBadge } from '@features/platform/yanhe2AccountUi'
import { openYanhe2Twin } from '../yanhe2/openCourseTwin'
import EmptySetState from '../shell/EmptySetState.vue'
import SignedOutPanel from '../shell/SignedOutPanel.vue'
import PageErrorNotice from '../shell/PageErrorNotice.vue'

const props = defineProps<{
  course: SessionCourse | null
}>()

const emit = defineEmits<{
  /** The session, with the merged course (a bare id until the detail fills it in). */
  sessionSelected: [session: Session, course: SessionCourse | null]
  backToCourses: []
  switchToDownload: [downloadItemId?: string]
  switchToTask: [taskId?: string]
}>()

const { t } = useI18n()
const { isLoggedIn, userId } = useAuth()

const {
  sessions,
  isLoading,
  errorMessage,
  showCourseDetails,
  courseDetails,
  goBack,
  selectSession,
  toggleCourseDetails,
  loadCourseSessions,
  addToQueue,
  downloadCamera,
  downloadScreen,
  downloadAudio,
  addAllToQueue,
  downloadAllCamera,
  downloadAllScreen,
  downloadAllAudio,
  watchStates,
  formatDuration,
  getDayName,
  formatDate,
  formatShortDate
} = useSessionPage({
  course: toRef(() => props.course),
  t,
  onSessionSelected: (session: Session) => emit('sessionSelected', session, courseDetails.value),
  onBackToCourses: () => emit('backToCourses'),
  onSwitchToDownload: (downloadItemId?: string) => emit('switchToDownload', downloadItemId),
  onSwitchToTask: (taskId?: string) => emit('switchToTask', taskId)
})

const watchedLabel = (sessionId: string): string => {
  const state = watchStates.value.get(sessionId)
  if (!state) return ''
  return state.finished ? t('sessions.watched') : t('sessions.watchedPercent', { percent: state.percent })
}

const pinned = computed(() => !!props.course?.id && isPinned(props.course.id))

const togglePin = () => {
  // Pin the merged course so classrooms/participants/term (present when opened
  // from the grid/search) are captured for later restoration.
  const c = courseDetails.value
  if (!c?.id) return
  togglePinnedCourse(c)
}

const addToPlaylist = () => {
  if (courseDetails.value) openAddToPlaylist(courseDetails.value)
}

// Only the id is sent: main reads the course's number itself, so a course
// opened from a pin (an id and a title) is found like any other.
const findingTwin = ref(false)
const findOnYanhe2 = async () => {
  const courseId = String(courseDetails.value?.id || props.course?.id || '')
  if (!courseId || findingTwin.value) return
  findingTwin.value = true
  try {
    await openYanhe2Twin(yanhe2ActiveBadge.value, courseId)
  } finally {
    findingTwin.value = false
  }
}

onMounted(() => {
  loadCourseSessions()
})

// Same login, other account: this list and its actions belong to the old one.
watch([isLoggedIn, userId], () => {
  void loadCourseSessions()
})
</script>

<style scoped>
.session-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: var(--bg-surface);
  color: var(--text-primary);
}

/* Apple Music style title band: full-width tinted bar, hairline underline */
.header {
  flex-shrink: 0;
  background-color: var(--bg-elevated);
  border-bottom: 1px solid var(--border-color);
  margin-bottom: 24px;
}

.header-main {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px 24px;
}

.back-btn {
  flex-shrink: 0;
}

.header h2 {
  margin: 0;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.2px;
  color: var(--text-primary);
  flex: 1;
}

/* Square 32×32 icon button — padding:0 so the chevron is not crushed by
   .btn's horizontal padding under box-sizing: border-box. */
.expand-btn {
  width: 32px;
  height: 32px;
  padding: 0;
}

.expand-btn svg {
  transition: transform 0.2s;
}

.expand-btn svg.rotated {
  transform: rotate(180deg);
}

/* Square 32×32 icon button, matching .expand-btn. Accent when pinned. */
.pin-btn,
.twin-search-btn {
  width: 32px;
  height: 32px;
  padding: 0;
  flex-shrink: 0;
}

.twin-spinner {
  box-sizing: border-box;
  width: 16px;
  height: 16px;
  border: 2px solid var(--border-color);
  border-top-color: var(--text-secondary);
  border-radius: 50%;
  animation: twin-spin 0.8s linear infinite;
}

@keyframes twin-spin {
  to { transform: rotate(360deg); }
}

.pin-btn.active {
  color: var(--text-primary);
}

.course-details {
  padding: 16px 24px;
  border-top: 1px solid var(--border-color);
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 12px;
}

.course-detail-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.detail-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.detail-value {
  font-size: 14px;
  color: var(--text-primary);
  font-weight: 500;
}

.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 0 24px 16px;
}

.main-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.sessions-container {
  container-type: inline-size;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  margin-top: 16px;
}

.sessions-list {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 2px;
  padding-right: 10px;
}

/* Bordered cards that highlight their border + lift on hover (matches CoursePage) */
.session-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 14px;
  background-color: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
  min-height: 48px;
  flex-shrink: 0;
}

.session-item:hover {
  border-color: var(--border-strong);
  box-shadow: 0 1px 3px var(--shadow-sm);
}

.session-main {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 1;
  min-width: 0;
}

/* Bare outline glyph like every other list icon — no tinted tile around it. */
.session-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-secondary);
  flex-shrink: 0;
}

.session-info {
  flex: 1;
  min-width: 0;
}

.session-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  margin-bottom: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.session-meta {
  display: flex;
  gap: 16px;
  min-width: 0;
  overflow: hidden;
  font-size: 12px;
  color: var(--text-secondary);
}

.session-meta span {
  white-space: nowrap;
}

.session-when {
  display: flex;
  gap: 8px;
  min-width: 0;
}

.session-time {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text-secondary);
  font-weight: 500;
}

.session-duration {
  flex-shrink: 0;
  color: var(--text-secondary);
}

.session-date {
  color: var(--text-muted);
}

.session-watched {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 6px;
}

.watched-track {
  width: 48px;
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
  background-color: var(--control-accent-bg);
}

.watched-fill {
  display: block;
  height: 100%;
  background-color: var(--control-accent);
}

.session-date--short,
.watched-text--short {
  display: none;
}

.batch-actions {
  display: flex;
  gap: 8px;
  margin-bottom: 16px;
}

/* Four equal hairline buttons on ONE row, laid out [verb] label [target]: the
   glyphs sit at the edges, the label stays centered. `min-width: 0` overrides
   the flex default of `auto`, which would otherwise refuse to shrink a column
   below its label and push the fourth button onto a second row.
   Padding and gaps are tighter than a normal .btn because four columns share
   the panel: at 12px type every pixel of chrome comes straight out of the
   label, which would otherwise ellipsise ("Download All Ca…"). */
.batch-btn {
  flex: 1 1 0;
  min-width: 0;
  display: grid;
  grid-template-columns: 16px 1fr 16px;
  align-items: center;
  gap: 7px;
  min-height: 38px;
  padding: 0 10px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  color: var(--text-primary);
  font-weight: 500;
  transition: background-color 0.15s, border-color 0.15s, color 0.15s;
}

.batch-label {
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.batch-lead,
.batch-trail {
  color: var(--text-secondary);
}

.batch-btn:hover .batch-lead,
.batch-btn:hover .batch-trail {
  color: var(--text-primary);
}

/* Row actions are three [verb target] chips: [+ ✓] [⤓ 📷] [⤓ 🖥], echoing
   the batch buttons above ([+] Add All to Tasks [✓], …). */
.session-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  min-width: 28px;
  padding: 0;
  border: none;
  border-radius: 0;
  background-color: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: background-color 0.15s, color 0.15s;
}

.action-btn:hover {
  background-color: var(--bg-hover);
  color: var(--text-primary);
}

/* Two-glyph chip: verb glyph, then target glyph */
.action-pair {
  gap: 4px;
  padding: 0 7px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background-color: var(--bg-surface);
}

.loading-state {
  padding: 48px 16px;
}

/* Measured on the list, since the side panels decide its width, not the window. */
@container (max-width: 720px) {
  .batch-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

/* The date shortens to month and day (the full one stays in the meta line's
   tooltip) and the watched text to its percent. */
@container (max-width: 780px) {
  .session-date--full,
  .watched-text--full {
    display: none;
  }

  .session-date--short,
  .watched-text--short {
    display: inline;
  }
}

/* The title already names the week and day, so that goes next. */
@container (max-width: 680px) {
  .session-time {
    display: none;
  }
}

/* Too narrow to share a line with the actions: they move under the text,
   which then has room for the week and day again. */
@container (max-width: 560px) {
  .session-item {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }

  /* Lined up with the text: past the 22px icon and its 12px gap. */
  .session-actions {
    justify-content: flex-start;
    flex-wrap: wrap;
    padding-left: 34px;
  }

  .session-time {
    display: inline;
  }
}

@container (max-width: 420px) {
  .session-time {
    display: none;
  }
}

</style>
