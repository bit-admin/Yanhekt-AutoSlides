/**
 * Recorded buffer sizing at 1x. The forward-buffer targets are media seconds,
 * so at N× speed they only buy 1/N of the wall-clock runway. See
 * `recordedBufferLengths` for the rate-aware version.
 */
export const RECORDED_BUFFER_BASE = {
  maxBufferLength: 30,
  maxMaxBufferLength: 60,
}

/**
 * Wall-clock seconds of runway the buffer should cover. At 1× the existing
 * targets already cover 30–60 s; above 2× this becomes the governing number
 * (e.g. 12 × 16 = 192 media seconds at 16×, i.e. 12 s of real playback).
 */
const BUFFER_RUNWAY_SECONDS = 12

/**
 * Hard ceiling on the scaled targets. Yanhekt VOD is a low-bitrate screen or
 * camera rendition, so this stays within the 60 MB `maxBufferSize` budget at
 * the usual 1–2.5 Mbps; it also stops a pathological rate from reserving
 * hundreds of MB.
 */
const MAX_SCALED_BUFFER_LENGTH = 192

/**
 * hls.js measures `maxBufferLength` / `maxMaxBufferLength` in media seconds,
 * not wall-clock seconds. The 1× defaults leave ~2–4 s of real time at 16×,
 * which is less than one segment fetch on the public route, so the player runs
 * at the buffer frontier. Scale the targets with the rate so high-speed
 * playback keeps the same wall-clock runway.
 */
export function recordedBufferLengths(rate: number): {
  maxBufferLength: number
  maxMaxBufferLength: number
} {
  const normalized = Number.isFinite(rate) ? Math.max(rate, 1) : 1
  const scaled = Math.min(
    Math.round(BUFFER_RUNWAY_SECONDS * normalized),
    MAX_SCALED_BUFFER_LENGTH,
  )
  return {
    maxBufferLength: Math.max(RECORDED_BUFFER_BASE.maxBufferLength, scaled),
    maxMaxBufferLength: Math.max(RECORDED_BUFFER_BASE.maxMaxBufferLength, scaled),
  }
}

/** The slice of an hls.js instance that rate-aware buffer sizing touches. */
export interface RateAwareHls {
  config: {
    maxBufferLength: number
    maxMaxBufferLength: number
  }
}

/** Re-target a recorded hls.js instance for the current playback rate. */
export function applyRecordedBufferForRate(hls: RateAwareHls, rate: number): void {
  const lengths = recordedBufferLengths(rate)
  hls.config.maxBufferLength = lengths.maxBufferLength
  hls.config.maxMaxBufferLength = lengths.maxMaxBufferLength
}

/**
 * Shared hls.js config for live vs recorded playback.
 * Used by useVideoPlayer / useDualStreamPlayer and the Lectures hybrid dual path.
 */
export function getHlsConfig(hlsMode: 'live' | 'recorded') {
  const baseConfig = {
    enableWorker: true,
    debug: false,
    startFragPrefetch: true,
    testBandwidth: false,
    progressive: false,
    maxBufferHole: 0.5,
    nudgeOffset: 0.1,
    nudgeMaxRetry: 3,
    maxFragLookUpTolerance: 0.25,
    minAutoBitrate: 0,
  }

  if (hlsMode === 'live') {
    return {
      ...baseConfig,
      lowLatencyMode: true,
      backBufferLength: 10,
      maxBufferLength: 10,
      maxMaxBufferLength: 20,
      maxBufferSize: 20 * 1000 * 1000,
      liveSyncDuration: 3,
      liveMaxLatencyDuration: 10,
      liveDurationInfinity: true,
      fragLoadingTimeOut: 8000,
      fragLoadingMaxRetry: 3,
      fragLoadingRetryDelay: 500,
      fragLoadingMaxRetryTimeout: 16000,
      levelLoadingTimeOut: 5000,
      levelLoadingMaxRetry: 3,
      levelLoadingRetryDelay: 500,
      levelLoadingMaxRetryTimeout: 16000,
      manifestLoadingTimeOut: 5000,
      manifestLoadingMaxRetry: 3,
      manifestLoadingRetryDelay: 500,
      manifestLoadingMaxRetryTimeout: 16000,
      highBufferWatchdogPeriod: 1,
      maxStarvationDelay: 2,
      maxLoadingDelay: 2,
    }
  }

  return {
    ...baseConfig,
    lowLatencyMode: false,
    backBufferLength: 30,
    maxBufferLength: RECORDED_BUFFER_BASE.maxBufferLength,
    maxMaxBufferLength: RECORDED_BUFFER_BASE.maxMaxBufferLength,
    maxBufferSize: 60 * 1000 * 1000,
    fragLoadingTimeOut: 20000,
    fragLoadingMaxRetry: 6,
    fragLoadingRetryDelay: 1000,
    fragLoadingMaxRetryTimeout: 64000,
    levelLoadingTimeOut: 10000,
    levelLoadingMaxRetry: 4,
    levelLoadingRetryDelay: 1000,
    levelLoadingMaxRetryTimeout: 64000,
    manifestLoadingTimeOut: 10000,
    manifestLoadingMaxRetry: 6,
    manifestLoadingRetryDelay: 1000,
    manifestLoadingMaxRetryTimeout: 64000,
    highBufferWatchdogPeriod: 2,
    maxStarvationDelay: 4,
    maxLoadingDelay: 4,
  }
}
