<template>
  <Teleport to="body">
    <div class="modal-overlay" @click.self="closeAddToPlaylist">
      <div class="dialog-box playlist-dialog" role="dialog" aria-modal="true" aria-labelledby="add-to-playlist-title">
        <h3 id="add-to-playlist-title" class="dialog-title">{{ $t('playlists.add') }}</h3>
        <p class="dialog-help">{{ courseDisplayTitle(course) }}</p>

        <div v-if="playlists.length > 0" class="playlist-choices custom-scrollbar">
          <label v-for="p in playlists" :key="p.id" class="playlist-choice">
            <!-- The tick follows the stored list, not the click, so a refused change never shows as made. -->
            <input type="checkbox" :checked="playlistHas(p, course)" @click.prevent="toggle(p)" />
            <span class="playlist-choice-name" :title="p.name">{{ p.name }}</span>
            <span class="playlist-choice-count">{{ $t('playlists.courseCount', { count: shownCourses(p).length }, shownCourses(p).length) }}</span>
          </label>
        </div>

        <form class="playlist-new" @submit.prevent="create">
          <input
            ref="nameEl"
            v-model="name"
            class="text-input"
            type="text"
            :maxlength="PLAYLIST_NAME_MAX"
            :placeholder="$t('playlists.newPlaceholder')"
            :aria-label="$t('playlists.newPlaceholder')"
          />
          <button type="submit" class="btn" :disabled="!name.trim()">{{ $t('playlists.create') }}</button>
        </form>
        <p v-if="problem" class="playlist-problem" role="alert">{{ playlistProblemText(problem, $t) }}</p>

        <div class="dialog-actions">
          <button type="button" class="btn btn--primary dialog-btn" @click="closeAddToPlaylist">{{ $t('playlists.done') }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import {
  closeAddToPlaylist,
  createPlaylist,
  playlistHas,
  playlists,
  shownCourses,
  togglePlaylistCourse,
  type PlaylistProblem,
} from '../../composables/coursePlaylists'
import type { SubscribedCourse } from '../../composables/subscribedCourses'
import { courseDisplayTitle } from '../../i18n/displayNames'
import { PLAYLIST_NAME_MAX, type CoursePlaylist } from '../../lib/coursePlaylists'
import { playlistProblemText } from './playlistProblemText'

const props = defineProps<{ course: SubscribedCourse }>()

const nameEl = ref<HTMLInputElement | null>(null)
const name = ref('')
const problem = ref<PlaylistProblem | null>(null)

const toggle = (playlist: CoursePlaylist) => {
  problem.value = togglePlaylistCourse(playlist, props.course)
}

const create = () => {
  if (!name.value.trim()) return
  problem.value = createPlaylist(name.value, props.course)
  if (!problem.value) name.value = ''
}

const onKeydown = (event: KeyboardEvent) => {
  // Escape that closes an input method's candidates is not for the dialog.
  if (event.key === 'Escape' && !event.isComposing) closeAddToPlaylist()
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  if (playlists.value.length === 0) nameEl.value?.focus()
})
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<style scoped>
.playlist-dialog {
  width: min(380px, 94vw);
}

.playlist-choices {
  max-height: 38vh;
  overflow-y: auto;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--bg-surface);
}

.playlist-choice {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  font-size: 13px;
  color: var(--text-primary);
  cursor: pointer;
}

.playlist-choice + .playlist-choice {
  border-top: 1px solid var(--border-color);
}

.playlist-choice:hover {
  background: var(--bg-hover);
}

.playlist-choice input {
  flex-shrink: 0;
  margin: 0;
  cursor: pointer;
}

.playlist-choice-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.playlist-choice-count {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-muted);
}

.playlist-new {
  display: flex;
  gap: 8px;
}

.playlist-new .text-input {
  flex: 1;
  min-width: 0;
}

.playlist-problem {
  margin: 0;
  font-size: 12px;
  color: var(--danger);
}
</style>
