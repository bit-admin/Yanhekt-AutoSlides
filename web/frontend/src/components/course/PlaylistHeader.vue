<template>
  <div class="playlist-header">
    <!-- Renaming: the title is the name's input, saved on Enter, on leaving it and on Done. -->
    <input
      v-if="editing"
      ref="nameEl"
      v-model="draftName"
      class="text-input title-input"
      type="text"
      :maxlength="PLAYLIST_NAME_MAX"
      :aria-label="$t('playlists.name')"
      @keydown.enter="onNameEnter"
      @keydown.esc="cancel"
      @blur="saveName"
    />
    <h2 v-else class="page-title" :title="playlist.name">{{ playlist.name }}</h2>
    <button type="button" class="title-btn" :title="editing ? $t('playlists.done') : $t('playlists.rename')" :aria-label="editing ? $t('playlists.done') : $t('playlists.rename')" @click="toggleEditing">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline v-if="editing" points="20,6 9,17 4,12"/>
        <path v-else d="M17 3a2.83 2.83 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5zM15 5l4 4"/>
      </svg>
    </button>
  </div>
</template>

<script setup lang="ts">
import { nextTick, onDeactivated, ref } from 'vue'
import { renamePlaylist, type PlaylistProblem } from '../../composables/coursePlaylists'
import { cleanPlaylistName, PLAYLIST_NAME_MAX, type CoursePlaylist } from '../../lib/coursePlaylists'

const props = defineProps<{ playlist: CoursePlaylist }>()
const problem = defineModel<PlaylistProblem | null>('problem', { required: true })

const editing = ref(false)
const draftName = ref('')
const nameEl = ref<HTMLInputElement | null>(null)

onDeactivated(() => {
  editing.value = false
})

const resetName = () => {
  draftName.value = props.playlist.name
  problem.value = null
}

/** False when the name was refused; it then stays in the box beside the reason. */
const saveName = (): boolean => {
  const name = cleanPlaylistName(draftName.value)
  if (!name || name === props.playlist.name) {
    if (draftName.value !== props.playlist.name) resetName()
    return true
  }
  problem.value = renamePlaylist(props.playlist.id, name)
  return !problem.value
}

const onNameEnter = (event: KeyboardEvent) => {
  // Enter that picks an input method's candidate is not a save.
  if (!event.isComposing) finish()
}

const finish = () => {
  if (!saveName()) return
  editing.value = false
  problem.value = null
}

const cancel = (event: KeyboardEvent) => {
  // Escape that closes an input method's candidates is not a cancel.
  if (event.isComposing) return
  resetName()
  editing.value = false
}

const toggleEditing = async () => {
  if (editing.value) {
    finish()
    return
  }
  resetName()
  editing.value = true
  await nextTick()
  nameEl.value?.focus()
}
</script>

<style scoped>
.playlist-header {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  height: 2rem;
}

/* The other course pages' title (CoursePage.vue). */
.page-title {
  min-width: 0;
  margin: 0;
  font-family: Roboto, Inter, sans-serif;
  font-size: 1.5rem;
  font-weight: 700;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The title's own type, so it stays put when editing starts. */
.title-input {
  flex: 1;
  min-width: 0;
  max-width: 28rem;
  height: 2rem;
  min-height: 2rem;
  font-family: Roboto, Inter, sans-serif;
  font-size: 1.25rem;
  font-weight: 700;
}

.title-btn {
  display: flex;
  flex-shrink: 0;
  padding: 0.25rem;
  border: 0;
  border-radius: 0.375rem;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: color 0.2s;
}

.title-btn:hover {
  color: var(--text-primary);
}

.title-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>
