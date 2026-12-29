<template>
  <div class="playlist-page">
    <div class="header">
      <!-- Editing: the title is the name's input, saved on Enter, on leaving it and on Done. -->
      <input
        v-if="playlist && editing"
        v-model="draftName"
        class="text-input title-input"
        type="text"
        :maxlength="PLAYLIST_NAME_MAX"
        :aria-label="$t('playlists.name')"
        @keydown.enter="onNameEnter"
        @keydown.esc="resetName"
        @blur="saveName"
      />
      <h2 v-else class="page-title" :title="playlist?.name">{{ playlist?.name }}</h2>
      <div v-if="playlist" class="header-actions">
        <button v-if="editing" type="button" class="btn btn--danger-outline icon-btn" :title="$t('playlists.delete')" :aria-label="$t('playlists.delete')" @click="destroy">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1L5 6M10 11v6M14 11v6"/>
          </svg>
        </button>
        <button type="button" class="btn icon-btn" :title="editing ? $t('playlists.done') : $t('playlists.edit')" :aria-label="editing ? $t('playlists.done') : $t('playlists.edit')" @click="toggleEditing">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polyline v-if="editing" points="20,6 9,17 4,12"/>
            <path v-else d="M17 3a2.83 2.83 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5zM15 5l4 4"/>
          </svg>
        </button>
      </div>
    </div>

    <div v-if="playlist" class="content">
      <p v-if="problem" class="playlist-problem selectable" role="alert">{{ playlistProblemText(problem, $t) }}</p>

      <EmptySetState
        v-if="playlist.courses.length === 0"
        :title="$t('playlists.emptyTitle')"
        :hint="$t('playlists.emptyHint')"
      />

      <!-- Editing: rows that look and drag like the Slides page's folders in
           Select mode (FolderListView.vue). -->
      <ol v-else-if="editing" ref="editListRef" class="edit-list custom-scrollbar">
        <li
          v-for="(course, index) in playlist.courses"
          :key="course.id"
          class="edit-row"
          :class="{ 'edit-row-drag-over': dragOverIndex === index, 'edit-row-dragging': dragStartIndex === index }"
          draggable="true"
          @dragstart="onDragStart($event, index)"
          @dragover="onDragOver($event, index)"
          @dragleave="dragOverIndex = null"
          @drop="onDrop($event, index)"
          @dragend="endDrag"
        >
          <svg class="edit-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
          </svg>
          <div class="edit-heading">
            <span class="edit-name" :title="courseDisplayTitle(course)">{{ courseDisplayTitle(course) }}</span>
            <span v-if="yanhektIdOf(course)" class="entity-id">{{ course.id }}</span>
          </div>
          <span class="edit-meta">{{ metaOf(course) }}</span>
          <button type="button" class="row-btn" :title="$t('playlists.remove')" :aria-label="$t('playlists.remove')" @click="remove(course.id)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
          <!-- The grip also takes the up and down arrow keys. -->
          <button
            type="button"
            class="row-btn drag-handle"
            :data-grip="course.id"
            :title="$t('playlists.reorderHint')"
            :aria-label="$t('playlists.reorderHint')"
            @keydown.up.prevent="moveByKey(course.id, index - 1)"
            @keydown.down.prevent="moveByKey(course.id, index + 1)"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="9" cy="5" r="1.6"/><circle cx="15" cy="5" r="1.6"/>
              <circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/>
              <circle cx="9" cy="19" r="1.6"/><circle cx="15" cy="19" r="1.6"/>
            </svg>
          </button>
        </li>
      </ol>

      <!-- The Recorded page's cards, in the playlist's order. -->
      <div v-else class="courses-grid custom-scrollbar">
        <div
          v-for="course in pageCourses"
          :key="course.id"
          v-press="courseDisplayTitle(course)"
          class="course-card"
          @click="openPlaylistCourse(playlist.id, course)"
        >
          <div v-if="yanhektIdOf(course)" class="course-id">#{{ course.id }}</div>
          <div class="course-info">
            <h3 class="course-title" :class="courseTitleSizeClass(courseDisplayTitle(course))">{{ courseDisplayTitle(course) }}</h3>
            <p class="course-line course-instructor">{{ course.instructor }}</p>
            <p v-if="course.classrooms?.length" class="course-line">{{ course.classrooms.map(c => c.name).join(', ') }}</p>
            <p class="course-line">{{ academicTermLabel(course.school_year, course.semester, course.time ?? '') }}</p>
            <p v-if="course.college_name" class="course-line course-section">{{ course.college_name }}</p>
            <p v-if="participantCount(course.participant_count) !== null" class="course-participants">
              {{ $t('courses.info.participants', { count: participantCount(course.participant_count) ?? 0 }) }}
            </p>
          </div>
        </div>
      </div>

      <div v-if="!editing && playlist.courses.length > 0" class="pagination">
        <button
          type="button"
          class="btn page-btn"
          :disabled="page === 1"
          :aria-label="$t('searchPage.previousPage')"
          :title="$t('searchPage.previousPage')"
          @click="page--"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <polyline points="15,18 9,12 15,6"/>
          </svg>
        </button>
        <span class="page-info">{{ page }} / {{ pageCount }}</span>
        <button
          type="button"
          class="btn page-btn"
          :disabled="page === pageCount"
          :aria-label="$t('searchPage.nextPage')"
          :title="$t('searchPage.nextPage')"
          @click="page++"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <polyline points="9,18 15,12 9,6"/>
          </svg>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { cleanPlaylistName, PLAYLIST_NAME_MAX } from '@common/coursePlaylists'
import { yanhektIdOf } from '@common/pins'
import type { PlaylistCourse } from '@common/types'
import { navigationStore } from '@features/course/navigationStore'
import {
  deletePlaylist,
  fillPlaylistDetails,
  movePlaylistCourse,
  playlists,
  removePlaylistCourse,
  renamePlaylist,
  type PlaylistProblem,
} from '@features/course/playlists'
import { academicTermLabel, courseDisplayTitle, courseTitleSizeClass } from '@shared/i18n/displayNames'
import { participantCount } from '@shared/i18n/participantCount'
import { vPress } from '@shared/ui/press'
import EmptySetState from '../shell/EmptySetState.vue'
import { openPlaylistCourse } from './openPin'
import { playlistProblemText } from './playlistProblemText'

const { t } = useI18n()
const { activeNav, activePlaylistId } = navigationStore

const playlist = computed(() => playlists.value.find(p => p.id === activePlaylistId.value) ?? null)

// The same 16 a page as the Recorded grid. Editing shows every course at once.
const PAGE_SIZE = 16
const page = ref(1)
const pageCount = computed(() => Math.max(1, Math.ceil((playlist.value?.courses.length ?? 0) / PAGE_SIZE)))
const pageCourses = computed(() => (playlist.value?.courses ?? []).slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))
watch(pageCount, (count) => {
  if (page.value > count) page.value = count
})

const editing = ref(false)
const busy = ref(false)
const problem = ref<PlaylistProblem | null>(null)
const editListRef = ref<HTMLElement | null>(null)
const dragStartIndex = ref<number | null>(null)
const dragOverIndex = ref<number | null>(null)

const endDrag = () => {
  dragStartIndex.value = null
  dragOverIndex.value = null
}

watch(activePlaylistId, () => {
  page.value = 1
  editing.value = false
  problem.value = null
  endDrag()
})

watch([activeNav, activePlaylistId], ([nav, id]) => {
  if (nav === 'playlist' && id) fillPlaylistDetails(id)
}, { immediate: true })

// Deleted here, on another device or by the command line, or the account changed.
watch([activeNav, playlist], ([nav, current]) => {
  if (nav === 'playlist' && !current) navigationStore.navigate('recorded')
}, { immediate: true })

const metaOf = (course: PlaylistCourse): string =>
  [course.instructor, academicTermLabel(course.school_year, course.semester, course.time ?? '')].filter(Boolean).join(' · ')

const run = async (change: () => Promise<PlaylistProblem | null>): Promise<boolean> => {
  if (busy.value) return false
  busy.value = true
  problem.value = await change()
  busy.value = false
  return !problem.value
}

// The name being typed, and the one it started from.
const draftName = ref('')
let startName = ''
let savingName: Promise<boolean> | null = null

const resetName = () => {
  startName = playlist.value?.name ?? ''
  draftName.value = startName
  problem.value = null
}

/** False when the name was refused; it then stays in the box beside the reason. */
const renameTo = async (id: string, name: string): Promise<boolean> => {
  problem.value = await renamePlaylist(id, name)
  if (problem.value) return false
  startName = name
  return true
}

/** Leaving the box and pressing Done arrive together: both wait for one save. */
const saveName = (): Promise<boolean> => {
  if (savingName) return savingName
  const id = playlist.value?.id
  const name = cleanPlaylistName(draftName.value)
  if (!id || !name || name === startName) {
    if (draftName.value !== startName) resetName()
    return Promise.resolve(true)
  }
  savingName = renameTo(id, name).finally(() => { savingName = null })
  return savingName
}

const onNameEnter = (event: KeyboardEvent) => {
  // Enter that picks an input method's candidate is not a save.
  if (!event.isComposing) void saveName()
}

const toggleEditing = async () => {
  if (!editing.value) {
    resetName()
    editing.value = true
  } else if (await saveName()) {
    editing.value = false
    problem.value = null
  }
}

const move = async (key: string, index: number): Promise<boolean> => {
  const id = playlist.value?.id
  return !!id && run(() => movePlaylistCourse(id, key, index))
}

// The row moves in the page, which can drop the focus of the grip in it.
const moveByKey = async (key: string, index: number) => {
  if (index < 0 || index >= (playlist.value?.courses.length ?? 0)) return
  if (!await move(key, index)) return
  await nextTick()
  editListRef.value?.querySelector<HTMLElement>(`[data-grip="${key}"]`)?.focus()
}

const remove = (key: string) => {
  const id = playlist.value?.id
  if (id) void run(() => removePlaylistCourse(id, key))
}

const destroy = async () => {
  const target = playlist.value
  if (!target || busy.value) return
  const { id, name } = target
  busy.value = true
  try {
    const answer = await window.electronAPI.dialog?.showMessageBox?.({
      type: 'warning',
      buttons: [t('trash.cancel'), t('playlists.delete')],
      defaultId: 0,
      cancelId: 0,
      title: t('playlists.deleteTitle'),
      message: t('playlists.deleteTitle'),
      detail: t('playlists.deleteHelp', { name }),
    })
    if (answer?.response === 1 && !await deletePlaylist(id)) problem.value = 'failed'
  } finally {
    busy.value = false
  }
}

const onDragStart = (event: DragEvent, index: number) => {
  dragStartIndex.value = index
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(index))
  }
}

const onDragOver = (event: DragEvent, index: number) => {
  if (dragStartIndex.value === null) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  dragOverIndex.value = index
}

// Dropped on a row, the course takes that row's place.
const onDrop = (event: DragEvent, index: number) => {
  event.preventDefault()
  const from = dragStartIndex.value
  endDrag()
  const key = from === null ? undefined : playlist.value?.courses[from]?.id
  if (key && from !== index) void move(key, index)
}
</script>

<style scoped>
.playlist-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: var(--bg-surface);
  color: var(--text-primary);
}

/* The Recorded page's title band, with the actions at its right end. */
.header {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: 1fr minmax(0, auto) 1fr;
  align-items: center;
  gap: 16px;
  padding: 16px 24px;
  background-color: var(--bg-elevated);
  border-bottom: 1px solid var(--border-color);
  margin-bottom: 36px;
}

.page-title {
  grid-column: 2;
  margin: 0;
  line-height: 32px;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.2px;
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The title's own type, so it stays put when editing starts. */
.title-input {
  grid-column: 2;
  box-sizing: border-box;
  width: 320px;
  max-width: 100%;
  height: 32px;
  font-size: 19px;
  font-weight: 600;
  letter-spacing: -0.2px;
  text-align: center;
}

.header-actions {
  grid-column: 3;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* 32×32, like the course page's icon buttons. */
.icon-btn {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  padding: 0;
}

.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 0 24px 16px;
}

.playlist-problem {
  margin: 0 0 12px;
  font-size: 12px;
  color: var(--danger);
}

/* 4 columns × 4 rows stretched over the page; see `.courses-grid` in CoursePage.vue. */
.courses-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  grid-template-rows: repeat(4, minmax(min-content, 1fr));
  gap: 12px;
  flex: 1;
  overflow-y: auto;
  padding-right: 8px;
  min-height: 0;
}

.course-card {
  display: flex;
  flex-direction: column;
  position: relative;
  padding: 12px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background-color: var(--bg-card);
  cursor: pointer;
  overflow: hidden;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.course-card:hover {
  border-color: var(--border-strong);
  box-shadow: 0 1px 3px var(--shadow-sm);
}

.course-id {
  position: absolute;
  top: 8px;
  right: 8px;
  padding: 2px 6px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 600;
  background-color: var(--border-color);
  color: var(--text-secondary);
}

.course-info {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  padding-top: 18px;
}

/* Two fixed line boxes; see the note on `.course-title` in CoursePage.vue. */
.course-title {
  margin: 0 0 10px;
  font-size: 12px;
  font-weight: 600;
  line-height: 15px;
  min-height: 30px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.course-title.is-long { font-size: 11px; }
.course-title.is-longer { font-size: 10px; }

.course-line {
  margin: 0 0 4px;
  font-size: 10px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.course-instructor {
  color: var(--text-secondary);
  font-weight: 500;
}

.course-section {
  font-size: 9px;
}

.course-participants {
  margin: auto 0 0;
  padding-top: 4px;
  font-size: 9px;
  font-weight: 500;
  color: var(--accent);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pagination {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 16px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border-color);
  flex-shrink: 0;
}

.page-btn {
  width: 32px;
  height: 32px;
  padding: 0;
}

.page-info {
  min-width: 60px;
  font-size: 14px;
  text-align: center;
  color: var(--text-secondary);
}

/* Editing rows: the Slides page's folder rows (FolderListView.vue). */
.edit-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0 8px 0 0;
  list-style: none;
  overflow-y: auto;
  min-height: 0;
}

.edit-row {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background-color: var(--bg-input);
  transition: background-color 0.2s, border-color 0.2s;
}

.edit-row:hover {
  border-color: var(--border-strong);
  background-color: var(--bg-hover);
}

.edit-row-drag-over,
.edit-row-drag-over:hover {
  border-color: var(--accent);
  border-style: dashed;
  background-color: var(--badge-active-bg);
}

.edit-row-dragging {
  opacity: 0.5;
}

.edit-icon {
  flex-shrink: 0;
  color: var(--text-secondary);
}

.edit-heading {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}

.edit-name {
  min-width: 0;
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.entity-id {
  flex-shrink: 0;
  padding: 2px 6px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: var(--bg-subtle);
  font-size: 11px;
  font-weight: 500;
  line-height: 1;
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}

.entity-id::before {
  content: '#';
  opacity: 0.55;
  margin-right: 1px;
}

.edit-meta {
  flex-shrink: 1;
  min-width: 0;
  max-width: 45%;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-btn {
  display: flex;
  flex-shrink: 0;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: color 0.2s;
}

.row-btn:hover,
.edit-row:hover .drag-handle {
  color: var(--text-primary);
}

.row-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.drag-handle {
  cursor: grab;
}

.drag-handle:active {
  cursor: grabbing;
}

@media (max-width: 1200px) {
  .courses-grid { grid-template-columns: repeat(3, 1fr); }
}

@media (max-width: 900px) {
  .courses-grid { grid-template-columns: repeat(2, 1fr); }
}

@media (max-width: 600px) {
  .courses-grid { grid-template-columns: 1fr; }
}
</style>
