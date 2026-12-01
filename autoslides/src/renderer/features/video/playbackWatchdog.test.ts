import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type Hls from 'hls.js'

vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }))

import { createPlaybackWatchdog, forwardBufferAhead } from './playbackWatchdog'
import { recordedBufferLengths } from './hlsConfig'

function timeRanges(ranges: Array<[number, number]>): TimeRanges {
  return {
    length: ranges.length,
    start: (index: number) => ranges[index][0],
    end: (index: number) => ranges[index][1],
  } as TimeRanges
}

interface FakeMedia {
  currentTime: number
  paused: boolean
  ended: boolean
  seeking: boolean
  readyState: number
  playbackRate: number
  duration?: number
  buffered: TimeRanges
  play: ReturnType<typeof vi.fn>
}

function media(overrides: Partial<FakeMedia> = {}): FakeMedia {
  return {
    currentTime: 0,
    paused: false,
    ended: false,
    seeking: false,
    readyState: 2,
    playbackRate: 1,
    buffered: timeRanges([]),
    play: vi.fn(() => Promise.resolve()),
    ...overrides,
  }
}

function fakeHls() {
  return {
    config: { maxBufferLength: 30, maxMaxBufferLength: 60 },
    startLoad: vi.fn(),
    recoverMediaError: vi.fn(),
  }
}

type FakeHls = ReturnType<typeof fakeHls>

function setup(element: FakeMedia, hls: FakeHls = fakeHls(), extra: {
  rateBuffering?: () => boolean
  enabled?: () => boolean
} = {}) {
  let now = 0
  const elapsed = (ms: number) => { now += ms }
  const watchdog = createPlaybackWatchdog({
    now: () => now,
    targets: [{ element: () => element as unknown as HTMLMediaElement, hls: () => hls as unknown as Hls }],
    rateBuffering: extra.rateBuffering,
    enabled: extra.enabled,
  })
  return { watchdog, elapsed, hls }
}

describe('recordedBufferLengths', () => {
  it('keeps the 1x targets unchanged', () => {
    expect(recordedBufferLengths(1)).toEqual({ maxBufferLength: 30, maxMaxBufferLength: 60 })
  })

  it('does not shrink the targets at 2x', () => {
    expect(recordedBufferLengths(2)).toEqual({ maxBufferLength: 30, maxMaxBufferLength: 60 })
  })

  it('scales media-second targets with the rate', () => {
    expect(recordedBufferLengths(8)).toEqual({ maxBufferLength: 96, maxMaxBufferLength: 96 })
  })

  it('caps scaling so memory stays bounded', () => {
    expect(recordedBufferLengths(16)).toEqual({ maxBufferLength: 192, maxMaxBufferLength: 192 })
    expect(recordedBufferLengths(64)).toEqual(recordedBufferLengths(16))
  })
})

describe('forwardBufferAhead', () => {
  it('returns the buffered media ahead of the playhead', () => {
    const element = media({ currentTime: 10, buffered: timeRanges([[5, 25]]) })
    expect(forwardBufferAhead(element as unknown as HTMLMediaElement)).toBe(15)
  })

  it('returns 0 when the playhead sits at the end of the buffer', () => {
    const element = media({ currentTime: 25, buffered: timeRanges([[5, 25]]) })
    expect(forwardBufferAhead(element as unknown as HTMLMediaElement)).toBe(0)
  })

  it('ignores ranges behind the playhead', () => {
    const element = media({ currentTime: 40, buffered: timeRanges([[5, 25], [50, 60]]) })
    expect(forwardBufferAhead(element as unknown as HTMLMediaElement)).toBe(0)
  })
})

describe('playback watchdog', () => {
  it('nudges a starving element once data ahead stopped moving', () => {
    const element = media({ currentTime: 10, buffered: timeRanges([[0, 100]]) })
    const { watchdog, elapsed, hls } = setup(element)
    watchdog.poll() // attach the element; its stall clock starts here

    for (let i = 0; i < 3; i++) {
      elapsed(1000)
      watchdog.poll()
    }
    expect(element.currentTime).toBe(10)

    elapsed(1000)
    watchdog.poll()
    expect(element.currentTime).toBeCloseTo(10.1)
    expect(element.play).toHaveBeenCalled()
    expect(hls.startLoad).not.toHaveBeenCalled()
  })

  it('nudges a wedged element that still reports enough data', () => {
    const element = media({ currentTime: 10, readyState: 4, playbackRate: 16, buffered: timeRanges([[0, 85]]) })
    const { watchdog, elapsed } = setup(element)
    watchdog.poll()

    elapsed(4000)
    watchdog.poll()
    expect(element.currentTime).toBeCloseTo(10.1)
  })

  it('leaves an element finishing at the end of the media alone', () => {
    const element = media({ currentTime: 99.8, duration: 100, buffered: timeRanges([[0, 100]]) })
    const { watchdog, elapsed, hls } = setup(element)
    watchdog.poll()

    for (let i = 0; i < 10; i++) {
      elapsed(1000)
      watchdog.poll()
    }
    expect(element.currentTime).toBe(99.8)
    expect(hls.startLoad).not.toHaveBeenCalled()
  })

  it('restarts loading when the playhead has no data ahead', () => {
    const element = media({ currentTime: 10, playbackRate: 16, buffered: timeRanges([[0, 10]]) })
    const { watchdog, elapsed, hls } = setup(element)
    watchdog.poll() // attach the element; its stall clock starts here

    elapsed(4000)
    watchdog.poll()

    expect(hls.startLoad).toHaveBeenCalledWith(10)
    expect(element.currentTime).toBe(10)
  })

  it('waits longer before restarting a slow download at normal speed', () => {
    const element = media({ currentTime: 10, buffered: timeRanges([[0, 10]]) })
    const { watchdog, elapsed, hls } = setup(element)
    watchdog.poll() // attach

    for (let i = 0; i < 11; i++) {
      elapsed(1000)
      watchdog.poll()
    }
    expect(hls.startLoad).not.toHaveBeenCalled()
    expect(element.currentTime).toBe(10)

    elapsed(1000)
    watchdog.poll()
    expect(hls.startLoad).toHaveBeenCalledWith(10)
  })

  it('does not touch a paused or seeking element', () => {
    const paused = media({ currentTime: 10, paused: true, buffered: timeRanges([[0, 100]]) })
    const seeking = media({ currentTime: 10, seeking: true, buffered: timeRanges([[0, 100]]) })
    const pausedCase = setup(paused)
    const seekingCase = setup(seeking)

    for (let i = 0; i < 10; i++) {
      pausedCase.elapsed(1000)
      pausedCase.watchdog.poll()
      seekingCase.elapsed(1000)
      seekingCase.watchdog.poll()
    }

    expect(paused.currentTime).toBe(10)
    expect(seeking.currentTime).toBe(10)
  })

  it('does not act while the playhead is advancing', () => {
    const element = media({ currentTime: 10, buffered: timeRanges([[0, 100]]) })
    const { watchdog, elapsed } = setup(element)

    for (let i = 0; i < 10; i++) {
      element.currentTime += 16
      elapsed(1000)
      watchdog.poll()
    }

    expect(element.currentTime).toBe(170)
  })

  it('does nothing while the owner says it is not enabled', () => {
    const element = media({ currentTime: 10, buffered: timeRanges([[0, 100]]) })
    const { watchdog, elapsed } = setup(element, fakeHls(), { enabled: () => false })

    for (let i = 0; i < 10; i++) {
      elapsed(1000)
      watchdog.poll()
    }

    expect(element.currentTime).toBe(10)
  })

  it('escalates to a media reset after repeated recovery attempts', () => {
    const element = media({ currentTime: 10, buffered: timeRanges([[0, 100]]) })
    const { watchdog, elapsed, hls } = setup(element)
    watchdog.poll() // attach the element; its stall clock starts here

    elapsed(4000)
    watchdog.poll() // nudge 1
    elapsed(6000)
    watchdog.poll() // nudge 2
    elapsed(6000)
    watchdog.poll() // attempt 3: media reset

    expect(hls.recoverMediaError).toHaveBeenCalledTimes(1)
    expect(element.currentTime).toBeCloseTo(10.2)
  })

  it('always tunes recorded buffers for the element rate', () => {
    const element = media({ currentTime: 10, playbackRate: 16 })
    const hls = fakeHls()
    const { watchdog } = setup(element, hls, { rateBuffering: () => true })

    watchdog.poll()
    expect(hls.config.maxBufferLength).toBe(192)
    expect(hls.config.maxMaxBufferLength).toBe(192)
  })

  it('sizes a replacement HLS instance at the same rate', () => {
    const element = media({ currentTime: 10, playbackRate: 16 })
    const first = fakeHls()
    const second = fakeHls()
    let instance: FakeHls = first
    const watchdog = createPlaybackWatchdog({
      targets: [{
        element: () => element as unknown as HTMLMediaElement,
        hls: () => instance as unknown as Hls,
      }],
      rateBuffering: () => true,
    })

    watchdog.poll()
    expect(first.config.maxBufferLength).toBe(192)

    instance = second
    watchdog.poll()
    expect(second.config.maxBufferLength).toBe(192)
  })

  it('leaves live buffers alone', () => {
    const element = media({ currentTime: 10, playbackRate: 16 })
    const hls = fakeHls()
    const { watchdog } = setup(element, hls, { rateBuffering: () => false })

    watchdog.poll()
    expect(hls.config.maxBufferLength).toBe(30)
    expect(hls.config.maxMaxBufferLength).toBe(60)
  })

  it('re-targets its own element after a stream switch', () => {
    const first = media({ currentTime: 100, buffered: timeRanges([[0, 200]]) })
    let current: FakeMedia = first
    let now = 0
    const watchdog = createPlaybackWatchdog({
      now: () => now,
      targets: [{ element: () => current as unknown as HTMLMediaElement, hls: () => null }],
    })

    watchdog.poll() // attach
    now = 4000
    watchdog.poll()
    expect(first.currentTime).toBeCloseTo(100.1)

    current = media({ currentTime: 0, buffered: timeRanges([[0, 200]]) })
    watchdog.poll()
    now = 7000
    watchdog.poll()
    // The new element's own stall clock started on attach, not at 0.
    expect(current.currentTime).toBe(0)
  })
})

describe('timer wiring', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('polls on its interval and stops when asked', () => {
    const element = media({ currentTime: 10, buffered: timeRanges([[0, 100]]) })
    const getElement = vi.fn(() => element as unknown as HTMLMediaElement)
    const watchdog = createPlaybackWatchdog({
      targets: [{ element: getElement, hls: () => null }],
    })

    watchdog.start()
    vi.advanceTimersByTime(5000)
    expect(getElement).toHaveBeenCalledTimes(5)

    watchdog.stop()
    vi.advanceTimersByTime(20_000)
    expect(getElement).toHaveBeenCalledTimes(5)
  })
})
