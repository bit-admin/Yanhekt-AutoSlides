<template>
  <section class="playlist-area" aria-labelledby="dev-playback-playlist">
    <div class="playlist-head">
      <h2 id="dev-playback-playlist">{{ t('developer.playback.playlist.title') }}</h2>
      <div v-if="playlists.length > 1" class="playlist-tabs" role="tablist" :aria-label="t('developer.playback.playlist.title')">
        <button
          v-for="item in playlists"
          :key="item.id"
          type="button"
          role="tab"
          class="playlist-tab"
          :class="{ active: shown?.id === item.id }"
          :aria-selected="shown?.id === item.id"
          :title="item.label"
          @click="selectedId = item.id"
        >
          {{ item.label }}
        </button>
      </div>
      <span v-if="shown" class="playlist-meta">
        <span class="kind-tag">{{ t(`developer.playback.playlist.kinds.${shown.kind}`) }}</span>
        {{ metaText(shown) }}
      </span>
      <button type="button" class="btn btn--sm" :disabled="!shown" @click="copy">
        {{ copied ? t('developer.playback.copied') : t('developer.playback.playlist.copy') }}
      </button>
    </div>
    <pre v-if="shown" class="playlist-text custom-scrollbar" tabindex="0" :aria-label="shown.label">{{ shown.text }}</pre>
    <p v-else class="playlist-empty">{{ t('developer.playback.playlist.empty') }}</p>
    <p v-if="shown" class="playlist-hint">{{ t('developer.playback.playlist.hint') }}</p>
  </section>
</template>

<script lang="ts">
import type { DevPlaylistKind } from '@features/developer/devPlaylist'

export interface DevPlaylist {
  /** The playlist's upstream URL (no credentials). */
  id: string
  label: string
  kind: DevPlaylistKind
  text: string
  /** How many times it was loaded: a live playlist reloads every few seconds. */
  loads: number
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{ playlists: DevPlaylist[] }>()
const { t } = useI18n()
const selectedId = ref('')
const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null

// The last playlist loaded is the media one hls.js plays, unless one was picked.
const shown = computed(() =>
  props.playlists.find((item) => item.id === selectedId.value) ?? props.playlists[props.playlists.length - 1] ?? null)

function metaText(item: DevPlaylist) {
  const lines = item.text.split('\n').filter((line) => line.trim()).length
  const segments = item.text.split('\n').filter((line) => line.startsWith('#EXTINF')).length
  const parts = [t('developer.playback.playlist.lines', { count: lines }, lines)]
  if (item.kind === 'media') parts.push(t('developer.playback.playlist.segments', { count: segments }, segments))
  if (item.loads > 1) parts.push(t('developer.playback.playlist.reloads', { count: item.loads - 1 }, item.loads - 1))
  return parts.join(' · ')
}

async function copy() {
  if (!shown.value) return
  try {
    await navigator.clipboard.writeText(shown.value.text)
    copied.value = true
    if (copiedTimer) clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => { copied.value = false }, 1500)
  } catch {
    copied.value = false
  }
}

onBeforeUnmount(() => { if (copiedTimer) clearTimeout(copiedTimer) })
</script>

<style scoped>
.playlist-area {
  flex-shrink: 0;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--bg-surface);
}

.playlist-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 8px 12px;
  min-height: 32px;
  border-bottom: 1px solid var(--border-color);
}

.playlist-head h2 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
}

.playlist-tabs {
  display: flex;
  min-width: 0;
  padding: 2px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: var(--bg-page-alt);
}

.playlist-tab {
  max-width: 180px;
  padding: 2px 8px;
  overflow: hidden;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--text-secondary);
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}

.playlist-tab:hover {
  color: var(--text-primary);
}

.playlist-tab.active {
  border-color: var(--border-strong);
  background: var(--bg-surface);
  color: var(--text-primary);
  box-shadow: 0 1px 2px var(--shadow-sm);
}

.playlist-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-inline-start: auto;
  color: var(--text-secondary);
  font-size: 12px;
}

.kind-tag {
  padding: 1px 4px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  font-size: 11px;
}

.playlist-head > .btn {
  flex-shrink: 0;
}

.playlist-text {
  max-height: 320px;
  margin: 0;
  padding: 8px 12px;
  overflow: auto;
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.6;
  white-space: pre;
  tab-size: 4;
}

.playlist-empty,
.playlist-hint {
  margin: 0;
  padding: 10px 12px;
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 1.5;
}

.playlist-hint {
  padding-top: 6px;
  border-top: 1px solid var(--border-color);
}
</style>
