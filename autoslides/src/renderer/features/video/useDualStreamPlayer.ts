import { ref, shallowRef, computed, type Ref, type ShallowRef, type ComputedRef } from 'vue'
import Hls, { Events } from 'hls.js'
import { attachEmptyRecordingGuard, setupDualHlsErrorHandler } from './useVideoErrorRecovery'
import { createMediaSyncLoop, syncFollower } from './mediaSync'
import type { VideoStream, DualAudioSource } from './useVideoPlayer'
import { overrides } from '@shared/overrideRegistry'
import { i18n } from '@shared/i18n'
import { createLogger } from '@shared/utils/logger';
const log = createLogger('DualStreamPlayer');

/**
 * Dual-stream (camera + screen) playback subsystem extracted verbatim from
 * useVideoPlayer. Owns the two HLS instances, drift-correction sync loop, audio
 * routing, and the dual-specific event handlers. The single-stream player and
 * the cross-cutting refs (video element refs, playback rate, mute) stay in
 * useVideoPlayer and are threaded in via `deps`; behavior is unchanged.
 */
export interface DualStreamPlayerDeps {
  mode: 'live' | 'recorded'
  cameraVideoPlayer: Ref<HTMLVideoElement | null>
  screenVideoPlayer: Ref<HTMLVideoElement | null>
  /** Classroom mic stem, synced to the master video. Null until the element mounts. */
  micAudioPlayer: Ref<HTMLAudioElement | null>
  /** Proxied mic URL, or null when this lecture has none. */
  micAudioUrl: ComputedRef<string | null>
  currentPlaybackRate: Ref<number>
  shouldVideoMute: ComputedRef<boolean>
  isVideoMuted: Ref<boolean>
  isPlaying: Ref<boolean>
  isDualStreamSelected: ComputedRef<boolean>
  cameraStreamData: ComputedRef<VideoStream | null>
  screenStreamData: ComputedRef<VideoStream | null>
  error: Ref<string | null>
  getHlsConfig: (mode: 'live' | 'recorded') => any
  handleTaskError: (message: string) => void
  /** A stream turned out to hold no video (see attachEmptyRecordingGuard). */
  onEmptyStream: (type: VideoStream['type']) => void
  /**
   * One of the pair cannot be played. Returns true when the caller moved on to
   * another stream; otherwise the failure becomes the player's error.
   */
  onStreamFailed?: (type: VideoStream['type'], reason: 'missing' | 'failed', message: string) => boolean
  /** Tear down any single-stream HLS instance before dual sources load. */
  cleanupSingleVideoSource: () => void
  /** Shared playback-ended handler (stops the signature loop). */
  onEnded: () => Promise<void>
}

export interface UseDualStreamPlayerReturn {
  // State
  cameraHls: ShallowRef<Hls | null>
  screenHls: ShallowRef<Hls | null>
  dualAudioSource: Ref<DualAudioSource>
  dualVolume: Ref<number>
  dualCurrentTime: Ref<number>
  dualDuration: Ref<number>
  dualCanSeek: ComputedRef<boolean>

  // Lifecycle / control
  getDualMasterVideo: () => HTMLVideoElement | null
  cleanupDualVideoSources: () => void
  loadDualVideoSources: (seekToTime?: number, shouldAutoPlay?: boolean) => Promise<void>
  playDualStreams: () => Promise<void>
  pauseDualStreams: () => void
  toggleDualPlayback: () => Promise<void>
  seekDualStreams: (time: number) => void
  setDualAudioSource: (source: DualAudioSource) => void
  setDualVolume: (value: number) => void
  applyDualAudioState: () => void
  startDualSync: () => void

  // Event handlers
  onDualTimeUpdate: () => void
  onDualPlayStateChanged: () => void
  onDualEnded: () => Promise<void>
  preventDualUnmute: (event: Event) => void
}

export function useDualStreamPlayer(deps: DualStreamPlayerDeps): UseDualStreamPlayerReturn {
  const {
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
    onStreamFailed,
    cleanupSingleVideoSource,
    onEnded
  } = deps

  const cameraHls = shallowRef<Hls | null>(null)
  const screenHls = shallowRef<Hls | null>(null)
  const dualAudioSource = ref<DualAudioSource>('screen')
  const dualVolume = ref(1)
  const dualCurrentTime = ref(0)
  const dualDuration = ref(0)

  // The tick is wrapped in an arrow so the loop can be declared here, before
  // syncDualStreams itself exists.
  const dualSyncLoop = createMediaSyncLoop(() => syncDualStreams())
  let isApplyingDualAudioState = false

  const dualCanSeek = computed(() => {
    return Number.isFinite(dualDuration.value) && dualDuration.value > 0
  })

  const getDualMasterVideo = () => {
    return screenVideoPlayer.value || cameraVideoPlayer.value
  }

  const stopDualSync = () => {
    dualSyncLoop.stop()
  }

  const cleanupDualVideoSources = () => {
    stopDualSync()

    if (cameraHls.value) {
      cameraHls.value.destroy()
      cameraHls.value = null
    }

    if (screenHls.value) {
      screenHls.value.destroy()
      screenHls.value = null
    }

    detachMicAudio()
  }

  const applyDualAudioState = () => {
    if (isApplyingDualAudioState) return

    isApplyingDualAudioState = true
    try {
      const cameraVideo = cameraVideoPlayer.value
      const screenVideo = screenVideoPlayer.value
      const micAudio = micAudioPlayer.value

      if (shouldVideoMute.value) {
        if (cameraVideo) {
          cameraVideo.volume = 0
          cameraVideo.muted = false
          cameraVideo.setAttribute('data-muted-by-app', 'true')
        }
        if (screenVideo) {
          screenVideo.volume = 0
          screenVideo.muted = false
          screenVideo.setAttribute('data-muted-by-app', 'true')
        }
        // The app-wide mute policy outranks the source choice — the mic is
        // another audible track, so it obeys it too.
        if (micAudio) {
          micAudio.volume = 0
          micAudio.muted = false
          micAudio.setAttribute('data-muted-by-app', 'true')
        }
        isVideoMuted.value = true
        return
      }

      if (cameraVideo) {
        cameraVideo.volume = dualAudioSource.value === 'camera' ? dualVolume.value : 0
        cameraVideo.muted = false
        cameraVideo.removeAttribute('data-muted-by-app')
      }

      if (screenVideo) {
        screenVideo.volume = dualAudioSource.value === 'screen' ? dualVolume.value : 0
        screenVideo.muted = false
        screenVideo.removeAttribute('data-muted-by-app')
      }

      if (micAudio) {
        micAudio.volume = dualAudioSource.value === 'mic' ? dualVolume.value : 0
        micAudio.muted = false
        micAudio.removeAttribute('data-muted-by-app')
      }

      isVideoMuted.value = false
    } finally {
      isApplyingDualAudioState = false
    }
  }

  const setDualAudioSource = (source: DualAudioSource) => {
    dualAudioSource.value = source
    applyDualAudioState()
  }

  const setDualVolume = (value: number) => {
    dualVolume.value = Math.min(1, Math.max(0, value))
    applyDualAudioState()
  }

  const updateDualPlaybackState = () => {
    const masterVideo = getDualMasterVideo()
    if (!masterVideo) {
      dualCurrentTime.value = 0
      dualDuration.value = 0
      isPlaying.value = false
      return
    }

    dualCurrentTime.value = masterVideo.currentTime || 0
    dualDuration.value = Number.isFinite(masterVideo.duration) ? masterVideo.duration : 0
    isPlaying.value = !masterVideo.paused && !masterVideo.ended
  }

  const syncDualStreams = () => {
    if (!isDualStreamSelected.value) return

    const cameraVideo = cameraVideoPlayer.value
    const screenVideo = screenVideoPlayer.value
    if (!cameraVideo || !screenVideo) return
    if (cameraVideo.readyState < 2 || screenVideo.readyState < 2) {
      // Videos are still buffering; don't let the already-ready AAC run ahead.
      micAudioPlayer.value?.pause()
      return
    }

    if (mode === 'recorded') {
      const playbackRateNumber = Number(currentPlaybackRate.value)
      cameraVideo.playbackRate = playbackRateNumber
      screenVideo.playbackRate = playbackRateNumber
    } else {
      cameraVideo.playbackRate = 1
      screenVideo.playbackRate = 1
      currentPlaybackRate.value = 1
    }

    applyDualAudioState()

    // Screen is the master clock (see getDualMasterVideo). The mic stem is a
    // second follower — never a master: it is ~1s shorter than the video, so
    // driving the timeline from it would truncate the seek bar.
    syncFollower(screenVideo, cameraVideo)
    const micAudio = micAudioPlayer.value
    if (micAudio) {
      micAudio.playbackRate = screenVideo.playbackRate
      syncFollower(screenVideo, micAudio)
    }

    updateDualPlaybackState()
  }

  const startDualSync = () => {
    stopDualSync()
    // Tick once now so a play/pause/ready transition does not wait a full
    // interval before the mic (and the other pane) catch up.
    syncDualStreams()
    dualSyncLoop.start()
  }

  const setupDualHlsErrorHandling = (hlsInstance: Hls, video: HTMLVideoElement, type: VideoStream['type']) => {
    const fail = (reason: 'missing' | 'failed', message: string) => {
      if (onStreamFailed?.(type, reason, message)) return
      error.value = message
      handleTaskError(message)
    }
    setupDualHlsErrorHandler(hlsInstance, video, type, {
      mode,
      onFatal: (message) => fail('failed', message),
      onMissing: () => fail('missing', mode === 'live'
        ? i18n.global.t('playback.liveStreamMissing')
        : `Stream not found on the server (${type} stream, HTTP 404)`),
    })
  }

  const attachDualHls = (
    video: HTMLVideoElement,
    stream: VideoStream,
    hlsRef: ShallowRef<Hls | null>,
    label: string,
    seekToTime?: number,
    shouldAutoPlay?: boolean
  ) => {
    const hlsInstance = new Hls(getHlsConfig(mode))
    hlsRef.value = hlsInstance

    hlsInstance.loadSource(stream.url)
    hlsInstance.attachMedia(video)

    hlsInstance.on(Events.MANIFEST_PARSED, () => {
      setTimeout(() => {
        if (mode === 'recorded') {
          video.playbackRate = Number(currentPlaybackRate.value)
        } else {
          video.playbackRate = 1
          currentPlaybackRate.value = 1
        }

        if (seekToTime !== undefined && seekToTime > 0 && Number.isFinite(seekToTime)) {
          try {
            video.currentTime = seekToTime
          } catch (seekError) {
            log.warn(`Could not seek ${label} stream during dual load:`, seekError)
          }
        }

        applyDualAudioState()
        updateDualPlaybackState()

        if (shouldAutoPlay !== false) {
          video.play().catch(() => { /* Ignore dual autoplay error */ })
        }
      }, 100)
    })

    setupDualHlsErrorHandling(hlsInstance, video, stream.type)
    attachEmptyRecordingGuard(hlsInstance, () => onEmptyStream(stream.type))
  }

  /**
   * Point the mic element at the proxied `.aac`.
   *
   * No hls.js: this is a single progressive file with Range support, so a plain
   * `src` is both sufficient and cheaper. Errors are swallowed to a warning —
   * a mic track that fails to load must never take down video playback, since
   * the video's own audio is still there.
   */
  const attachMicAudio = (seekToTime?: number, shouldAutoPlay?: boolean) => {
    const micAudio = micAudioPlayer.value
    const url = micAudioUrl.value
    if (!micAudio || !url) return

    if (micAudio.src !== url) {
      micAudio.src = url
      micAudio.preload = 'auto'
    }
    if (seekToTime !== undefined && Number.isFinite(seekToTime)) {
      micAudio.currentTime = seekToTime
    }
    applyDualAudioState()
    // Never autoplay here: the AAC is ready long before HLS, so a play()
    // would start sound while the videos are still buffering. playDualStreams /
    // syncFollower start it once the master video is actually playable.
    if (
      shouldAutoPlay !== false &&
      screenVideoPlayer.value &&
      !screenVideoPlayer.value.paused &&
      screenVideoPlayer.value.readyState >= 2 &&
      cameraVideoPlayer.value &&
      cameraVideoPlayer.value.readyState >= 2
    ) {
      micAudio.play().catch(() => { /* Ignore mic autoplay error */ })
    }
  }

  const detachMicAudio = () => {
    const micAudio = micAudioPlayer.value
    if (!micAudio) return
    micAudio.pause()
    micAudio.removeAttribute('src')
    micAudio.load()
  }

  const loadDualVideoSources = async (seekToTime?: number, shouldAutoPlay?: boolean) => {
    if (overrides.playbackDemo) return // demo posters only — never load real dual sources
    const cameraVideo = cameraVideoPlayer.value
    const screenVideo = screenVideoPlayer.value
    const cameraStream = cameraStreamData.value
    const screenStream = screenStreamData.value

    if (!cameraVideo || !screenVideo || !cameraStream || !screenStream) {
      return
    }

    try {
      cleanupSingleVideoSource()
      cleanupDualVideoSources()

      if (!Hls.isSupported()) {
        throw new Error('HLS is not supported in this browser')
      }

      attachDualHls(cameraVideo, cameraStream, cameraHls, 'camera', seekToTime, shouldAutoPlay)
      attachDualHls(screenVideo, screenStream, screenHls, 'screen', seekToTime, shouldAutoPlay)
      attachMicAudio(seekToTime, shouldAutoPlay)
      startDualSync()
    } catch (err: unknown) {
      log.error('Failed to load dual video sources:', err)
      const errorMessage = 'Failed to load dual video sources: ' + (err instanceof Error ? err.message : String(err))
      error.value = errorMessage
      handleTaskError(errorMessage)
    }
  }

  const playDualStreams = async () => {
    const cameraVideo = cameraVideoPlayer.value
    const screenVideo = screenVideoPlayer.value

    if (!cameraVideo || !screenVideo) return

    applyDualAudioState()

    try {
      await Promise.allSettled([cameraVideo.play(), screenVideo.play()])
      isPlaying.value = true
      startDualSync()
    } catch (playError) {
      log.warn('Could not start dual playback:', playError)
    }
  }

  const pauseDualStreams = () => {
    cameraVideoPlayer.value?.pause()
    screenVideoPlayer.value?.pause()
    micAudioPlayer.value?.pause()
    isPlaying.value = false
  }

  const toggleDualPlayback = async () => {
    const masterVideo = getDualMasterVideo()
    if (!masterVideo) return

    if (masterVideo.paused) {
      await playDualStreams()
    } else {
      pauseDualStreams()
    }
  }

  const seekDualStreams = (time: number) => {
    if (!dualCanSeek.value || !Number.isFinite(time)) return

    const boundedTime = Math.min(Math.max(time, 0), dualDuration.value)

    if (screenVideoPlayer.value) {
      screenVideoPlayer.value.currentTime = boundedTime
    }
    if (cameraVideoPlayer.value) {
      cameraVideoPlayer.value.currentTime = boundedTime
    }
    if (micAudioPlayer.value) {
      micAudioPlayer.value.currentTime = boundedTime
    }

    dualCurrentTime.value = boundedTime
  }

  const onDualTimeUpdate = () => {
    updateDualPlaybackState()
  }

  const onDualPlayStateChanged = () => {
    updateDualPlaybackState()
    if (isPlaying.value) {
      startDualSync()
    }
  }

  const onDualEnded = async () => {
    pauseDualStreams()
    await onEnded()
  }

  const preventDualUnmute = (event: Event) => {
    if (isApplyingDualAudioState) return

    const target = event.target as HTMLVideoElement
    if (shouldVideoMute.value) {
      event.preventDefault()
      target.volume = 0
      target.muted = false
      return
    }

    applyDualAudioState()
  }

  return {
    cameraHls,
    screenHls,
    dualAudioSource,
    dualVolume,
    dualCurrentTime,
    dualDuration,
    dualCanSeek,
    getDualMasterVideo,
    cleanupDualVideoSources,
    loadDualVideoSources,
    playDualStreams,
    pauseDualStreams,
    toggleDualPlayback,
    seekDualStreams,
    setDualAudioSource,
    setDualVolume,
    applyDualAudioState,
    startDualSync,
    onDualTimeUpdate,
    onDualPlayStateChanged,
    onDualEnded,
    preventDualUnmute
  }
}
