import { ref, shallowRef, computed, nextTick, watch, type Ref, type ShallowRef, type ComputedRef } from 'vue'
import type { ConnectionMode, MuteMode } from '@common/types'
import Hls, { Events, ErrorDetails } from 'hls.js'
import type { LiveStream } from '@common/apiTypes'
import { tokenManager } from '@shared/services/authService'
import { createMediaSyncLoop, syncFollower } from './mediaSync'
import { useMicAudioCheck } from './useMicAudioCheck'
import { ApiClient } from '@shared/services/apiClient'
import { createWatchProgressSync } from '@shared/services/watchProgressService'
import type { SlideExtractionHandle } from '@shared/processing'
import { attachEmptyRecordingGuard, createFatalErrorReporter, createSingleStreamHlsErrorHandler } from './useVideoErrorRecovery'
import { useDualStreamPlayer } from './useDualStreamPlayer'
import { pickPlayableStream, type StreamFailureReason, type StreamFallbackNotice } from './streamFallback'
import { applyPlaybackRate, applyMute } from './singleStreamPlayback'
import { getHlsConfig } from './hlsConfig'
import { createPlaybackWatchdog } from './playbackWatchdog'
import { isMutedByAudioMode } from './audioMode'
import { configStore } from '@shared/services/configStore'
import { i18n } from '@shared/i18n'
import { overrides } from '@shared/overrideRegistry'
import { createLogger } from '@shared/utils/logger';
import type { CourseRef } from '@common/apiTypes'
const log = createLogger('VideoPlayer');

const apiClient = new ApiClient()

export const DUAL_STREAM_KEY = '__dual__'
/**
 * Which element supplies the audible track.
 *
 * `mic` is Yanhekt's classroom microphone stem — a separate <audio> element
 * synced to the video, not one of the video's own tracks. It is only offered
 * when the lecture actually has one.
 */
export type DualAudioSource = 'screen' | 'camera' | 'mic'

// Types for video player
export interface VideoStream {
  type: 'camera' | 'screen' | 'room'
  name: string
  url: string
  original_url: string
}

export interface PlaybackData {
  session_id?: string
  stream_id?: string
  video_id?: string
  title: string
  duration?: string
  streams: { [key: string]: VideoStream }
  /** Proxied mic track, when present. Kept out of `streams` — it is not a video. */
  audioUrl?: string
}

// Session input type matching the video proxy service
export interface SessionInput {
  session_id?: string;
  video_id?: string;
  title: string;
  duration?: string | number;
  main_url?: string;
  vga_url?: string;
}

export interface UseVideoPlayerOptions {
  mode: 'live' | 'recorded'
  streamId?: string
  /** Live mode: the stream to play, read when playback loads. */
  liveStream?: () => LiveStream | null
  session: Ref<SessionInput | null>
  slideExtractorInstance: Ref<SlideExtractionHandle | null>
  onTaskError?: (message: string) => void
  /**
   * Whether this player may honor and report Yanhekt's saved watch position.
   * A closure because only the caller knows whether its tab is a manual watch
   * tab (task tabs must always start from 0) — see PlaybackPage.
   */
  resumeProgressEnabled?: () => boolean
  /**
   * The recorded session's course, term included when known
   * (docs/yanhekt-requests.md §4): an earlier term's session resumes and
   * finds its mic through its course's list, without a refused request.
   */
  course?: () => CourseRef | undefined
  /**
   * Whether a stream that cannot be played may be swapped for another. False
   * while a task runs: it needs the screen, and the camera in its place would
   * finish the task with no slides.
   */
  canFallBack?: () => boolean
}

export interface UseVideoPlayerReturn {
  // State
  loading: Ref<boolean>
  error: Ref<string | null>
  playbackData: Ref<PlaybackData | null>
  selectedStream: Ref<string>
  isPlaying: Ref<boolean>
  videoPlayer: Ref<HTMLVideoElement | null>
  cameraVideoPlayer: Ref<HTMLVideoElement | null>
  screenVideoPlayer: Ref<HTMLVideoElement | null>
  hls: ShallowRef<Hls | null>
  currentPlaybackRate: Ref<number>
  connectionMode: Ref<ConnectionMode>
  muteMode: ComputedRef<MuteMode>
  isVideoMuted: Ref<boolean>
  isRetrying: Ref<boolean>
  retryMessage: Ref<string>
  maxVideoErrorRetries: Ref<number>
  videoProxyClientId: Ref<string | null>
  dualAudioSource: Ref<DualAudioSource>
  dualVolume: Ref<number>
  dualCurrentTime: Ref<number>
  dualDuration: Ref<number>

  // Computed
  shouldVideoMute: ComputedRef<boolean>
  isScreenRecordingSelected: ComputedRef<boolean>
  /** Streams of this lecture that turned out to hold no video (server-side). */
  emptyStreamTypes: Ref<VideoStream['type'][]>
  /** The empty streams among the ones on screen right now. */
  visibleEmptyStreamTypes: ComputedRef<VideoStream['type'][]>
  /** Set after the player moved on from a stream it could not play. */
  fallbackNotice: Ref<StreamFallbackNotice | null>
  isDualStreamSelected: ComputedRef<boolean>
  hasDualStreams: ComputedRef<boolean>
  currentStreamData: ComputedRef<VideoStream | null>
  cameraStreamData: ComputedRef<VideoStream | null>
  screenStreamData: ComputedRef<VideoStream | null>
  dualCanSeek: ComputedRef<boolean>
  showSpeedWarning: ComputedRef<boolean>

  // Error tracking state (read-only; the rest of the error vars are internal)
  readonly lastPlaybackPosition: number

  // Methods
  loadVideoStreams: () => Promise<void>
  loadVideoSource: () => Promise<void>
  loadVideoSourceWithPosition: (seekToTime?: number, shouldAutoPlay?: boolean) => Promise<void>
  loadDualVideoSources: (seekToTime?: number, shouldAutoPlay?: boolean) => Promise<void>
  switchStream: () => Promise<void>
  retryLoad: () => void
  changePlaybackRate: () => void
  toggleDualPlayback: () => Promise<void>
  playDualStreams: () => Promise<void>
  pauseDualStreams: () => void
  seekDualStreams: (time: number) => void
  setDualAudioSource: (source: DualAudioSource) => void
  setDualVolume: (value: number) => void
  applyDualAudioState: () => void
  cleanup: () => void
  getHlsConfig: (mode: 'live' | 'recorded') => object
  createSerializableCopy: (obj: any) => any

  // Event handlers
  onVideoError: (event: Event) => Promise<void>
  onCanPlay: () => void
  onEnded: () => Promise<void>
  preventUnmute: (event: Event) => void
  onDualTimeUpdate: () => void
  onDualPlayStateChanged: () => void
  onDualEnded: () => Promise<void>
  preventDualUnmute: (event: Event) => void

  // Utility
  resetErrorCounters: () => void
  initConfig: () => Promise<void>
  registerClient: () => Promise<void>
  unregisterClient: () => Promise<void>
}

export function useVideoPlayer(options: UseVideoPlayerOptions) {
  const { mode, streamId, session, slideExtractorInstance, onTaskError } = options

  // Reactive state
  const loading = ref(true)
  const error = ref<string | null>(null)
  const playbackData = ref<PlaybackData | null>(null)
  const selectedStream = ref<string>('')
  const isPlaying = ref(false)
  const videoPlayer = ref<HTMLVideoElement | null>(null)
  const cameraVideoPlayer = ref<HTMLVideoElement | null>(null)
  const screenVideoPlayer = ref<HTMLVideoElement | null>(null)
  const micAudioPlayer = ref<HTMLAudioElement | null>(null)
  const hls = shallowRef<Hls | null>(null)
  const currentPlaybackRate = ref(1)
  const connectionMode = ref<ConnectionMode>('external')
  // Live, not read once: an open tab follows a change to Audio Mode.
  const muteMode = computed<MuteMode>(() => configStore.muteMode || 'normal')
  const isVideoMuted = ref(false)
  const videoProxyClientId = ref<string | null>(null)
  const isRetrying = ref(false)
  const retryMessage = ref('')
  const maxVideoErrorRetries = ref(5)

  // Error tracking state (non-reactive for performance)
  let videoErrorRetryCount = 0
  let lastPlaybackPosition = 0
  let wasPlayingBeforeError = false
  let lastPlaybackRateBeforeError = 1
  let consecutiveErrorsAtSamePosition = 0
  let lastErrorPosition = -1
  let isHlsRecovering = false

  // Computed properties
  const shouldVideoMute = computed(() => isMutedByAudioMode(muteMode.value, mode))

  const isScreenRecordingSelected = computed(() => {
    if (!playbackData.value || !selectedStream.value) return false
    if (selectedStream.value === DUAL_STREAM_KEY) return false
    const currentStream = playbackData.value.streams[selectedStream.value]
    return currentStream?.type === 'screen'
  })

  const cameraStreamData = computed(() => {
    if (!playbackData.value) return null
    return Object.values(playbackData.value.streams).find(stream => stream.type === 'camera') || null
  })

  const screenStreamData = computed(() => {
    if (!playbackData.value) return null
    return Object.values(playbackData.value.streams).find(stream => stream.type === 'screen') || null
  })

  /**
   * Proxied mic track for this lecture, or null when it has none.
   *
   * Read off a sibling field rather than `streams` on purpose — see the
   * VideoPlaybackUrls comment in videoProxyService.
   */
  const micAudioUrl = computed(() => playbackData.value?.audioUrl || null)

  /**
   * Whether the mic option should be offered at all. With the "check before
   * offering" setting this turns true only once the track has been listened
   * to, a moment after the lecture opens — see useMicAudioCheck.
   */
  const hasMicAudio = useMicAudioCheck(micAudioUrl).available

  const hasDualStreams = computed(() => {
    return Boolean(cameraStreamData.value && screenStreamData.value)
  })

  const isDualStreamSelected = computed(() => {
    return selectedStream.value === DUAL_STREAM_KEY && hasDualStreams.value
  })

  const currentStreamData = computed(() => {
    if (!playbackData.value || !selectedStream.value) return null
    if (selectedStream.value === DUAL_STREAM_KEY) return null
    return playbackData.value.streams[selectedStream.value]
  })

  // A stream Yanhekt serves with HTTP 200 but no video (a failed transcode).
  // Nothing errors, so this is the only signal the page and task queue get.
  const emptyStreamTypes = ref<VideoStream['type'][]>([])
  const markEmptyStream = (type: VideoStream['type'] | undefined) => {
    if (type && !emptyStreamTypes.value.includes(type)) {
      emptyStreamTypes.value = [...emptyStreamTypes.value, type]
    }
  }
  // Streams that failed since the last load, and why. A fallback skips them.
  const failedStreams = new Map<VideoStream['type'], StreamFailureReason>()
  const fallbackNotice = ref<StreamFallbackNotice | null>(null)

  /**
   * The stream of `type` cannot be played (not on the server, no video in it,
   * or it broke). Move on to the next stream in the default order and return
   * true, or return false and let the caller report the error. Never during a
   * task, never in demo mode.
   */
  const fallBackFrom = (type: VideoStream['type'], reason: StreamFailureReason, message: string): boolean => {
    failedStreams.set(type, reason)
    const streams = playbackData.value?.streams
    if (!streams || overrides.playbackDemo || options.canFallBack?.() === false) return false
    const offered = Object.values(streams)
      .filter((stream) => configStore.developerMode || stream.type !== 'room')
      .map((stream) => stream.type)
    const next = pickPlayableStream(offered, failedStreams.keys())
    const key = next ? Object.keys(streams).find((k) => streams[k].type === next) : undefined
    if (!next || !key) {
      fallbackNotice.value = null
      return false
    }
    log.warn(`${type} stream failed (${message}); switching to ${next}`)
    isHlsRecovering = false
    isRetrying.value = false
    retryMessage.value = ''
    fallbackNotice.value = { from: type, to: next, reason }
    selectedStream.value = key
    void switchStreamNow()
    return true
  }

  const onEmptyStream = (type: VideoStream['type'] | undefined) => {
    markEmptyStream(type)
    if (type) fallBackFrom(type, 'empty', 'no playable duration')
  }

  const visibleEmptyStreamTypes = computed(() => {
    if (isDualStreamSelected.value) return emptyStreamTypes.value
    const type = currentStreamData.value?.type
    return type && emptyStreamTypes.value.includes(type) ? [type] : []
  })

  // High-speed playback outruns the public route, not the intranet one. In
  // Auto mode the route in use is main's to say, so it is asked for in initConfig.
  const intranetActive = ref(false)
  const showSpeedWarning = computed(() => {
    return !intranetActive.value && currentPlaybackRate.value > 2
  })

  const getCurrentPlaybackTime = () => {
    if (videoPlayer.value) return videoPlayer.value.currentTime

    const masterVideo = dual.getDualMasterVideo()
    if (masterVideo) return masterVideo.currentTime

    return dual.dualCurrentTime.value
  }

  const isAnyVideoPlaying = () => {
    if (videoPlayer.value) return !videoPlayer.value.paused

    const masterVideo = dual.getDualMasterVideo()
    return Boolean(masterVideo && !masterVideo.paused)
  }

  /**
   * Yanhekt's own watch position for this recorded session. Disabled unless the
   * caller opted in (watch tabs only), so task tabs never resume or report.
   * Both helpers above already cover single *and* dual playback.
   */
  const progressSync = createWatchProgressSync({
    sessionId: () => (mode === 'recorded' ? session.value?.session_id : undefined),
    course: () => options.course?.(),
    duration: () => Number(session.value?.duration) || undefined,
    enabled: () => options.resumeProgressEnabled?.() === true,
    getCurrentTime: getCurrentPlaybackTime,
    isPlaying: isAnyVideoPlaying,
  })

  // Resolved once per open. A cold open calls loadVideoSource up to three times
  // — loadVideoStreams plus PlaybackPage's element and stream-data watchers —
  // and each call tears the previous HLS instance down, so this must survive
  // until it has actually stuck: clearing it on the first parsed manifest left
  // the *surviving* load starting at 0. It is dropped once the playhead has
  // genuinely moved past it (the user seeking, or a stream switch re-loading
  // mid-lecture), so a later load never yanks anyone back here.
  let pendingResumeSeconds: number | null = null

  const resumeStartPosition = (): number | undefined => {
    if (pendingResumeSeconds === null) return undefined
    if (getCurrentPlaybackTime() > pendingResumeSeconds + 2) {
      pendingResumeSeconds = null
      return undefined
    }
    return pendingResumeSeconds
  }

  // Helper function to create a serializable copy of an object and fix URL escaping
  const createSerializableCopy = (obj: any): any => {
    const copy = JSON.parse(JSON.stringify(obj))

    const fixUrls = (item: any): any => {
      if (typeof item === 'string' && item.includes('\\/\\/')) {
        return item.replace(/\\\//g, '/')
      }
      if (typeof item === 'object' && item !== null) {
        for (const key in item) {
          item[key] = fixUrls(item[key])
        }
      }
      return item
    }

    return fixUrls(copy)
  }

  const handleTaskError = (message: string) => {
    if (onTaskError) {
      onTaskError(message)
    }
  }

  // ── Single-stream mic audio ────────────────────────────────────────────────
  // Dual mode routes audio inside useDualStreamPlayer; single mode has no such
  // subsystem (and, before the mic track, no sync loop at all), so it lives here.

  /** In single-stream mode the choice is between the stream's own audio and the mic. */
  const singleAudioSource = ref<'video' | 'mic'>('video')
  /** Last volume applied by the UI slider, so routing changes can re-apply it. */
  const singleVolumeLevel = ref(1)

  /**
   * Suppress the mic while slide extraction is running.
   *
   * Task mode plays at up to 16x, where a rate-shifted speech track is noise,
   * and `muteMode: 'mute_recorded'` already silences playback in that flow —
   * so an attached element would decode ~100MB for nothing.
   */
  const micAudioUsable = computed(() =>
    hasMicAudio.value && !slideExtractorInstance.value && !shouldVideoMute.value,
  )

  /**
   * Route the audible track in single-stream mode. Uses the same
   * `muted = false` + `volume = 0` convention as everywhere else in the player,
   * so preventUnmute's re-assertions stay consistent.
   */
  const applySingleAudioState = (volume?: number) => {
    if (volume !== undefined) {
      singleVolumeLevel.value = Math.min(1, Math.max(0, volume))
    }
    const level = shouldVideoMute.value ? 0 : singleVolumeLevel.value
    const video = videoPlayer.value
    const micAudio = micAudioPlayer.value
    const useMic = singleAudioSource.value === 'mic' && micAudioUsable.value

    if (video) {
      video.volume = useMic ? 0 : level
      video.muted = false
    }
    if (micAudio) {
      micAudio.volume = useMic ? level : 0
      micAudio.muted = false
    }
  }

  const syncSingleMic = () => {
    const video = videoPlayer.value
    const micAudio = micAudioPlayer.value
    if (!video || !micAudio) return
    if (video.readyState < 2) {
      if (!micAudio.paused) micAudio.pause()
      return
    }
    micAudio.playbackRate = video.playbackRate
    syncFollower(video, micAudio)
    applySingleAudioState()
  }

  const singleSyncLoop = createMediaSyncLoop(syncSingleMic)

  const attachSingleMicAudio = (seekToTime?: number) => {
    const micAudio = micAudioPlayer.value
    const url = micAudioUrl.value
    if (!micAudio || !url || !micAudioUsable.value) return

    if (micAudio.src !== url) {
      micAudio.src = url
      micAudio.preload = 'auto'
    }
    if (seekToTime !== undefined && Number.isFinite(seekToTime)) {
      micAudio.currentTime = seekToTime
    }
    applySingleAudioState()
    singleSyncLoop.start()
    syncSingleMic()
  }

  const detachSingleMicAudio = () => {
    singleSyncLoop.stop()
    const micAudio = micAudioPlayer.value
    if (!micAudio) return
    micAudio.pause()
    micAudio.removeAttribute('src')
    micAudio.load()
  }

  const setSingleAudioSource = (source: 'video' | 'mic') => {
    micDefaultPending = false
    singleAudioSource.value = source
    if (source === 'mic') {
      attachSingleMicAudio(videoPlayer.value?.currentTime)
    } else {
      detachSingleMicAudio()
    }
    applySingleAudioState()
  }

  // "Mic audio by default", for a track whose check finished after the lecture
  // opened. Once per open, and never over a choice the user already made.
  let micDefaultPending = false
  watch(hasMicAudio, async (available) => {
    if (!available) {
      // The option just went away (the check was turned on and found the
      // track dead): do not leave the player on a source it no longer lists.
      if (singleAudioSource.value === 'mic') setSingleAudioSource('video')
      if (dual.dualAudioSource.value === 'mic') dual.setDualAudioSource('screen')
      return
    }
    if (!micDefaultPending) return
    micDefaultPending = false
    if (!micAudioUsable.value) return
    // The <audio> element mounts with the option.
    await nextTick()
    if (isDualStreamSelected.value) {
      singleAudioSource.value = 'mic'
      dual.setDualAudioSource('mic')
    } else {
      dual.setDualAudioSource('mic')
      setSingleAudioSource('mic')
    }
  })

  const cleanupSingleVideoSource = () => {
    if (hls.value) {
      hls.value.destroy()
      hls.value = null
    }
    detachSingleMicAudio()
  }

  // Dual-stream (camera + screen) subsystem. onEnded is wrapped so this can be
  // constructed before onEnded is declared below (it is only invoked at runtime).
  const dual = useDualStreamPlayer({
    mode,
    cameraVideoPlayer,
    screenVideoPlayer,
    micAudioPlayer,
    micAudioUrl,
    currentPlaybackRate,
    shouldVideoMute,
    isVideoMuted,
    isPlaying,
    isDualStreamSelected,
    cameraStreamData,
    screenStreamData,
    error,
    getHlsConfig,
    handleTaskError,
    onEmptyStream,
    onStreamFailed: fallBackFrom,
    cleanupSingleVideoSource,
    onEnded: () => onEnded()
  })

  // High-speed playback supervisor: sizes each recorded HLS buffer for the
  // element's rate, and recovers from a stall the way a manual seek would.
  // Covers single-stream and both halves of dual-stream playback.
  const playbackWatchdog = createPlaybackWatchdog({
    enabled: () =>
      mode === 'recorded' &&
      !loading.value &&
      !error.value &&
      !isRetrying.value &&
      !isHlsRecovering &&
      !overrides.playbackDemo,
    rateBuffering: () => mode === 'recorded',
    targets: [
      { element: () => videoPlayer.value, hls: () => hls.value },
      { element: () => cameraVideoPlayer.value, hls: () => dual.cameraHls.value },
      { element: () => screenVideoPlayer.value, hls: () => dual.screenHls.value },
    ],
  })
  playbackWatchdog.start()

  const loadVideoStreams = async () => {
    try {
      loading.value = true
      error.value = null
      emptyStreamTypes.value = []
      // A reload tries every stream again.
      failedStreams.clear()
      fallbackNotice.value = null

      // Demo mode (override registered): fabricate a dual-stream playback
      // (camera + screen) with no real URLs. The <video> elements stay
      // sourceless and show demo posters; loadVideoSource is skipped so no HLS
      // load is attempted.
      if (overrides.playbackDemo) {
        playbackData.value = {
          title: session.value?.title || 'Demo Lecture',
          duration: '5400',
          streams: {
            camera: { type: 'camera', name: 'Camera', url: '', original_url: '' },
            screen: { type: 'screen', name: 'Screen', url: '', original_url: '' },
          },
          audioUrl: overrides.playbackDemo.micAudioUrl?.(),
        }
        selectedStream.value = DUAL_STREAM_KEY
        loading.value = false
        return
      }

      const token = tokenManager.getToken()
      if (!token) {
        throw new Error('Authentication token not found')
      }

      let result: PlaybackData

      if (mode === 'live' && streamId) {
        const streamData = options.liveStream?.()
        if (!streamData) {
          throw new Error('Stream data not found')
        }
        const serializableStreamData = createSerializableCopy(streamData)
        result = await window.electronAPI.video.getLiveStreamUrls(serializableStreamData)
      } else if (mode === 'recorded' && session.value) {
        const serializableSession = createSerializableCopy(session.value)
        // In flight while the proxy resolves the stream URLs — a resume must not
        // cost the user a second round trip before playback starts.
        const resumePromise = progressSync.resume()
        // The mic URL is resolved here and handed to the proxy alongside the
        // streams. A session from a `/v1` list costs no request (main kept the
        // row's answer, docs/yanhekt-requests.md D6); ApiClient memoises the rest.
        // Live has no mic track at all (the live list has no audio field).
        const resolvedMicUrl = await apiClient.getMicAudioUrl(serializableSession.video_id, token, options.course?.() ?? { courseId: '' })
        result = await window.electronAPI.video.getVideoPlaybackUrls(
          { ...serializableSession, audio_url: resolvedMicUrl },
          token,
        )
        pendingResumeSeconds = await resumePromise
        progressSync.start()
      } else {
        throw new Error('Invalid playback parameters')
      }

      playbackData.value = result

      const streamKeys = Object.keys(result.streams)
      // Room (classroom camera) is a developer-mode option. Don't land on it,
      // and don't treat "only a room URL" as a playable lecture, unless that
      // mode is on — the selector hides the option in the same case.
      const selectableKeys = streamKeys.filter(key =>
        configStore.developerMode || result.streams[key].type !== 'room'
      )
      if (selectableKeys.length > 0) {
        const screenStream = selectableKeys.find(key => result.streams[key].type === 'screen')
        selectedStream.value = screenStream || selectableKeys[0]

        // Apply the user's default once per tab open, and only when this
        // lecture actually has a mic track. Read straight off configStore —
        // the default matters only at open time, so no broadcast is needed.
        // While the track is still being checked the default waits for the
        // verdict (the hasMicAudio watcher below).
        micDefaultPending = configStore.preferMicAudioByDefault && !hasMicAudio.value
        if (configStore.preferMicAudioByDefault && micAudioUsable.value) {
          singleAudioSource.value = 'mic'
          dual.setDualAudioSource('mic')
        }

        await nextTick()
        await loadVideoSource()
      } else {
        throw new Error('No video streams available')
      }

    } catch (err: unknown) {
      log.error('Failed to load video streams:', err)
      const errorMessage = (err instanceof Error && err.message) || 'Failed to load video streams'
      error.value = errorMessage
      handleTaskError(errorMessage)
      isRetrying.value = false
      retryMessage.value = ''
    } finally {
      loading.value = false
    }
  }

  // Shared HLS scaffold for the two single-stream load paths. The callers keep
  // their own MANIFEST_PARSED behavior (rate restore/seek/auto-play policy) and
  // their own recoverMediaError strategy — only the setup/teardown/catch
  // skeleton is common.
  type SingleStreamErrorConfig = Omit<
    Parameters<typeof createSingleStreamHlsErrorHandler>[0],
    'hls' | 'reportFatal'
  >

  const setupHlsSource = async (opts: {
    catchLogLabel: string
    onManifestParsed: () => void
    errorConfig: SingleStreamErrorConfig
    /**
     * Where hls.js should begin loading fragments. Assigning `currentTime` after
     * MANIFEST_PARSED is not enough on its own — at that point MSE has no
     * duration yet and the element clamps the seek back to 0.
     */
    startPosition?: number
  }) => {
    if (overrides.playbackDemo) return // demo posters only — never load a real source
    if (!videoPlayer.value || !currentStreamData.value) {
      return
    }

    try {
      dual.cleanupDualVideoSources()
      cleanupSingleVideoSource()

      const videoUrl = currentStreamData.value.url

      if (Hls.isSupported()) {
        hls.value = new Hls(
          opts.startPosition !== undefined
            ? { ...getHlsConfig(mode), startPosition: opts.startPosition }
            : getHlsConfig(mode),
        )

        hls.value.loadSource(videoUrl)
        hls.value.attachMedia(videoPlayer.value)

        hls.value.on(Events.MANIFEST_PARSED, () => {
          setTimeout(opts.onManifestParsed, 100)
        })

        const streamType = currentStreamData.value.type
        attachEmptyRecordingGuard(hls.value, () => onEmptyStream(streamType))

        if (singleAudioSource.value === 'mic') {
          attachSingleMicAudio(videoPlayer.value?.currentTime)
        }

        const reportFatal = createFatalErrorReporter({ error, isRetrying, retryMessage, handleTaskError })

        hls.value.on(Events.ERROR, createSingleStreamHlsErrorHandler({
          hls,
          reportFatal: (message) => {
            if (!streamType || !fallBackFrom(streamType, 'failed', message)) reportFatal(message)
          },
          onMissing: () => {
            // A live 404 is usually a class that has not started or has ended. The
            // status label cannot be trusted to tell which, so name both.
            const message = mode === 'live'
              ? i18n.global.t('playback.liveStreamMissing')
              : 'Stream not found on the server (HTTP 404)'
            if (!streamType || !fallBackFrom(streamType, 'missing', message)) reportFatal(message)
          },
          ...opts.errorConfig
        }))

      } else {
        throw new Error('HLS is not supported in this browser')
      }
    } catch (err: unknown) {
      log.error(opts.catchLogLabel, err)
      const errorMessage = 'Failed to load video source: ' + (err instanceof Error ? err.message : String(err))
      error.value = errorMessage
      handleTaskError(errorMessage)
      isRetrying.value = false
      retryMessage.value = ''
    }
  }

  const loadVideoSourceWithPosition = (seekToTime?: number, shouldAutoPlay?: boolean) =>
    setupHlsSource({
      catchLogLabel: 'Failed to load video source with position:',
      onManifestParsed: () => {
        if (!videoPlayer.value) return
        const targetRate = mode === 'recorded' && lastPlaybackRateBeforeError > 1
          ? lastPlaybackRateBeforeError
          : currentPlaybackRate.value
        currentPlaybackRate.value = applyPlaybackRate(videoPlayer.value, mode, targetRate, slideExtractorInstance.value)

        isVideoMuted.value = applyMute(videoPlayer.value, shouldVideoMute.value)

        if (seekToTime && seekToTime > 0) {
          videoPlayer.value.currentTime = seekToTime
        }

        if (shouldAutoPlay !== false) {
          setTimeout(() => {
            if (videoPlayer.value) {
              videoPlayer.value.play().catch(() => {
                setTimeout(() => {
                  if (videoPlayer.value) {
                    videoPlayer.value.play().catch(() => { /* Ignore retry play error */ })
                  }
                }, 500)
              })
            }
          }, 200)
        }
      },
      errorConfig: {
        logLabel: 'HLS error during position restore:',
        defaultErrorLabel: 'Other fatal error during restore:',
        recoverMediaError: (data, attempt) => {
          if (data.details === ErrorDetails.BUFFER_STALLED_ERROR ||
              data.details === ErrorDetails.BUFFER_FULL_ERROR ||
              data.details === ErrorDetails.BUFFER_SEEK_OVER_HOLE) {
            setTimeout(() => {
              if (hls.value && videoPlayer.value) {
                const currentTime = videoPlayer.value.currentTime
                videoPlayer.value.currentTime = currentTime + 0.1
                hls.value.recoverMediaError()
              }
            }, 500)
          } else {
            setTimeout(() => {
              if (hls.value) {
                hls.value.recoverMediaError()
              }
            }, 1000 * attempt)
          }
        }
      }
    })

  const loadVideoSource = () =>
    setupHlsSource({
      catchLogLabel: 'Failed to load video source:',
      startPosition: resumeStartPosition(),
      onManifestParsed: () => {
        if (!videoPlayer.value) return
        currentPlaybackRate.value = applyPlaybackRate(videoPlayer.value, mode, currentPlaybackRate.value, slideExtractorInstance.value)
        isVideoMuted.value = applyMute(videoPlayer.value, shouldVideoMute.value)

        // startPosition above already put hls at the resume point; this only
        // covers a manifest that parsed before the position was resolved.
        const resumeAt = resumeStartPosition()
        if (resumeAt !== undefined && Math.abs(videoPlayer.value.currentTime - resumeAt) > 1) {
          videoPlayer.value.currentTime = resumeAt
        }

        videoPlayer.value.play().catch(() => { /* Ignore manifest parsed play error */ })
      },
      errorConfig: {
        logLabel: 'HLS error:',
        defaultErrorLabel: 'Other fatal error:',
        onFatalStart: () => { isHlsRecovering = true },
        onNonFatal: (data) => { log.warn('Non-fatal HLS error:', data.details, data) },
        recoverMediaError: (data, attempt) => {
            const currentPosition = videoPlayer.value?.currentTime || 0
            const wasPlaying = videoPlayer.value ? !videoPlayer.value.paused : false

            if (data.details === ErrorDetails.BUFFER_STALLED_ERROR ||
                data.details === ErrorDetails.BUFFER_FULL_ERROR ||
                data.details === ErrorDetails.BUFFER_SEEK_OVER_HOLE) {
              setTimeout(() => {
                if (hls.value && videoPlayer.value) {
                  const skipAmount = 0.5 + (attempt * 0.5)
                  videoPlayer.value.currentTime = currentPosition + skipAmount
                  hls.value.recoverMediaError()
                }
              }, 500)
            } else if (data.details === ErrorDetails.BUFFER_APPEND_ERROR ||
                       data.details === ErrorDetails.BUFFER_APPENDING_ERROR) {
              setTimeout(() => {
                if (hls.value && videoPlayer.value) {
                  const skipAmount = 1 + (attempt * 1)
                  try {
                    hls.value.recoverMediaError()
                    setTimeout(() => {
                      if (videoPlayer.value) {
                        videoPlayer.value.currentTime = currentPosition + skipAmount
                        if (wasPlaying) {
                          videoPlayer.value.play().catch(() => { /* Ignore buffer recovery play error */ })
                        }
                      }
                      isHlsRecovering = false
                    }, 500)
                  } catch (e) {
                    log.error('Error during buffer append recovery:', e)
                    isHlsRecovering = false
                  }
                }
              }, 200)
            } else {
              setTimeout(() => {
                if (hls.value) {
                  hls.value.recoverMediaError()
                  setTimeout(() => {
                    if (videoPlayer.value && currentPosition > 0) {
                      videoPlayer.value.currentTime = currentPosition
                      if (wasPlaying) {
                        videoPlayer.value.play().catch(() => { /* Ignore media recovery play error */ })
                      }
                    }
                    isHlsRecovering = false
                  }, 1000)
                }
              }, 500 * attempt)
            }
        }
      }
    })

  /** A stream picked by hand (or by a task): the notice goes, and that stream is tried again. */
  const switchStream = () => {
    fallbackNotice.value = null
    const type = currentStreamData.value?.type
    if (type) failedStreams.delete(type)
    if (isDualStreamSelected.value) {
      failedStreams.delete('camera')
      failedStreams.delete('screen')
    }
    return switchStreamNow()
  }

  const switchStreamNow = async () => {
    const wasPlaying = isAnyVideoPlaying()
    const currentTime = getCurrentPlaybackTime()

    if (isDualStreamSelected.value) {
      cleanupSingleVideoSource()
      await nextTick()
      await dual.loadDualVideoSources(currentTime, true)
      return
    }

    dual.cleanupDualVideoSources()
    await nextTick()

    if (videoPlayer.value) {
      await loadVideoSource()

      if (videoPlayer.value) {
        videoPlayer.value.currentTime = currentTime

        currentPlaybackRate.value = applyPlaybackRate(videoPlayer.value, mode, currentPlaybackRate.value, slideExtractorInstance.value)
        isVideoMuted.value = applyMute(videoPlayer.value, shouldVideoMute.value)

        if (singleAudioSource.value === 'mic') {
          attachSingleMicAudio(currentTime)
        }

        try {
          await videoPlayer.value.play()
          syncSingleMic()
        } catch (err) {
          if (wasPlaying) {
            log.warn('Could not resume playback:', err)
          }
        }
      }
    }
  }

  const retryLoad = () => {
    error.value = null
    lastPlaybackPosition = 0
    dual.cleanupDualVideoSources()
    loadVideoStreams()
  }

  const changePlaybackRate = () => {
    if (isDualStreamSelected.value) {
      const playbackRateNumber = Number(currentPlaybackRate.value)
      if (cameraVideoPlayer.value) {
        cameraVideoPlayer.value.playbackRate = mode === 'recorded' ? playbackRateNumber : 1
      }
      if (screenVideoPlayer.value) {
        screenVideoPlayer.value.playbackRate = mode === 'recorded' ? playbackRateNumber : 1
      }
      if (micAudioPlayer.value) {
        micAudioPlayer.value.playbackRate = mode === 'recorded' ? playbackRateNumber : 1
      }
      if (mode !== 'recorded') {
        currentPlaybackRate.value = 1
      }
      return
    }

    if (videoPlayer.value) {
      const playbackRateNumber = Number(currentPlaybackRate.value)
      videoPlayer.value.playbackRate = playbackRateNumber
      if (micAudioPlayer.value) {
        micAudioPlayer.value.playbackRate = playbackRateNumber
      }

      if (slideExtractorInstance.value) {
        slideExtractorInstance.value.setPlaybackRate(playbackRateNumber)
      }
    }
  }

  const cleanup = () => {
    // Before the elements are torn down — stop() reports one last position.
    progressSync.stop()
    playbackWatchdog.stop()
    cleanupSingleVideoSource()
    dual.cleanupDualVideoSources()
  }

  // Event handlers
  const onVideoError = async (event: Event) => {
    const target = event.target as HTMLVideoElement
    const errorCode = target.error?.code
    const errorMessage = target.error?.message

    if (isHlsRecovering) {
      log.debug('HLS is recovering, deferring video error handling...')
      setTimeout(() => {
        if (isHlsRecovering) {
          log.debug('HLS recovery timeout, proceeding with video error handling')
          isHlsRecovering = false
          onVideoError(event)
        }
      }, 2000)
      return
    }

    if (target.currentTime > 0) {
      lastPlaybackPosition = target.currentTime
      wasPlayingBeforeError = !target.paused
      lastPlaybackRateBeforeError = target.playbackRate
    }

    if (Math.abs(lastPlaybackPosition - lastErrorPosition) < 4.5) {
      consecutiveErrorsAtSamePosition++
    } else {
      consecutiveErrorsAtSamePosition = 1
      lastErrorPosition = lastPlaybackPosition
    }

    log.error('Video error:', {
      errorCode,
      errorMessage,
      retryCount: videoErrorRetryCount,
      currentTime: target.currentTime,
      wasPlaying: wasPlayingBeforeError,
      consecutiveErrors: consecutiveErrorsAtSamePosition,
      lastErrorPos: lastErrorPosition
    })

    let userMessage = 'Video playback error'
    let shouldRetry = false

    switch (errorCode) {
      case 1:
        userMessage = 'Video playback was aborted'
        break
      case 2:
        userMessage = 'Network error occurred while loading video'
        shouldRetry = true
        break
      case 3:
        userMessage = 'Video decoding error'
        shouldRetry = true
        break
      case 4:
        userMessage = 'Video format not supported'
        break
    }

    // An aborted load (code 1) is not the stream's fault.
    const failedType = isDualStreamSelected.value || errorCode === 1 ? undefined : currentStreamData.value?.type
    const retriesLeft = shouldRetry && videoErrorRetryCount < maxVideoErrorRetries.value
    if (!retriesLeft && failedType && fallBackFrom(failedType, 'failed', userMessage)) {
      videoErrorRetryCount = 0
      consecutiveErrorsAtSamePosition = 0
      lastErrorPosition = -1
      return
    }

    if (retriesLeft) {
      videoErrorRetryCount++

      let skipAmount = 0
      if (errorCode === 3) {
        if (consecutiveErrorsAtSamePosition === 1) {
          skipAmount = 1
        } else if (consecutiveErrorsAtSamePosition === 2) {
          skipAmount = 3
        } else {
          skipAmount = 5
        }
      }

      const targetPosition = lastPlaybackPosition + skipAmount
      log.debug(`Attempting video error recovery (attempt ${videoErrorRetryCount}/${maxVideoErrorRetries.value}) - skipping from ${lastPlaybackPosition} to ${targetPosition} (skip: ${skipAmount}s, consecutive errors: ${consecutiveErrorsAtSamePosition})`)

      isRetrying.value = true
      retryMessage.value = `Recovering from playback error... (${videoErrorRetryCount}/${maxVideoErrorRetries.value})`

      setTimeout(() => {
        if (videoPlayer.value && currentStreamData.value) {
          log.debug('Retrying video load after error...')
          loadVideoSourceWithPosition(targetPosition, true)
        }
      }, 1000 + (500 * videoErrorRetryCount))
    } else {
      if (videoErrorRetryCount >= maxVideoErrorRetries.value) {
        userMessage += ` (Failed after ${maxVideoErrorRetries.value} retry attempts)`
      }
      error.value = userMessage
      handleTaskError(userMessage)
      isRetrying.value = false
      retryMessage.value = ''

      videoErrorRetryCount = 0
      wasPlayingBeforeError = false
      lastPlaybackRateBeforeError = 1
      consecutiveErrorsAtSamePosition = 0
      lastErrorPosition = -1
    }
  }

  const onCanPlay = () => {
    syncSingleMic()
    if (isRetrying.value) {
      setTimeout(() => {
        isRetrying.value = false
        retryMessage.value = ''
      }, 500)
    }

    setTimeout(() => {
      if (videoPlayer.value && !videoPlayer.value.paused && !videoPlayer.value.ended) {
        if (consecutiveErrorsAtSamePosition > 0) {
          consecutiveErrorsAtSamePosition = Math.max(0, consecutiveErrorsAtSamePosition - 1)
        }
        if (lastPlaybackRateBeforeError > 1) {
          lastPlaybackRateBeforeError = 1
        }
      }
    }, 1500)
  }

  const onEnded = async () => {
    log.debug('Video playback ended, stopping signature loop')
    try {
      await window.electronAPI.video.stopSignatureLoop()
    } catch (err) {
      log.error('Failed to stop signature loop on video end:', err)
    }
  }

  const preventUnmute = (event: Event) => {
    if (shouldVideoMute.value && videoPlayer.value) {
      event.preventDefault()
      videoPlayer.value.volume = 0
      videoPlayer.value.muted = false
    }
  }

  const resetErrorCounters = () => {
    videoErrorRetryCount = 0
    consecutiveErrorsAtSamePosition = 0
    lastErrorPosition = -1
    lastPlaybackRateBeforeError = 1
    lastPlaybackPosition = 0
    wasPlayingBeforeError = false
  }

  const initConfig = async () => {
    try {
      const config = configStore
      connectionMode.value = config.connectionMode
      maxVideoErrorRetries.value = config.videoRetryCount || 5
      intranetActive.value = config.connectionMode === 'internal'
      if (config.connectionMode === 'auto') {
        intranetActive.value = (await window.electronAPI.intranet.getStatus()).enabled
      }
    } catch (err) {
      log.error('Failed to load video player config:', err)
    }
  }

  const registerClient = async () => {
    try {
      videoProxyClientId.value = await window.electronAPI.video.registerClient()
    } catch (err) {
      log.error('Failed to register video proxy client:', err)
    }
  }

  const unregisterClient = async () => {
    if (videoProxyClientId.value) {
      try {
        await window.electronAPI.video.unregisterClient(videoProxyClientId.value)
      } catch (err) {
        log.error('Failed to unregister video proxy client on unmount:', err)
      }
    }
  }

  return {
    // State
    loading,
    error,
    playbackData,
    selectedStream,
    isPlaying,
    videoPlayer,
    cameraVideoPlayer,
    screenVideoPlayer,
    micAudioPlayer,
    singleAudioSource,
    hls,
    currentPlaybackRate,
    connectionMode,
    muteMode,
    isVideoMuted,
    isRetrying,
    retryMessage,
    maxVideoErrorRetries,
    videoProxyClientId,
    dualAudioSource: dual.dualAudioSource,
    dualVolume: dual.dualVolume,
    dualCurrentTime: dual.dualCurrentTime,
    dualDuration: dual.dualDuration,

    // Computed
    micAudioUrl,
    hasMicAudio,
    micAudioUsable,
    shouldVideoMute,
    isScreenRecordingSelected,
    emptyStreamTypes,
    fallbackNotice,
    visibleEmptyStreamTypes,
    isDualStreamSelected,
    hasDualStreams,
    currentStreamData,
    cameraStreamData,
    screenStreamData,
    dualCanSeek: dual.dualCanSeek,
    showSpeedWarning,

    // The one piece of error-tracking state read externally (PlaybackPage's
    // resume hint). The rest of the error vars are internal to this composable.
    get lastPlaybackPosition() { return lastPlaybackPosition },

    // Methods
    loadVideoStreams,
    loadVideoSource,
    loadVideoSourceWithPosition,
    loadDualVideoSources: dual.loadDualVideoSources,
    switchStream,
    retryLoad,
    changePlaybackRate,
    toggleDualPlayback: dual.toggleDualPlayback,
    playDualStreams: dual.playDualStreams,
    pauseDualStreams: dual.pauseDualStreams,
    seekDualStreams: dual.seekDualStreams,
    setDualAudioSource: dual.setDualAudioSource,
    setSingleAudioSource,
    applySingleAudioState,
    setDualVolume: dual.setDualVolume,
    applyDualAudioState: dual.applyDualAudioState,
    cleanup,
    getHlsConfig,
    createSerializableCopy,

    // Event handlers
    onVideoError,
    onCanPlay,
    onEnded,
    preventUnmute,
    onDualTimeUpdate: dual.onDualTimeUpdate,
    onDualPlayStateChanged: dual.onDualPlayStateChanged,
    onDualEnded: dual.onDualEnded,
    preventDualUnmute: dual.preventDualUnmute,

    // Utility
    resetErrorCounters,
    initConfig,
    registerClient,
    unregisterClient
  }
}
