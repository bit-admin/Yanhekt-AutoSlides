<template>
  <div class="transcript">
    <!-- No clear answer from the measurement: the delay is set here. -->
    <div v-if="adjustable" class="transcript-offset">
      <span class="offset-note" role="status">
        {{ $t(syncFailed ? 'playback.transcript.syncFailed' : 'playback.transcript.syncUnknown') }}
      </span>
      <div class="offset-controls" role="group" :aria-label="$t('playback.transcript.delay')">
        <button v-for="step in [-5, -1]" :key="step" type="button" class="btn btn--sm" @click="emit('set-delay', delay + step)">
          {{ step }}s
        </button>
        <label class="offset-field">
          <input
            type="number"
            step="0.5"
            :value="delay"
            :aria-label="$t('playback.transcript.delay')"
            @change="onTyped"
          />
          <span aria-hidden="true">s</span>
        </label>
        <button v-for="step in [1, 5]" :key="step" type="button" class="btn btn--sm" @click="emit('set-delay', delay + step)">
          +{{ step }}s
        </button>
        <button type="button" class="btn btn--sm" :disabled="delay === 0" @click="emit('set-delay', 0)">
          {{ $t('playback.transcript.reset') }}
        </button>
        <button v-if="syncFailed" type="button" class="btn btn--sm" @click="emit('retry')">
          {{ $t('playback.retry') }}
        </button>
      </div>
      <p class="offset-hint">{{ $t('playback.transcript.delayHint') }}</p>
    </div>

    <div>
      <div
        ref="scroller"
        class="transcript-panel custom-scrollbar"
        tabindex="0"
        role="region"
        :aria-label="$t('playback.serverTranscript')"
        @pointerenter="onPointer($event, true)"
        @pointerleave="onPointer($event, false)"
        @wheel.passive="heldByUser = true"
        @touchmove.passive="heldByUser = true"
        @keydown="onKeydown"
      >
        <div
          v-for="(line, index) in lines"
          :key="index"
          :class="['transcript-line', { current: index === currentIndex, spoken: index < currentIndex }]"
          :aria-current="index === currentIndex ? 'true' : undefined"
        >
          <span class="transcript-time">{{ formatTime(Math.max(0, line.begin + delay)) }}</span>
          <span class="transcript-text">{{ line.text }}</span>
          <button
            type="button"
            class="transcript-play"
            tabindex="-1"
            :title="$t('playback.transcript.playFromHere')"
            :aria-label="$t('playback.transcript.playFromHere')"
            @click.stop="onPlayClick(line)"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <polygon points="7,4 20,12 7,20"/>
            </svg>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// The transcript as a reading column (the desktop app's
// Yanhe2TranscriptPanel): a time and a sentence per row, the row being spoken
// marked, and the column kept on it while the lecture plays. Only a row's
// play button seeks (and starts playing); the row itself is text to read and
// select. The buttons are not tab stops: there are a thousand of them.
import { nextTick, onMounted, ref, watch } from 'vue'
import type { Yanhe2TranscriptLine } from '../../lib/yanhe2Transcript'

const props = defineProps<{
  lines: Yanhe2TranscriptLine[]
  /** The row being spoken, or -1 when that is not known. */
  currentIndex: number
  /** Seconds added to each row's time, so it reads as the player's clock. */
  delay: number
  adjustable: boolean
  syncFailed: boolean
  formatTime: (seconds: number) => string
}>()

const emit = defineEmits<{
  'set-delay': [seconds: number]
  /** Play from here, in seconds on the player's clock. */
  play: [seconds: number]
  retry: []
}>()

const onTyped = (event: Event) => {
  const input = event.target as HTMLInputElement
  const value = Number(input.value)
  if (input.value.trim() && Number.isFinite(value)) emit('set-delay', value)
  void nextTick(() => { input.value = String(props.delay) })
}

const onPlayClick = (line: Yanhe2TranscriptLine) => {
  heldByUser.value = false
  // Just past the start, so this row is the one marked.
  emit('play', Math.max(0, line.begin + props.delay) + 0.01)
}

const scroller = ref<HTMLElement | null>(null)
// A mouse over the column means someone is reading elsewhere in it.
const reading = ref(false)
const onPointer = (event: PointerEvent, over: boolean) => {
  if (event.pointerType === 'mouse') reading.value = over
}
// Scrolled away by wheel, touch or keyboard: stays put until Follow Playback,
// which is in the panel's header, so the page holds this.
const heldByUser = defineModel<boolean>('held', { default: false })
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])
const onKeydown = (event: KeyboardEvent) => {
  if (SCROLL_KEYS.has(event.key)) heldByUser.value = true
}

/** Room above the current row for the two before it. */
const LEAD_PX = 72

/** Put the current row near the top, by moving this column only (never the page). */
const follow = (smooth: boolean) => {
  const box = scroller.value
  const row = box?.children[props.currentIndex] as HTMLElement | undefined
  if (!box || !row) return
  const top = row.offsetTop - LEAD_PX
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  box.scrollTo({ top: Math.max(0, top), behavior: smooth && !calm ? 'smooth' : 'auto' })
}

// Released while nobody is reading the column (Follow Playback): go there now.
// A row's play button releases it too, and then the pointer is still here.
watch(heldByUser, (held) => {
  if (!held && !reading.value) follow(true)
})

onMounted(() => {
  heldByUser.value = false
  follow(false)
})
watch(() => props.currentIndex, () => {
  if (!reading.value && !heldByUser.value) void nextTick(() => follow(true))
})
</script>

<style scoped>
.transcript {
  border-top: 1px dashed var(--border-color);
}

.transcript-offset {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
  padding: 0.625rem 0;
  border-bottom: 1px solid var(--border-color);
}

.offset-note {
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--text-primary);
}

.offset-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem;
}

.offset-field {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.8125rem;
  color: var(--text-secondary);
}

.offset-field input {
  width: 4.5rem;
  padding: 0.25rem 0.375rem;
  border: 1px solid var(--border-color);
  border-radius: 0.375rem;
  background: var(--bg-surface);
  color: var(--text-primary);
  font: inherit;
  font-variant-numeric: tabular-nums;
}

.offset-hint {
  flex-basis: 100%;
  margin: 0;
  font-size: 0.75rem;
  color: var(--text-muted);
}

.transcript-panel {
  position: relative;
  max-height: min(60vh, 520px);
  overflow-y: auto;
  padding: 12px 0 0;
}

.transcript-line {
  display: grid;
  grid-template-columns: 64px 1fr 24px;
  gap: 12px;
  align-items: baseline;
  padding: 5px 10px;
  border-radius: 6px;
  font-size: 0.875rem;
  line-height: 1.6;
  color: var(--text-primary);
  cursor: text;
}

.transcript-line.spoken {
  color: var(--text-secondary);
}

.transcript-line.current {
  background-color: var(--bg-hover);
  font-weight: 600;
}

/* Always takes its column, so showing it moves nothing. */
.transcript-play {
  align-self: center;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  /* The same circle as the server slides' play button. A gray apart from both
     the white rows and the current row's. */
  border: none;
  border-radius: 50%;
  background: var(--bg-elevated);
  color: var(--accent);
  cursor: pointer;
  opacity: 0;
}

.transcript-line:hover .transcript-play,
.transcript-line.current .transcript-play,
.transcript-play:focus-visible {
  opacity: 1;
}

.transcript-play:hover {
  background: color-mix(in srgb, var(--accent) 14%, var(--bg-elevated));
}

/* No hover to reveal it on a touch screen. */
@media (hover: none) {
  .transcript-play {
    opacity: 1;
  }
}

.transcript-time {
  font-size: 0.75rem;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  user-select: none;
}

.transcript-text {
  min-width: 0;
  user-select: text;
}
</style>
