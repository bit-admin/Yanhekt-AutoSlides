<template>
  <div class="course-page">
    <div class="header">
      <PlaylistHeader v-if="playlist" v-model:problem="problem" :playlist="playlist" />
      <h2 v-else class="page-title">{{ pageTitle }}</h2>
    </div>

    <div ref="contentEl" class="content custom-scrollbar" @scroll="handleScroll">
      <div v-if="errorMessage && courses.length === 0" class="error-message">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="12" cy="12" r="10"/>
          <line x1="15" y1="9" x2="9" y2="15"/>
          <line x1="9" y1="9" x2="15" y2="15"/>
        </svg>
        <span>{{ errorMessage }}</span>
      </div>

      <p v-if="problem" class="playlist-problem" role="alert">{{ playlistProblemText(problem, $t) }}</p>

      <div v-if="!isLoggedIn" class="signin-state">
        <p>{{ $t('courses.signInToLoad') }}</p>
      </div>

      <div v-else-if="isLoading && courses.length === 0" class="loading-state">
        <div class="spinner"></div>
        <p>{{ $t('courses.loading') }}</p>
      </div>

      <NoCoursesEmpty
        v-else-if="playlist && courses.length === 0"
        :title="$t('playlists.emptyTitle')"
        :hint="$t('playlists.emptyHint')"
      />

      <NoCoursesEmpty
        v-else-if="mode === 'playlists' && !errorMessage && hasFetched && courses.length === 0"
        :title="$t('playlists.noneTitle')"
        :hint="$t('playlists.emptyHint')"
      />

      <NoCoursesEmpty v-else-if="!errorMessage && hasFetched && courses.length === 0" />

      <template v-else-if="courses.length > 0">
        <div class="video-grid">
          <div
            v-for="course in paginatedCourses"
            :key="course.id"
            class="video-card"
            @click="open(course)"
          >
            <!-- 16:9 Thumbnail -->
            <div class="video-thumbnail-container">
              <img
                v-if="!coverFailed.has(course.id)"
                :src="resolveCourseCover(course.imageUrl)"
                class="video-thumbnail"
                alt=""
                loading="lazy"
                @error="markCoverFailed(course.id)"
              />
              <div v-else class="video-thumbnail-placeholder">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                  <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/>
                  <line x1="8" y1="21" x2="16" y2="21"/>
                  <line x1="12" y1="17" x2="12" y2="21"/>
                </svg>
              </div>
              <div v-if="!coverFailed.has(course.id)" class="video-cover-overlay-text" :style="getOverlayTextStyle(courseDisplayTitle(course))">
                {{ courseDisplayTitle(course) }}
              </div>
              <!-- Badges -->
              <span v-if="mode === 'live'" class="video-badge" :class="getLiveBadgeClass(course.status)">
                <span v-if="course.status === 1" class="pulse-dot"></span>
                {{ getStatusText(course.status) }}
              </span>
              <span v-else-if="mode === 'playlists'" class="video-badge badge-id">{{ $t('playlists.courseCount', { count: coursesIn(course.id).length }, coursesIn(course.id).length) }}</span>
              <span v-else class="video-badge badge-id">#{{ course.id }}</span>
            </div>

            <!-- Description Meta -->
            <div class="video-detail-row">
              <div class="instructor-avatar" :style="{ backgroundColor: getAvatarBg(course.instructor || course.title) }">
                {{ getInitials(course.instructor || courseDisplayTitle(course)) }}
              </div>
              <div class="video-meta">
                <h3 class="video-title" :class="courseTitleSizeClass(courseDisplayTitle(course))" :title="courseDisplayTitle(course)">{{ courseDisplayTitle(course) }}</h3>
                <p v-if="mode === 'playlists'" class="video-instructor">{{ coursesIn(course.id).slice(0, 5).map(c => courseDisplayTitle(c)).join(', ') }}</p>
                <p v-else class="video-instructor">{{ course.instructor }}</p>
                <p v-if="mode !== 'playlists'" class="video-stats">
                  {{ academicTermLabel(course.school_year, course.semester, course.time) }}
                  <span v-if="mode !== 'live' && course.classrooms"> · {{ course.classrooms.map(c => c.name).join(', ') }}</span>
                  <span v-if="mode === 'live' && course.subtitle"> · {{ course.subtitle }}</span>
                </p>
              </div>
              <button v-if="playlist" type="button" class="remove-btn" :title="$t('playlists.remove')" :aria-label="$t('playlists.remove')" @click.stop="problem = removePlaylistCourse(playlist.id, course.id)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
              </button>
              <button v-else-if="mode === 'playlists'" type="button" class="remove-btn" :title="$t('playlists.delete')" :aria-label="$t('playlists.delete')" @click.stop="confirmDeletePlaylist({ id: course.id, name: course.title }, $t)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
              </button>
            </div>
          </div>
        </div>

        <!-- Infinite scroll loading spinner -->
        <div v-if="isLoading" class="scroll-loading">
          <div class="spinner mini-spinner"></div>
        </div>

        <!-- A later page failed: the cards stay, scrolling asks again -->
        <div v-else-if="errorMessage" class="error-message error-message--more" role="status">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"/>
            <line x1="15" y1="9" x2="9" y2="15"/>
            <line x1="9" y1="9" x2="15" y2="15"/>
          </svg>
          <span>{{ errorMessage }}</span>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, toRef, onDeactivated, onMounted, watch, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCourseList, type Course, type CourseListMode } from '../../composables/useCourseList'
import { playlistById, removePlaylistCourse, shownCourses, type PlaylistProblem } from '../../composables/coursePlaylists'
import { navigationStore } from '../../stores/navigationStore'
import { authStore } from '../../stores/authStore'
import { resolveCourseCover, coverFailed, markCoverFailed, getOverlayTextStyle, getAvatarBg, getInitials } from '../../composables/courseCover'
import { courseDisplayTitle, academicTermLabel, courseTitleSizeClass } from '../../i18n/displayNames'
import { useKeepScroll } from '../../composables/useKeepScroll'
import { nearEnd } from '../../lib/listPager'
import NoCoursesEmpty from './NoCoursesEmpty.vue'
import PlaylistHeader from './PlaylistHeader.vue'
import { confirmDeletePlaylist } from './confirmDeletePlaylist'
import { playlistProblemText } from './playlistProblemText'

defineOptions({ name: 'CoursePage' })

const props = defineProps<{
  mode: CourseListMode
  /** The playlist shown, in `playlist` mode. */
  playlistId?: string
}>()

const contentEl = ref<HTMLElement | null>(null)
useKeepScroll(contentEl)

// SearchPage uses hasSearched so "No Courses Found" does not flash before the
// first request. Same gate here: onMounted fetch starts after the first paint.
const hasFetched = ref(false)

const { t } = useI18n()
const { activeNav, activePlaylist, navigate, openPlaylist } = navigationStore
const { isLoggedIn, userId } = authStore

const pageTitle = computed(() => {
  if (props.mode === 'live') return t('courses.title.liveStreams')
  if (props.mode === 'subscriptions') return t('courses.title.subscriptions')
  if (props.mode === 'playlists') return t('navigation.playlists')
  if (props.mode === 'playlist') return ''
  return t('courses.title.recordings')
})

// Every playlist keeps a page of its own, so the nav entry alone does not say
// that this one is showing.
const isShown = computed(() => activeNav.value === props.mode && (props.mode !== 'playlist' || activePlaylist.value === props.playlistId))

const playlist = computed(() => (props.mode === 'playlist' ? playlistById(props.playlistId ?? '') : null))
const problem = ref<PlaylistProblem | null>(null)
onDeactivated(() => {
  problem.value = null
})

const {
  isLoading,
  courses,
  errorMessage,
  paginatedCourses,
  fetchPersonalCourses,
  loadMore,
  selectCourse,
  getStatusText
} = useCourseList({
  mode: toRef(props, 'mode'),
  playlistId: toRef(props, 'playlistId'),
  t
})

const coursesIn = (id: string) => shownCourses(playlistById(id))

const open = (course: Course) => {
  if (props.mode === 'playlists') openPlaylist(course.id)
  else selectCourse(course)
}

const handleScroll = (event: Event) => {
  const target = event.target as HTMLElement
  if (nearEnd(target)) loadMore()
}

const refresh = () => {
  if (isLoggedIn.value && !isLoading.value) {
    void fetchPersonalCourses().finally(() => {
      hasFetched.value = true
    })
  }
}

onMounted(() => {
  if (isShown.value) {
    refresh()
  }
})

watch(isShown, (shown) => {
  if (shown) {
    refresh()
  }
})

// Deleted here, in another tab or on another device, or not this account's.
watch([isShown, playlist, hasFetched, isLoading], ([shown, current, fetched, loading]) => {
  if (props.mode === 'playlist' && shown && !current && fetched && !loading && isLoggedIn.value && !errorMessage.value) {
    navigate('playlists')
  }
})

watch([isLoggedIn, userId], ([loggedIn]) => {
  if (loggedIn && isShown.value) {
    refresh()
  }
})

const getLiveBadgeClass = (status?: number) => {
  return `video-badge badge-live ${status === 1 ? 'live-active' : 'live-ended'}`
}
</script>

<style scoped>
.course-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: var(--bg-page);
  color: var(--text-primary);
}

.header {
  flex-shrink: 0;
  padding: 1.5rem 3rem 0.5rem;
  background-color: var(--bg-page);
}

.page-title {
  margin: 0;
  font-family: Roboto, Inter, sans-serif;
  font-size: 1.5rem;
  font-weight: 700;
  color: var(--text-primary);
  text-align: left;
}

.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 1rem 3rem 2rem;
  overflow-y: auto;
}

.error-message {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.75rem 1rem;
  margin-bottom: 1rem;
  background-color: var(--danger-bg);
  border: 1px solid var(--danger-border);
  border-radius: 0.5rem;
  color: var(--danger-bright);
  font-size: 0.875rem;
  flex-shrink: 0;
}

.playlist-problem {
  margin: 0 0 0.75rem;
  font-size: 0.8125rem;
  color: var(--danger);
}

.signin-state {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 0.875rem;
}

.error-message--more {
  margin: 1.5rem 0 0;
}

.loading-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  color: var(--text-secondary);
}

/* responsive grid.
   minmax(0,1fr) + card min-width:0 stop intrinsic image sizes from stretching
   unequal columns on first paint (before cover PNGs decode / while cold).
   Absolute img keeps the box sized only by aspect-ratio, not content. */
.video-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2.5rem 1.5rem;
  flex: 1 0 auto;
}

.video-card {
  display: flex;
  flex-direction: column;
  cursor: pointer;
  position: relative;
  background-color: transparent;
  width: 100%;
  min-width: 0;
}

.video-thumbnail-container {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 0.75rem;
  overflow: hidden;
  background-color: var(--bg-elevated);
  box-shadow: 0 4px 6px rgba(0,0,0,0.02);
}

.video-thumbnail {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}

.video-card:hover .video-thumbnail {
  transform: scale(1.03);
}

.video-thumbnail-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  color: var(--text-muted);
}


/* Badges */
.video-badge {
  position: absolute;
  bottom: 0.5rem;
  right: 0.5rem;
  padding: 0.1875rem 0.375rem;
  border-radius: 0.25rem;
  font-size: 0.75rem;
  font-weight: 500;
}

.badge-id {
  background-color: rgba(15, 15, 15, 0.85);
  color: #ffffff;
}

.badge-live {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  color: #ffffff;
  font-weight: 700;
  text-transform: uppercase;
  top: 0.5rem;
  bottom: auto;
  left: 0.5rem;
  right: auto;
}

.badge-live.live-active {
  background-color: var(--accent);
}

.badge-live.live-ended {
  background-color: var(--neutral-strong);
}

.pulse-dot {
  width: 0.375rem;
  height: 0.375rem;
  background-color: #ffffff;
  border-radius: 50%;
  animation: pulse-dot 1.5s infinite;
}

@keyframes pulse-dot {
  0% { transform: scale(0.9); opacity: 1; }
  50% { transform: scale(1.3); opacity: 0.5; }
  100% { transform: scale(0.9); opacity: 1; }
}

.video-detail-row {
  display: flex;
  gap: 0.75rem;
  margin-top: 0.75rem;
  padding: 0 0.25rem;
}

.instructor-avatar {
  width: 2.25rem;
  height: 2.25rem;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  font-size: 0.8125rem;
  font-weight: 700;
  flex-shrink: 0;
  box-shadow: 0 2px 4px rgba(0,0,0,0.05);
}

.video-meta {
  flex: 1;
  min-width: 0;
}

.video-title {
  margin: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--text-primary);
  /* Fixed line box, so the size steps below keep two lines inside max-height. */
  line-height: 1.25rem;
  max-height: 2.5rem;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* English course names run far longer than the Chinese ones these cards were
   sized for. Step the size down rather than truncate inside the two lines. */
.video-title.is-long {
  font-size: 0.875rem;
}

.video-title.is-longer {
  font-size: 0.8125rem;
}

.video-instructor {
  margin: 0.375rem 0 0.125rem;
  font-size: 0.8125rem;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.video-stats {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.remove-btn {
  display: flex;
  flex-shrink: 0;
  align-self: flex-end;
  padding: 0.25rem;
  border: 0;
  border-radius: 0.375rem;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: color 0.2s;
}

.remove-btn:hover {
  color: var(--text-primary);
}

.remove-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* Pagination */
.pagination {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 1rem;
  margin-top: 1.5rem;
  padding-top: 1rem;
  border-top: 1px solid var(--border-color);
  flex-shrink: 0;
}

.page-btn {
  width: 2.25rem;
  height: 2.25rem;
  padding: 0;
  border-radius: 50%;
  background-color: var(--bg-elevated);
  border: 1px solid var(--border-color);
}

.page-info {
  font-size: 0.875rem;
  color: var(--text-secondary);
  min-width: 3.75rem;
  text-align: center;
}

@media (max-width: 1024px) {
  .video-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 600px) {
  .video-grid {
    grid-template-columns: 1fr;
  }
  .header {
    padding: 1.5rem 1.5rem 0.5rem;
  }
  .content {
    padding: 1rem 1.5rem 2rem;
  }
}

.scroll-loading {
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 1.5rem;
  width: 100%;
  flex-shrink: 0;
}

.mini-spinner {
  width: 1.5rem;
  height: 1.5rem;
  border-width: 2px;
}
</style>
