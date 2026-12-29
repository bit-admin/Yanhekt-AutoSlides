<template>
  <div class="modal-overlay" @click.self="closeAddToPlaylist">
    <div v-dialog="{ close: closeAddToPlaylist }" class="dialog-box playlist-dialog">
      <h3 class="dialog-title">{{ $t('playlists.add') }}</h3>
      <p class="dialog-help">{{ courseDisplayTitle(course) }}</p>

      <div v-if="playlists.length > 0" class="playlist-choices custom-scrollbar">
        <label v-for="p in playlists" :key="p.id" class="playlist-choice">
          <input type="checkbox" :checked="playlistHas(p, course)" @click.prevent="toggle(p)" />
          <span class="playlist-choice-name" :title="p.name">{{ p.name }}</span>
          <span class="playlist-choice-count">{{ $t('playlists.courseCount', { count: p.courses.length }, p.courses.length) }}</span>
        </label>
      </div>

      <form class="playlist-new" @submit.prevent="create">
        <input
          v-model="name"
          class="text-input"
          type="text"
          :maxlength="PLAYLIST_NAME_MAX"
          :placeholder="$t('playlists.newPlaceholder')"
          :aria-label="$t('playlists.newPlaceholder')"
        />
        <button type="submit" class="btn" :disabled="busy || !name.trim()">{{ $t('playlists.create') }}</button>
      </form>
      <p v-if="problem" class="playlist-problem selectable" role="alert">{{ playlistProblemText(problem, $t) }}</p>

      <div class="dialog-actions">
        <button type="button" class="btn btn--primary dialog-btn" @click="closeAddToPlaylist">{{ $t('playlists.done') }}</button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { PLAYLIST_NAME_MAX } from '@common/coursePlaylists'
import type { CoursePlaylist, PinnedCourse } from '@common/types'
import {
  closeAddToPlaylist,
  createPlaylist,
  playlistHas,
  playlists,
  togglePlaylistCourse,
  type PlaylistProblem,
} from '@features/course/playlists'
import { courseDisplayTitle } from '@shared/i18n/displayNames'
import { vDialog } from '@shared/ui/dialog'
import { playlistProblemText } from './playlistProblemText'

const props = defineProps<{ course: PinnedCourse }>()

const name = ref('')
const busy = ref(false)
const problem = ref<PlaylistProblem | null>(null)

const run = async (change: () => Promise<PlaylistProblem | null>): Promise<boolean> => {
  if (busy.value) return false
  busy.value = true
  problem.value = await change()
  busy.value = false
  return !problem.value
}

// The tick follows the stored list, not the click, so a refused change never shows as made.
const toggle = (playlist: CoursePlaylist) => run(() => togglePlaylistCourse(playlist, props.course))

const create = async () => {
  if (name.value.trim() && await run(() => createPlaylist(name.value, props.course))) name.value = ''
}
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
  accent-color: var(--control-accent);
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
