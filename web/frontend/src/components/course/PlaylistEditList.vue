<template>
  <ol ref="listEl" class="edit-list">
    <li
      v-for="(course, index) in courses"
      :key="course.id"
      class="edit-row"
      :class="{ 'edit-row-drag-over': overIndex === index && fromIndex !== index, 'edit-row-dragging': fromIndex === index }"
      :data-index="index"
      draggable="true"
      @dragstart="onDragStart($event, index)"
      @dragover="onDragOver($event, index)"
      @dragleave="overIndex = null"
      @drop="onDrop($event, index)"
      @dragend="endDrag"
    >
      <div class="edit-text">
        <span class="edit-name" :title="courseDisplayTitle(course)">{{ courseDisplayTitle(course) }}</span>
        <span class="edit-meta">{{ metaOf(course) }}</span>
      </div>
      <button type="button" class="row-btn" :title="$t('playlists.remove')" :aria-label="$t('playlists.remove')" @click="remove(course.id)">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
      <!-- The grip also takes the up and down arrow keys, and drags by touch,
           where the browser's own drag does not start. -->
      <button
        type="button"
        class="row-btn drag-handle"
        :data-grip="course.id"
        :title="$t('playlists.reorderHint')"
        :aria-label="$t('playlists.reorderHint')"
        @keydown.up.prevent="moveByKey(course.id, index - 1)"
        @keydown.down.prevent="moveByKey(course.id, index + 1)"
        @pointerdown="onTouchStart($event, index)"
        @pointermove="onTouchMove"
        @pointerup="onTouchEnd"
        @pointercancel="endDrag"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="9" cy="5" r="1.6"/><circle cx="15" cy="5" r="1.6"/>
          <circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/>
          <circle cx="9" cy="19" r="1.6"/><circle cx="15" cy="19" r="1.6"/>
        </svg>
      </button>
    </li>
  </ol>
</template>

<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { movePlaylistCourse, removePlaylistCourse, type PlaylistProblem } from '../../composables/coursePlaylists'
import type { Course } from '../../composables/useCourseList'
import { academicTermLabel, courseDisplayTitle } from '../../i18n/displayNames'

const props = defineProps<{ playlistId: string; courses: Course[] }>()
const problem = defineModel<PlaylistProblem | null>('problem', { required: true })

const listEl = ref<HTMLElement | null>(null)
const fromIndex = ref<number | null>(null)
const overIndex = ref<number | null>(null)

const metaOf = (course: Course): string =>
  [course.instructor, academicTermLabel(course.school_year, course.semester, course.time)].filter(Boolean).join(' · ')

const move = (key: string, index: number): boolean => {
  problem.value = movePlaylistCourse(props.playlistId, key, index)
  return !problem.value
}

const remove = (key: string) => {
  problem.value = removePlaylistCourse(props.playlistId, key)
}

// The row moves in the page, which can drop the focus of the grip in it.
const moveByKey = async (key: string, index: number) => {
  if (index < 0 || index >= props.courses.length || !move(key, index)) return
  await nextTick()
  listEl.value?.querySelector<HTMLElement>(`[data-grip="${key}"]`)?.focus()
}

const endDrag = () => {
  fromIndex.value = null
  overIndex.value = null
}

/** Dropped on a row, the course takes that row's place. */
const dropOn = (index: number | null) => {
  const from = fromIndex.value
  endDrag()
  const key = from === null ? undefined : props.courses[from]?.id
  if (key && index !== null && from !== index) move(key, index)
}

const onDragStart = (event: DragEvent, index: number) => {
  fromIndex.value = index
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(index))
  }
}

const onDragOver = (event: DragEvent, index: number) => {
  if (fromIndex.value === null) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  overIndex.value = index
}

const onDrop = (event: DragEvent, index: number) => {
  event.preventDefault()
  dropOn(index)
}

const onTouchStart = (event: PointerEvent, index: number) => {
  if (event.pointerType === 'mouse') return
  event.preventDefault()
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  fromIndex.value = index
}

const onTouchMove = (event: PointerEvent) => {
  if (event.pointerType === 'mouse' || fromIndex.value === null) return
  const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.edit-row')
  overIndex.value = row && listEl.value?.contains(row) ? Number(row.dataset.index) : null
}

const onTouchEnd = (event: PointerEvent) => {
  if (event.pointerType !== 'mouse') dropOn(overIndex.value)
}
</script>

<style scoped>
.edit-list {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.edit-row {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border: 1px solid var(--border-color);
  border-radius: 0.75rem;
  background-color: var(--bg-elevated);
  transition: background-color 0.2s, border-color 0.2s;
}

.edit-row:hover {
  background-color: var(--bg-hover);
}

.edit-row-drag-over,
.edit-row-drag-over:hover {
  border-color: var(--accent);
  border-style: dashed;
}

.edit-row-dragging {
  opacity: 0.5;
}

.edit-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}

.edit-name,
.edit-meta {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.edit-name {
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--text-primary);
}

.edit-meta {
  font-size: 0.8125rem;
  color: var(--text-secondary);
}

.row-btn {
  display: flex;
  flex-shrink: 0;
  padding: 0.375rem;
  border: 0;
  border-radius: 0.375rem;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: color 0.2s;
}

.row-btn:hover {
  color: var(--text-primary);
}

.row-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.drag-handle {
  cursor: grab;
  touch-action: none;
}

.drag-handle:active {
  cursor: grabbing;
}
</style>
