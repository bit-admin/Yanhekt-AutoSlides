// The Yanhe 2.0 transcript of the lecture under the Yanhekt player: captions
// over the video and the Server Transcript view.
//
// Nothing is downloaded until asked for, by the captions button or the Server
// Transcript switch. Then the transcript shows at once and its delay is
// measured behind it (`lib/captionSyncMeasure.ts`). Where the measurement
// gives no answer the transcript stays as Yanhe 2.0 sent it and the view
// offers to set the delay by hand. Both are kept per lecture
// (`lib/captionStore.ts`).

import { computed, onUnmounted, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import { decodeWithWebAudio, measureCaptionDelay } from '../../lib/captionSyncMeasure'
import { readCaptionRecord, writeCaptionRecord } from '../../lib/captionStore'
import { editionFetch } from "../../lib/webvpn/media"
import { getYanhe2Transcript } from '../../lib/yanhe2Api'
import { transcriptIndexAt, transcriptLineAt, type Yanhe2TranscriptLine } from '../../lib/yanhe2Transcript'

export type TranscriptState = 'idle' | 'downloading' | 'ready' | 'empty' | 'failed'
/**
 * - `synced`: measured.
 * - `unknown`: heard, no clear answer.
 * - `failed`: the audio could not be fetched.
 */
export type CaptionSyncState = 'idle' | 'measuring' | 'synced' | 'unknown' | 'failed'

/** As far as a delay may be set by hand, either way. */
export const MAX_MANUAL_DELAY = 600

export function useTranscript(opts: {
  /** The Yanhe 2.0 session this lecture is, once known. */
  lecture: MaybeRefOrGetter<{ courseId: string; subId: string; jwt: string } | null>
  /** The classroom mic AAC and the screen playlist, to measure against. */
  micUrl: MaybeRefOrGetter<string | null>
  playlistUrl: MaybeRefOrGetter<string | null>
  currentTime: MaybeRefOrGetter<number>
}) {
  const state = ref<TranscriptState>('idle')
  const lines = ref<Yanhe2TranscriptLine[]>([])
  const sync = ref<CaptionSyncState>('idle')
  const progress = ref(0)
  const measured = ref(0)
  const manual = ref(0)
  const captionsOn = ref(false)

  let generation = 0
  let abort: AbortController | null = null

  const available = computed(() => toValue(opts.lecture) !== null)

  function reset(): void {
    generation += 1
    abort?.abort()
    abort = null
    state.value = 'idle'
    lines.value = []
    sync.value = 'idle'
    progress.value = 0
    manual.value = 0
    captionsOn.value = false
  }
  watch(() => toValue(opts.lecture)?.subId ?? '', reset)
  onUnmounted(reset)

  function keep(subId: string): void {
    void writeCaptionRecord({
      subId,
      lines: lines.value,
      measured: sync.value === 'synced' ? measured.value : sync.value === 'unknown' ? null : undefined,
      manual: manual.value || undefined,
    })
  }

  async function measure(subId: string): Promise<void> {
    const mine = generation
    abort = new AbortController()
    sync.value = 'measuring'
    progress.value = 0
    const playlist = toValue(opts.playlistUrl)
    try {
      const outcome = await measureCaptionDelay(
        // The mic file is cross-origin and goes without credentials (the
        // default); the screen playlist is this site's own `/hls/`.
        { fetch: __WEBVPN__ ? editionFetch : (url, init) => fetch(url, init), decode: decodeWithWebAudio },
        {
          lines: lines.value,
          micUrl: toValue(opts.micUrl),
          // Whole, since the segments are resolved against it and `/hls/…` is no base.
          playlistUrl: playlist && new URL(playlist, window.location.href).href,
          signal: abort.signal,
          onProgress: (fraction) => {
            if (mine === generation) progress.value = fraction
          },
        },
      )
      if (mine !== generation) return
      if (outcome.kind === 'ok') measured.value = outcome.delay
      sync.value = outcome.kind === 'ok' ? 'synced' : outcome.kind
      // A failed fetch is not an answer: the next visit measures again.
      if (outcome.kind !== 'failed') keep(subId)
    } catch {
      // Aborted: the lecture changed.
    }
  }

  /** Download the transcript and measure it, once. Asked again after a failure. */
  async function request(): Promise<void> {
    const lecture = toValue(opts.lecture)
    if (!lecture || state.value === 'downloading') return
    if (state.value === 'ready') return
    const mine = generation
    state.value = 'downloading'
    const kept = await readCaptionRecord(lecture.subId)
    if (mine !== generation) return
    if (kept) {
      lines.value = kept.lines
      manual.value = kept.manual ?? 0
      if (typeof kept.measured === 'number') {
        measured.value = kept.measured
        sync.value = 'synced'
      } else if (kept.measured === null) {
        sync.value = 'unknown'
      }
    } else {
      const fetched = await getYanhe2Transcript(lecture.jwt, lecture.subId)
      if (mine !== generation) return
      if (fetched.kind !== 'ok') {
        state.value = 'failed'
        return
      }
      // Not kept when empty: a transcript appears some hours after class.
      if (fetched.data.length === 0) {
        state.value = 'empty'
        return
      }
      lines.value = fetched.data
    }
    state.value = 'ready'
    if (!kept) keep(lecture.subId)
    if (sync.value === 'idle') void measure(lecture.subId)
  }

  function retrySync(): void {
    const lecture = toValue(opts.lecture)
    if (lecture && sync.value === 'failed') void measure(lecture.subId)
  }

  /** The measurement gave no answer, so the delay is the user's to set. */
  const adjustable = computed(() => state.value === 'ready' && (sync.value === 'unknown' || sync.value === 'failed'))

  function setManualDelay(seconds: number): void {
    const lecture = toValue(opts.lecture)
    if (!lecture || !adjustable.value || !Number.isFinite(seconds)) return
    manual.value = Math.max(-MAX_MANUAL_DELAY, Math.min(MAX_MANUAL_DELAY, Math.round(seconds * 10) / 10)) || 0
    keep(lecture.subId)
  }

  /** Seconds each line is held back by; as sent until something better is known. */
  const delay = computed(() => (sync.value === 'synced' ? measured.value : adjustable.value ? manual.value : 0))
  /** False while the delay is still being measured: no row is marked yet. */
  const timed = computed(() => sync.value === 'synced' || adjustable.value)

  const currentIndex = computed(() =>
    timed.value ? transcriptIndexAt(lines.value, toValue(opts.currentTime) - delay.value) : -1,
  )
  /** The spoken line, '' between lines and while there is none to show. */
  const caption = computed(() => {
    if (!captionsOn.value || !timed.value) return ''
    return transcriptLineAt(lines.value, toValue(opts.currentTime) - delay.value)?.text ?? ''
  })

  function toggleCaptions(): void {
    captionsOn.value = !captionsOn.value
    if (captionsOn.value) void request()
  }

  return {
    available,
    state,
    lines,
    sync,
    progress,
    delay,
    adjustable,
    currentIndex,
    captionsOn,
    caption,
    request,
    retrySync,
    setManualDelay,
    toggleCaptions,
  }
}

export type UseTranscriptReturn = ReturnType<typeof useTranscript>
