<template>
  <div class="slide-extraction-panel">
    <div class="extraction-header">
      <!-- Status group: toggle + live counter, kept together as one unit.
           The server view has only its counter. -->
      <div class="extraction-status">
        <template v-if="view === 'extraction'">
          <label
            class="extraction-toggle"
            :class="{ enabled, disabled: toggleDisabled }"
            @click.prevent="onToggleClick"
          >
            <input
              type="checkbox"
              :checked="enabled"
              :disabled="toggleDisabled"
              tabindex="-1"
            />
            <span class="toggle-slider"></span>
            <span class="toggle-text">{{ $t('playback.slideExtraction') }}</span>
          </label>

          <div class="slide-counter" :class="{ active: enabled }">
            <svg class="counter-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
              <circle cx="9" cy="9" r="2"/>
              <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>
            </svg>
            <span class="counter-text">
              <strong class="count-num">{{ slides.length }}</strong> {{ $t('playback.slides') }}
              <span v-if="enabled" class="counter-status-pill">{{ $t('playback.extracted') }}</span>
            </span>
            <span
              v-if="enabled && status.verificationState === 'verifying'"
              class="verification-dot"
              :title="`${status.currentVerification}`"
            ></span>
          </div>
        </template>

        <template v-else-if="view === 'transcript'">
          <div
            class="slide-counter server-status"
            :class="{ active: transcriptState === 'ready', 'is-failed': transcriptState === 'failed' }"
            role="status"
          >
            <span v-if="transcriptState === 'downloading' || transcriptState === 'idle'" class="processing-spinner"></span>
            <svg v-else-if="transcriptState === 'failed'" class="counter-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="8" x2="12" y2="12"/>
              <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            <!-- A page of text: the transcript, there or not. -->
            <svg v-else class="counter-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
              <line x1="8" y1="13" x2="16" y2="13"/>
              <line x1="8" y1="17" x2="16" y2="17"/>
            </svg>
            <span class="counter-text">
              <!-- The number in bold, like the slides counter. -->
              <template v-if="transcriptState === 'ready'">
                <strong class="count-num">{{ transcriptLineCount }}</strong> {{ $t('playback.transcript.lines') }}
              </template>
              <template v-else>{{ transcriptNote }}</template>
            </span>
          </div>
          <div v-if="transcriptState === 'ready' && transcriptSync === 'measuring'" class="slide-counter server-status" role="status">
            <span class="processing-spinner"></span>
            <span class="counter-text">{{ $t('playback.transcript.syncing', { percent: transcriptPercent }) }}</span>
          </div>
        </template>

        <div v-else-if="serverState === 'ready' && serverSlides.length > 0" class="slide-counter active">
          <svg class="counter-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
            <circle cx="9" cy="9" r="2"/>
            <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>
          </svg>
          <span class="counter-text">
            <strong class="count-num">{{ serverSlides.length }}</strong> {{ $t('playback.slides') }}
          </span>
        </div>

        <!-- Loading, failed or none: the counter's pill says so, in the same row. -->
        <div
          v-else-if="serverNote"
          class="slide-counter server-status"
          :class="{ 'is-failed': serverState === 'failed' }"
          role="status"
        >
          <span v-if="serverState === 'loading'" class="processing-spinner"></span>
          <svg v-else-if="serverState === 'failed'" class="counter-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="8" x2="12" y2="12"/>
            <line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <svg v-else class="counter-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
            <circle cx="9" cy="9" r="2"/>
            <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>
          </svg>
          <span class="counter-text">{{ serverNote }}</span>
        </div>
      </div>

      <!-- Action group: wraps to its own full-width row on narrow screens
           instead of one button dangling right of the counter. -->
      <div class="extraction-actions">
        <button
          v-if="view === 'extraction' && slides.length > 0"
          class="btn btn--sm btn-postprocess"
          :class="{ 'btn--primary': postStatus?.state !== 'running', 'is-processing': isPostProcessing }"
          :disabled="isPostProcessing"
          :title="$t('playback.postProcess')"
          @click="$emit('postProcess')"
        >
          <svg v-if="!isPostProcessing" class="btn-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M12 2L2 7l10 5 10-5-10-5z"/>
            <path d="m2 17 10 5 10-5"/>
            <path d="m2 12 10 5 10-5"/>
          </svg>
          <span v-else class="processing-spinner"></span>
          <span>{{ isPostProcessing ? $t('playback.postProcessing') : $t('playback.postProcess') }}</span>
        </button>

        <!-- Saves first (as the lecture's folder), then post-processes it. -->
        <button
          v-if="extractionOffered && view === 'server' && serverState === 'ready' && serverSlides.length > 0"
          class="btn btn--sm btn-postprocess"
          :class="{ 'btn--primary': serverButton === 'idle', 'is-processing': serverButtonBusy }"
          :disabled="serverButton !== 'idle'"
          @click="$emit('saveServer')"
        >
          <svg v-if="!serverButtonBusy" class="btn-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <path d="M12 2L2 7l10 5 10-5-10-5z"/>
            <path d="m2 17 10 5 10-5"/>
            <path d="m2 12 10 5 10-5"/>
          </svg>
          <span v-else class="processing-spinner"></span>
          <span>{{ serverButtonLabel }}</span>
        </button>

        <button
          v-if="view === 'server' && serverState === 'failed'"
          type="button"
          class="btn btn--sm"
          @click="$emit('retryServer')"
        >
          {{ $t('playback.retry') }}
        </button>

        <!-- In Post-process and Save's place: shown once the transcript has been
             scrolled away from the line being spoken. -->
        <button
          v-if="view === 'transcript' && transcriptState === 'ready' && canFollowTranscript && !collapsed"
          type="button"
          class="btn btn--sm btn-postprocess"
          @click="$emit('followPlayback')"
        >
          {{ $t('playback.transcript.followPlayback') }}
        </button>

        <button
          v-if="view === 'transcript' && transcriptState === 'failed'"
          type="button"
          class="btn btn--sm"
          @click="$emit('viewTranscript')"
        >
          {{ $t('playback.retry') }}
        </button>

        <!-- No Yanhe 2.0 session: the switch's place offers the sign-in. The copy
             names no feature, so it holds as Yanhe 2.0 adds more here. -->
        <button
          v-if="serverState === 'signed_out' && !enabled"
          type="button"
          class="btn btn--sm server-signin-btn"
          :title="$t('playback.yanhe2FeaturesHint')"
          @click="$emit('signInYanhe2')"
        >
          <svg class="btn-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/>
            <polyline points="10 17 15 12 10 7"/>
            <line x1="15" y1="12" x2="3" y2="12"/>
          </svg>
          <span>{{ $t('auth.signInYanhe2') }}</span>
        </button>

        <!-- Desktop's Yanhe 2.0 player switch. Only with a Yanhe 2.0 session to
             ask, and hidden while extraction runs: the view is then its gallery. -->
        <div v-else-if="serverState !== 'off' && serverState !== 'signed_out' && !enabled" class="mode-switch" role="group">
          <button
            v-if="extractionOffered"
            type="button"
            :class="['mode-pill', { active: view === 'extraction' }]"
            :aria-pressed="view === 'extraction'"
            @click="pickedView = 'extraction'"
          >
            {{ $t('playback.slideExtraction') }}
          </button>
          <button
            type="button"
            :class="['mode-pill', { active: view === 'server' }]"
            :aria-pressed="view === 'server'"
            @click="pickedView = 'server'"
          >
            {{ $t('playback.serverSlides') }}
          </button>
          <!-- Holds its place while the lecture is looked up on Yanhe 2.0, so the
               switch does not grow; gone if it is not found. Downloads on click. -->
          <button
            v-if="transcriptAvailable || serverState === 'loading'"
            :disabled="!transcriptAvailable"
            type="button"
            :class="['mode-pill', { active: view === 'transcript' }]"
            :aria-pressed="view === 'transcript'"
            @click="pickTranscript"
          >
            {{ $t('playback.serverTranscript') }}
          </button>
        </div>

        <button
          v-if="shownSlides.length > 0 || (view === 'transcript' && transcriptState === 'ready')"
          class="collapse-btn"
          :class="{ collapsed }"
          :title="$t('playback.slideChapters')"
          @click="collapsed = !collapsed"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
          >
            <polyline points="6,9 12,15 18,9"/>
          </svg>
        </button>
      </div>
    </div>

    <!-- Premium Post-Processing Progress Dashboard -->
    <div
      v-if="shownPostStatus && (shownPostStatus.state === 'running' || shownPostStatus.state === 'done' || shownPostStatus.state === 'error')"
      class="post-process-dashboard"
      :class="`status-${shownPostStatus.state}`"
    >
      <div v-if="shownPostStatus.state === 'running'" class="dashboard-progress">
        <!-- Phase 1: Duplicates -->
        <div class="progress-phase" :class="phase1.state">
          <div class="phase-meta">
            <span class="phase-name">{{ $t('playback.postProcessStatus.phase1NameShort') }}</span>
            <span class="phase-val">{{ phase1.text }}</span>
          </div>
          <div class="phase-bar-track">
            <div class="phase-bar-fill" :style="{ width: phase1.pct + '%' }"></div>
          </div>
        </div>

        <!-- Phase 2: Exclusions -->
        <div class="progress-phase" :class="phase2.state">
          <div class="phase-meta">
            <span class="phase-name">{{ $t('playback.postProcessStatus.phase2NameShort') }}</span>
            <span class="phase-val">{{ phase2.text }}</span>
          </div>
          <div class="phase-bar-track">
            <div class="phase-bar-fill" :style="{ width: phase2.pct + '%' }"></div>
          </div>
        </div>

        <!-- Phase 3: AI classification (only when the pass runs AI) -->
        <div v-if="!phase3Skipped" class="progress-phase" :class="phase3.state">
          <div class="phase-meta">
            <span class="phase-name">{{ $t('playback.postProcessStatus.phase3NameShort') }}</span>
            <span class="phase-val">{{ phase3.text }}</span>
          </div>
          <div class="phase-bar-track">
            <div class="phase-bar-fill" :class="{ retrying: phase3.retrying }" :style="{ width: phase3.pct + '%' }"></div>
          </div>
        </div>
      </div>

      <div v-else-if="shownPostStatus.state === 'done'" class="dashboard-summary">
        <svg class="status-icon success" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
          <polyline points="20,6 9,17 4,12"/>
        </svg>
        <span class="summary-text">{{ postLine }}</span>
      </div>

      <div
        v-if="shownPostStatus.state === 'done' && shownPostStatus.aiFailedCount > 0"
        class="dashboard-summary warning"
      >
        <svg class="status-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
          <line x1="12" y1="9" x2="12" y2="13"/>
          <line x1="12" y1="17" x2="12.01" y2="17"/>
        </svg>
        <span class="summary-text">{{ $t('playback.postProcessStatus.aiFailed', { count: shownPostStatus.aiFailedCount }) }}</span>
      </div>

      <div v-else-if="shownPostStatus.state === 'error'" class="dashboard-summary error">
        <svg class="status-icon error" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3">
          <circle cx="12" cy="12" r="10"/>
          <line x1="12" y1="8" x2="12" y2="12"/>
          <line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
        <span class="summary-text">{{ $t('playback.postProcessStatus.failed') }}</span>
      </div>
    </div>

    <p v-if="view === 'extraction' && captureNotSupported" class="capture-unsupported">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
        <circle cx="12" cy="12" r="10"/>
        <line x1="15" y1="9" x2="9" y2="15"/>
        <line x1="9" y1="9" x2="15" y2="15"/>
      </svg>
      <span>{{ $t('playback.captureNotSupported') }}</span>
    </p>

    <!-- The transcript view's body, from the parent. -->
    <div v-if="view === 'transcript' && transcriptState === 'ready'" v-show="!collapsed">
      <slot name="transcript" />
    </div>

    <Transition name="slide-fade">
      <div v-show="!collapsed && shownSlides.length > 0" class="gallery-wrapper">
        <SlideGalleryStrip
          :slides="shownSlides"
          :layout="view === 'server' ? 'grid' : 'row'"
          :playable="view === 'server'"
          @play="$emit('playServerSlide', $event)"
        />
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
// Slides under the recorded player, in two views like the desktop app's
// Yanhe 2.0 player: Slide Extraction (toggle, live counter, verification
// indicator, manual Post-process, post-processing status, gallery strip) and
// Server Slides (what Yanhe 2.0 detected on the same lecture). It opens on
// Server Slides when Yanhe 2.0 has slides (or is still being asked), otherwise
// on Slide Extraction; a pick by hand holds until the lecture changes. Running
// extraction always shows its own view, and the switch is hidden meanwhile.
// A third view, Server Transcript, is never the default: picking it is what
// downloads the transcript.
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import SlideGalleryStrip from './SlideGalleryStrip.vue'
import type { ExtractedSlide } from '../../lib/processing'
import type { SlideExtractionStatus } from '../../composables/video/useSlideExtraction'
import type { PostProcessingRunStatus } from '../../lib/postProcessing/runner'
import type { ServerSlidesState } from '../../composables/video/useServerSlides'
import type { CaptionSyncState, TranscriptState } from '../../composables/video/useTranscript'

const props = defineProps<{
  enabled: boolean
  status: SlideExtractionStatus
  slides: ExtractedSlide[]
  postStatus: PostProcessingRunStatus | null
  isPostProcessing: boolean
  captureNotSupported: boolean
  extractDisabled?: boolean
  serverState: ServerSlidesState
  serverSlides: ExtractedSlide[]
  /** Post-processing of the lecture's folder once server slides are saved there. */
  serverPostStatus: PostProcessingRunStatus | null
  serverSaveState: 'idle' | 'saving' | 'saved'
  transcriptAvailable: boolean
  transcriptState: TranscriptState
  transcriptSync: CaptionSyncState
  /** 0–1 while the delay is being measured. */
  transcriptProgress: number
  transcriptLineCount: number
  /** The transcript was scrolled away and there is a spoken line to go back to. */
  canFollowTranscript: boolean
}>()

const emit = defineEmits<{
  toggle: [checked: boolean]
  postProcess: []
  retryServer: []
  saveServer: []
  signInYanhe2: []
  viewTranscript: []
  followPlayback: []
  /** A server slide's play button: its place in `serverSlides`. */
  playServerSlide: [index: number]
}>()

const { t } = useI18n()
const collapsed = ref(false)
/** The WebVPN edition has the server's slides and transcript only. */
const extractionOffered = !__WEBVPN__

type View = 'extraction' | 'server' | 'transcript'
const pickedView = ref<View | null>(null)
// A new lecture (or a retry) asks again, and the default view comes back.
watch(
  () => props.serverState,
  (state) => {
    if (state === 'loading' || state === 'off' || state === 'signed_out') pickedView.value = null
  },
)
const view = computed<View>(() => {
  const base = extractionOffered ? 'extraction' : 'server'
  if (props.enabled || props.serverState === 'off' || props.serverState === 'signed_out') return base
  if (pickedView.value === 'transcript' && !props.transcriptAvailable) return base
  if (pickedView.value) return pickedView.value
  const hasServerSlides = props.serverState === 'loading' || (props.serverState === 'ready' && props.serverSlides.length > 0)
  return hasServerSlides ? 'server' : base
})
const shownSlides = computed(() => {
  if (view.value === 'transcript') return []
  return view.value === 'server' ? props.serverSlides : props.slides
})
const shownPostStatus = computed(() => {
  if (view.value === 'transcript') return null
  return view.value === 'server' ? props.serverPostStatus : props.postStatus
})

function pickTranscript(): void {
  pickedView.value = 'transcript'
  emit('viewTranscript')
}

const transcriptPercent = computed(() => Math.round(props.transcriptProgress * 100))
const transcriptNote = computed(() => {
  switch (props.transcriptState) {
    case 'ready': return ''
    case 'empty': return t('playback.transcript.empty')
    case 'failed': return t('playback.transcript.failed')
    default: return t('playback.transcript.downloading')
  }
})

// Saving, then post-processing, then Saved for good (no other success message).
const serverButton = computed<'idle' | 'saving' | 'processing' | 'saved'>(() => {
  if (props.serverSaveState === 'saving') return 'saving'
  if (props.serverPostStatus?.state === 'running') return 'processing'
  return props.serverSaveState === 'saved' ? 'saved' : 'idle'
})
const serverButtonBusy = computed(() => serverButton.value === 'saving' || serverButton.value === 'processing')
const serverButtonLabel = computed(() => {
  switch (serverButton.value) {
    case 'saving': return t('playback.serverSaving')
    case 'processing': return t('playback.postProcessing')
    case 'saved': return t('playback.serverSaved')
    default: return t('playback.serverPostProcessAndSave')
  }
})

const serverNote = computed(() => {
  if (view.value !== 'server') return ''
  switch (props.serverState) {
    case 'loading': return t('playback.serverSlidesLoading')
    case 'failed': return t('playback.serverSlidesFailed')
    case 'not_found': return t('playback.serverSlidesNotFound')
    case 'ready': return props.serverSlides.length > 0 ? '' : t('playback.serverSlidesEmpty')
    default: return ''
  }
})

const toggleDisabled = computed(
  () => props.captureNotSupported || props.extractDisabled === true,
)

// Fully controlled: intercept the label click so the native checkbox never
// self-toggles. The parent may leave `enabled` false (first-run features
// prompt Cancel); Vue would then skip patching :checked and the slider would
// lie. ON chrome is the `.enabled` class, not input:checked.
const onToggleClick = () => {
  if (toggleDisabled.value) return
  emit('toggle', !props.enabled)
}

const phase1 = computed(() => {
  const status = shownPostStatus.value
  if (!status || !status.progress) return { state: 'idle', pct: 0, text: '' }
  const p1 = status.progress.phase1
  if (p1.skipped) return { state: 'skipped', pct: 0, text: t('playback.postProcessStatus.disabled') }
  if (status.progress.phase === 'phase1') {
    const pct = p1.total > 0 ? (p1.processed / p1.total) * 100 : 0
    return { state: 'active', pct, text: `${p1.processed}/${p1.total}` }
  }
  if (
    status.progress.phase === 'phase2' ||
    status.progress.phase === 'phase3' ||
    status.progress.phase === 'completed' ||
    status.state === 'done'
  ) {
    return { state: 'completed', pct: 100, text: p1.duplicatesRemoved > 0 ? `-${p1.duplicatesRemoved}` : '✓' }
  }
  return { state: 'idle', pct: 0, text: '' }
})

const phase2 = computed(() => {
  const status = shownPostStatus.value
  if (!status || !status.progress) return { state: 'idle', pct: 0, text: '' }
  const p2 = status.progress.phase2
  if (p2.skipped) return { state: 'skipped', pct: 0, text: t('playback.postProcessStatus.disabled') }
  if (status.progress.phase === 'phase2') {
    const pct = p2.total > 0 ? (p2.processed / p2.total) * 100 : 0
    return { state: 'active', pct, text: `${p2.processed}/${p2.total}` }
  }
  if (status.progress.phase === 'phase3' || status.progress.phase === 'completed' || status.state === 'done') {
    return { state: 'completed', pct: 100, text: p2.excludedRemoved > 0 ? `-${p2.excludedRemoved}` : '✓' }
  }
  return { state: 'idle', pct: 0, text: '' }
})

const phase3Skipped = computed(() => shownPostStatus.value?.progress?.phase3.skipped !== false)

const phase3 = computed(() => {
  const status = shownPostStatus.value
  if (!status || !status.progress) return { state: 'idle', pct: 0, text: '', retrying: false }
  const p3 = status.progress.phase3
  if (status.progress.phase === 'phase3') {
    const pct = p3.total > 0 ? (p3.processed / p3.total) * 100 : 0
    return { state: 'active', pct, text: `${p3.processed}/${p3.total}`, retrying: p3.retrying > 0 }
  }
  if (status.progress.phase === 'completed' || status.state === 'done') {
    const removed = p3.aiFiltered + p3.aiFilteredEdit
    return { state: 'completed', pct: 100, text: removed > 0 ? `-${removed}` : '✓', retrying: false }
  }
  return { state: 'idle', pct: 0, text: '', retrying: false }
})

const postLine = computed(() => {
  const status = shownPostStatus.value
  if (!status) return ''
  if (status.state === 'running') {
    const progress = status.progress
    if (progress?.phase === 'phase1') {
      return `${t('playback.postProcessStatus.phase1')} (${progress.phase1.processed}/${progress.phase1.total})`
    }
    if (progress?.phase === 'phase2') {
      return `${t('playback.postProcessStatus.phase2')} (${progress.phase2.processed}/${progress.phase2.total})`
    }
    if (progress?.phase === 'phase3') {
      return `${t('playback.postProcessStatus.phase3')} (${progress.phase3.processed}/${progress.phase3.total})`
    }
    return t('playback.postProcessing')
  }
  if (status.state === 'done') {
    let line = `${t('playback.postProcessStatus.completed')} · ${t('playback.postProcessStatus.duplicatesRemoved', { count: status.duplicatesRemoved })} · ${t('playback.postProcessStatus.excludedRemoved', { count: status.excludedRemoved })}`
    if (!phase3Skipped.value) {
      line += ` · ${t('playback.postProcessStatus.aiRemoved', { count: status.aiRemoved })}`
    }
    return line
  }
  return ''
})
</script>

<style scoped>
.slide-extraction-panel {
  margin-top: 0.75rem;
  padding: 1rem 1.25rem;
  border: 1px solid var(--border-color);
  border-radius: 0.75rem;
  background-color: var(--bg-surface);
  box-shadow: 0 4px 12px var(--shadow-sm);
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  transition: box-shadow 0.2s ease, border-color 0.2s ease;
}

.slide-extraction-panel:hover {
  box-shadow: 0 6px 16px var(--shadow-md);
  border-color: var(--border-strong);
}

.extraction-header {
  display: flex;
  align-items: center;
  gap: 0.75rem 1.25rem;
  flex-wrap: wrap;
}

.extraction-status {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem 0.75rem;
  min-width: 0;
}

.extraction-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-left: auto;
}

.extraction-toggle {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.625rem;
  cursor: pointer;
  user-select: none;
}

.extraction-toggle.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.extraction-toggle input {
  /* Stay in the tree for a11y (unlike display:none). ON chrome is driven by
     `.enabled` because the label's @click.prevent stops the native checkbox
     from toggling, so input:checked alone would stay visually off. */
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}

.toggle-slider {
  position: relative;
  width: 38px;
  height: 22px;
  border-radius: 11px;
  background-color: var(--bg-hover);
  border: 1px solid var(--border-color);
  transition: background-color 0.25s cubic-bezier(0.4, 0, 0.2, 1), border-color 0.25s ease;
  flex-shrink: 0;
}

.toggle-slider::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background-color: var(--text-secondary);
  transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1), background-color 0.25s ease;
}

.extraction-toggle.enabled .toggle-slider,
.extraction-toggle input:checked + .toggle-slider {
  background-color: var(--accent);
  border-color: var(--accent);
}

.extraction-toggle.enabled .toggle-slider::after,
.extraction-toggle input:checked + .toggle-slider::after {
  transform: translateX(16px);
  background-color: #ffffff;
}

.toggle-text {
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--text-primary);
  letter-spacing: -0.01em;
}

.slide-counter {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--text-secondary);
  font-size: 0.8125rem;
  padding: 0.25rem 0.625rem;
  border-radius: 6.25rem;
  background-color: var(--bg-hover);
  border: 1px solid var(--border-color);
  transition: all 0.2s ease;
}

.slide-counter.active {
  border-color: rgba(6, 95, 212, 0.15);
  background-color: var(--focus-ring);
  color: var(--link-color);
}

.counter-icon {
  flex-shrink: 0;
}

.count-num {
  font-size: 0.875rem;
  font-variant-numeric: tabular-nums;
}

.counter-status-pill {
  font-size: 0.6875rem;
  font-weight: 600;
  color: var(--accent);
  margin-left: 0.25rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.verification-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: var(--warning, #ed6c02);
  box-shadow: 0 0 6px var(--warning);
  animation: verification-pulse 1.2s ease-in-out infinite;
}

@keyframes verification-pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.2); opacity: 0.4; }
}

.btn-postprocess {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  font-weight: 600;
  border-radius: 6.25rem; /* Pill shape */
  padding: 0.375rem 0.875rem;
  box-shadow: 0 2px 4px var(--shadow-sm);
  transition: all 0.2s ease;
}

.btn-postprocess:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: 0 4px 8px var(--shadow-md);
}

.btn-postprocess.is-processing {
  opacity: 0.8;
}

.btn-icon {
  flex-shrink: 0;
}

.processing-spinner {
  width: 12px;
  height: 12px;
  border: 2px solid currentColor;
  border-top-color: transparent;
  border-radius: 50%;
  animation: processing-spin 0.8s linear infinite;
  flex-shrink: 0;
}

@keyframes processing-spin {
  to { transform: rotate(360deg); }
}

/* The desktop Search page's segmented control. */
.mode-switch {
  display: flex;
  align-items: center;
  padding: 2px;
  border-radius: 8px;
  background: var(--bg-page-alt);
  border: 1px solid var(--border-color);
}

.mode-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 12px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;
}

.mode-pill:disabled {
  opacity: 0.5;
  cursor: default;
}

.mode-pill:hover:not(:disabled) {
  color: var(--text-primary);
}

.mode-pill.active {
  background: var(--bg-surface);
  border-color: var(--border-strong);
  color: var(--text-primary);
  box-shadow: 0 1px 2px var(--shadow-sm);
}

.server-signin-btn {
  gap: 0.375rem;
  font-weight: 600;
}

.server-status {
  min-width: 0;
}

.server-status .counter-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.server-status.is-failed {
  color: var(--danger);
  background-color: var(--danger-bg);
  border-color: var(--danger-border);
}

.collapse-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 50%;
  background: var(--bg-hover);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.2s ease;
}

.collapse-btn:hover {
  background-color: var(--border-color);
  color: var(--text-primary);
}

.collapse-btn svg {
  transition: transform 0.2s ease;
}

.collapse-btn.collapsed svg {
  transform: rotate(-90deg);
}

.post-process-dashboard {
  padding: 0.75rem 1rem;
  border-radius: 0.5rem;
  background-color: var(--bg-subtle);
  border: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.dashboard-progress {
  display: flex;
  gap: 1rem;
}

.progress-phase {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.phase-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.6875rem;
}

.phase-name {
  color: var(--text-secondary);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.phase-val {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: var(--text-muted);
}

.progress-phase.active .phase-name {
  color: var(--accent-deep);
}

.progress-phase.active .phase-val {
  color: var(--accent-deep);
}

.progress-phase.completed .phase-name {
  color: var(--success);
}

.progress-phase.completed .phase-val {
  color: var(--success);
}

.phase-bar-track {
  height: 4px;
  background-color: var(--border-color);
  border-radius: 2px;
  overflow: hidden;
}

.phase-bar-fill {
  height: 100%;
  border-radius: 2px;
  background-color: var(--border-strong);
  transition: width 0.3s ease;
}

.progress-phase.active .phase-bar-fill {
  background-color: var(--accent-deep);
  animation: active-pulse 1.5s ease-in-out infinite;
}

.progress-phase.completed .phase-bar-fill {
  background-color: var(--success);
}

@keyframes active-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.6; }
}

.dashboard-summary {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--success);
}

.dashboard-summary.error {
  color: var(--danger);
}

.dashboard-summary.warning {
  color: var(--warning);
  font-size: 0.75rem;
}

.progress-phase.active .phase-bar-fill.retrying {
  background-color: var(--warning);
}

.status-icon {
  flex-shrink: 0;
}

.capture-unsupported {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0;
  padding: 0.625rem 0.875rem;
  border-radius: 0.5rem;
  background-color: var(--danger-bg);
  border: 1px solid var(--danger-border);
  color: var(--danger);
  font-size: 0.8125rem;
  font-weight: 500;
}

.capture-unsupported svg {
  flex-shrink: 0;
}

.gallery-wrapper {
  overflow: hidden;
  border-top: 1px dashed var(--border-color);
}

@media (max-width: 640px) {
  .slide-extraction-panel {
    padding: 0.875rem 1rem;
  }

  /* One row of chrome, one row of buttons and the view switch. */
  .extraction-actions {
    margin-left: 0;
    width: 100%;
    flex-wrap: wrap;
  }

  /* Toggle on the left, counter pushed to the right edge, so the chrome row
     reads as one line instead of two words adrift in the middle. */
  .extraction-status {
    width: 100%;
    justify-content: space-between;
  }

  /* Buttons share the row while they fit, then wrap to a line each rather
     than shrinking their labels to nothing. The basis leaves room for the
     chevron at the end — at 10rem it was pushed onto a line of its own. */
  /* Three views do not fit beside a button: the switch takes its own row. */
  .extraction-actions .mode-switch {
    flex: 1 1 calc(100% - 2.5rem);
  }

  .extraction-actions .mode-pill {
    flex: 1 1 0;
    justify-content: center;
    min-width: 0;
    padding: 4px 6px;
    white-space: normal;
    text-align: center;
  }

  .extraction-actions .btn {
    flex: 1 1 8rem;
    min-width: 0;
  }

  .extraction-actions .btn span:not(.processing-spinner) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Keep the collapse chevron a circle while the buttons beside it flex. */
  .collapse-btn {
    flex: 0 0 auto;
  }

  .dashboard-progress {
    flex-direction: column;
    gap: 0.625rem;
  }
}

/* Transitions */
.slide-fade-enter-active,
.slide-fade-leave-active {
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  max-height: 120px;
}

.slide-fade-enter-from,
.slide-fade-leave-to {
  opacity: 0;
  max-height: 0;
  transform: translateY(-8px);
}
</style>
