// Keeping a recorded stream moving while it plays faster than it downloads.
//
// Two problems show up at high playback rates, and both end in the same
// symptom: a buffering ring that only clears when the user drags the progress
// bar.
//
//  1. hls.js sizes its buffer in media seconds. Its recorded defaults are
//     tuned for 1x, so at 16x they cover a couple of real seconds — less than
//     one segment fetch — and playback lives at the frontier.
//  2. When the media element does get wedged (a decoder stall inside the
//     buffered range, or a fragment fetch that never answers), hls.js reports
//     `bufferStalledError` as a *non-fatal* error and does not fix it. A seek
//     is what unwedges it: hls.js aborts the current load and restarts from
//     the playhead.
//
// This watchdog polls the elements once a second. It re-targets each recorded
// HLS instance for the element's current playback rate, and when an element
// that should be playing has not moved for a few seconds it performs the same
// recovery a manual seek would — restart loading when there is no data ahead,
// nudge the playhead when the data is there but the pipeline stopped, and fall
// back to hls.js's media-error recovery if that keeps failing.
//
// Deliberately does nothing while paused, seeking, near the end, or while the
// player is loading, retrying or showing an error: normal buffering must stay
// the player's to manage. A starved stream at 1× or slower gets a longer grace period, because that is usually a
// slow download rather than a wedged player.

import type Hls from 'hls.js'
import { applyRecordedBufferForRate } from './hlsConfig'
import { createLogger } from '@shared/utils/logger'

const log = createLogger('PlaybackWatchdog')

/** A poll interval and the wall-clock time without progress that counts as a stall. */
export const WATCHDOG_INTERVAL_MS = 1000
export const STALL_RECOVERY_MS = 4000
/** Space between two recovery actions for the same element. */
export const RECOVERY_COOLDOWN_MS = 6000
/**
 * A starved element at 1× or slower is usually a slow download, so it gets a
 * longer grace period before the loader is restarted. Twelve seconds without
 * a byte still means the connection cannot sustain even 1×, and by then hls.js
 * has had its own fragment timeout and retries.
 */
export const SLOW_RATE_STALL_MS = 12000
/** Media-time movement that counts as playing, per poll. */
const PROGRESS_EPSILON_S = 0.25
/** Below this much buffered media ahead, restart loading instead of nudging. */
const FORWARD_BUFFER_EPSILON_S = 0.5
/** Within this much of the duration the element is finishing, not stalled. */
const END_OF_MEDIA_S = 0.5
/** Recovery actions before escalating from a nudge to `recoverMediaError()`. */
const RECOVER_MEDIA_AFTER = 3

export interface PlaybackWatchdogTarget {
  /** The media element playing this stream, if it is mounted. */
  element: () => HTMLMediaElement | null
  /** The hls.js instance driving that element, for recorded streams. */
  hls: () => Hls | null
}

export interface PlaybackWatchdogOptions {
  targets: PlaybackWatchdogTarget[]
  /** Recorded streams re-target their buffer when the playback rate changes. */
  rateBuffering?: () => boolean
  /** False while the page is loading, showing an error, or already recovering. */
  enabled?: () => boolean
  /** Injectable clock for tests. */
  now?: () => number
  intervalMs?: number
  stallMs?: number
  cooldownMs?: number
}

export interface PlaybackWatchdogHandle {
  start: () => void
  stop: () => void
  /** One poll. Exposed for tests; the interval calls it in production. */
  poll: () => void
}

interface TargetState {
  element: HTMLMediaElement | null
  lastTime: number
  lastProgressAt: number
  lastActionAt: number
  attempts: number
  /** The instance and rate the buffer was last sized for; a stream switch makes a new instance. */
  appliedHls: Hls | null
  appliedRate: number | null
}

const freshState = (now: number): TargetState => ({
  element: null,
  lastTime: 0,
  lastProgressAt: now,
  // No recovery yet — the first one is not held back by the cooldown.
  lastActionAt: Number.NEGATIVE_INFINITY,
  attempts: 0,
  appliedHls: null,
  appliedRate: null,
})

/** Seconds of media buffered ahead of the playhead; 0 when the playhead is in a hole. */
export function forwardBufferAhead(element: HTMLMediaElement): number {
  let ahead = 0
  try {
    const { buffered } = element
    const time = element.currentTime
    for (let i = 0; i < buffered.length; i++) {
      const start = buffered.start(i)
      const end = buffered.end(i)
      if (time >= start && time <= end) {
        ahead = Math.max(ahead, end - time)
      }
    }
  } catch {
    // A detached element can throw while its source is being replaced.
  }
  return ahead
}

/**
 * The recovery a manual seek performs, split by what the element is waiting
 * for. With no data ahead, restarting the loader aborts a wedged fragment
 * fetch the way a seek does. With data ahead, the element itself is stuck, so
 * a tiny forward nudge wakes the decoder. Either way, ask it to play again.
 */
function recover(element: HTMLMediaElement, hls: Hls | null, attempt: number, ahead: number): void {
  if (attempt >= RECOVER_MEDIA_AFTER && hls) {
    // Last resort: reset the MediaSource and re-buffer from where we are.
    log.warn(`Playback still stalled at ${element.currentTime.toFixed(1)}s; resetting media (attempt ${attempt})`)
    try {
      hls.recoverMediaError()
    } catch (error) {
      log.error('Media reset failed during stall recovery:', error)
    }
    setTimeout(() => {
      void element.play().catch(() => { /* the element may be detaching */ })
    }, 500)
    return
  }

  if (ahead < FORWARD_BUFFER_EPSILON_S && hls) {
    log.debug(`Playback starved at ${element.currentTime.toFixed(1)}s; restarting load (attempt ${attempt})`)
    try {
      hls.startLoad(element.currentTime)
    } catch (error) {
      log.error('Restarting load failed during stall recovery:', error)
    }
  } else {
    log.debug(`Playback wedged at ${element.currentTime.toFixed(1)}s with ${ahead.toFixed(1)}s buffered; nudging (attempt ${attempt})`)
    try {
      // Same tiny jump hls.js uses to clear a buffer hole; wakes a decoder
      // that stopped rendering although the data is there.
      element.currentTime = element.currentTime + 0.1
    } catch (error) {
      log.error('Nudging the playhead failed during stall recovery:', error)
    }
  }
  void element.play().catch(() => { /* already playing, or detaching */ })
}

export function createPlaybackWatchdog(options: PlaybackWatchdogOptions): PlaybackWatchdogHandle {
  const {
    targets,
    rateBuffering = () => false,
    enabled = () => true,
    now = () => performance.now(),
    intervalMs = WATCHDOG_INTERVAL_MS,
    stallMs = STALL_RECOVERY_MS,
    cooldownMs = RECOVERY_COOLDOWN_MS,
  } = options

  const states: TargetState[] = targets.map(() => freshState(now()))
  let timer: ReturnType<typeof setInterval> | null = null

  const poll = (): void => {
    const timestamp = now()
    for (let i = 0; i < targets.length; i++) {
      const element = targets[i].element()
      let state = states[i]

      if (!element) {
        states[i] = freshState(timestamp)
        continue
      }
      if (state.element !== element) {
        state = states[i] = freshState(timestamp)
        state.element = element
        state.lastTime = element.currentTime
      }

      // Read the element, not the reactive rate: task mode writes the rate
      // straight onto the element. A stream switch builds a new hls.js
      // instance at the same rate, so the instance is tracked too.
      const rate = element.playbackRate
      if (rateBuffering()) {
        const hls = targets[i].hls()
        if (hls && (hls !== state.appliedHls || rate !== state.appliedRate)) {
          applyRecordedBufferForRate(hls, rate)
          state.appliedHls = hls
          state.appliedRate = rate
        }
      }

      const nearEnd = Number.isFinite(element.duration) && element.currentTime >= element.duration - END_OF_MEDIA_S
      if (!enabled() || element.paused || element.ended || element.seeking || nearEnd) {
        state.lastTime = element.currentTime
        state.lastProgressAt = timestamp
        continue
      }

      const progressed = Math.abs(element.currentTime - state.lastTime) > PROGRESS_EPSILON_S
      state.lastTime = element.currentTime

      // No readyState gate: the pipeline has been seen stopping with 10–85 s
      // buffered ahead, where the element can still report enough data. An
      // unpaused, unseeking element that has not moved for the stall window is
      // wedged whatever its readyState says.
      if (progressed) {
        state.lastProgressAt = timestamp
        state.attempts = 0
        continue
      }

      // A starved element at 1× or slower is usually just a slow download, so
      // give it a longer grace period before restarting its loader.
      const ahead = forwardBufferAhead(element)
      const requiredStall = rate <= 1 && ahead < FORWARD_BUFFER_EPSILON_S
        ? SLOW_RATE_STALL_MS
        : stallMs
      if (timestamp - state.lastProgressAt < requiredStall) continue
      if (timestamp - state.lastActionAt < cooldownMs) continue

      state.lastActionAt = timestamp
      state.attempts += 1
      recover(element, targets[i].hls(), state.attempts, ahead)
      // Give the recovery a full stall window to show an effect before acting again.
      state.lastProgressAt = timestamp
    }
  }

  return {
    poll,
    start(): void {
      if (timer) return
      timer = setInterval(poll, intervalMs)
    },
    stop(): void {
      if (timer) {
        clearInterval(timer)
        timer = null
      }
    },
  }
}
