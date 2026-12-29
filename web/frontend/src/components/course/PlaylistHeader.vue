<template>
  <div class="playlist-header">
    <!-- Editing: the title is the name's input, saved on Enter, on leaving it and on Done. -->
    <input
      v-if="editing"
      v-model="draftName"
      class="text-input title-input"
      type="text"
      :maxlength="PLAYLIST_NAME_MAX"
      :aria-label="$t('playlists.name')"
      @keydown.enter="onNameEnter"
      @keydown.esc="resetName"
      @blur="saveName"
    />
    <h2 v-else class="page-title" :title="playlist.name">{{ playlist.name }}</h2>
    <div class="header-actions">
      <button v-if="editing" type="button" class="btn icon-btn delete-btn" :title="$t('playlists.delete')" :aria-label="$t('playlists.delete')" @click="destroy">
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
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { deletePlaylist, renamePlaylist, type PlaylistProblem } from '../../composables/coursePlaylists'
import { cleanPlaylistName, PLAYLIST_NAME_MAX, type CoursePlaylist } from '../../lib/coursePlaylists'
import { dialogStore } from '../../stores/dialogStore'

const props = defineProps<{ playlist: CoursePlaylist }>()
const editing = defineModel<boolean>('editing', { required: true })
const problem = defineModel<PlaylistProblem | null>('problem', { required: true })

const { t } = useI18n()

const draftName = ref('')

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
  if (!event.isComposing) saveName()
}

const toggleEditing = () => {
  if (!editing.value) {
    resetName()
    editing.value = true
  } else if (saveName()) {
    editing.value = false
    problem.value = null
  }
}

const destroy = async () => {
  const { id, name } = props.playlist
  const ok = await dialogStore.confirm({
    title: t('playlists.deleteTitle'),
    message: t('playlists.deleteHelp', { name }),
    confirmText: t('playlists.delete'),
    danger: true,
  })
  if (ok) problem.value = deletePlaylist(id)
}
</script>

<style scoped>
.playlist-header {
  display: flex;
  align-items: center;
  gap: 1rem;
  height: 2rem;
}

/* The other course pages' title (CoursePage.vue). */
.page-title {
  flex: 1;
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
  margin-right: auto;
  font-family: Roboto, Inter, sans-serif;
  font-size: 1.25rem;
  font-weight: 700;
}

.header-actions {
  display: flex;
  flex-shrink: 0;
  gap: 0.5rem;
}

.icon-btn {
  flex-shrink: 0;
  width: 2rem;
  height: 2rem;
  min-height: 2rem;
  padding: 0;
}

.delete-btn {
  color: var(--danger);
}
</style>
