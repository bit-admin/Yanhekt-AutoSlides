// The warning box of the Yanhe 2.0 player: a recording with no video in it,
// and fast playback over the public route.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'

interface FakeHls { source: string; empty: () => void }
const h = vi.hoisted(() => ({ made: [] as FakeHls[], mode: 'external', enabled: false, playback: null as unknown }))

vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }))
vi.mock('@shared/services/configStore', () => ({ configStore: { get connectionMode() { return h.mode } } }))
vi.mock('@shared/services/yanhe2Bridge', () => ({ yanhe2Bridge: () => ({ playback: async () => ({ kind: 'ok', data: h.playback }) }) }))
vi.mock('@features/video/useMicAudioCheck', async () => {
  const vue = await import('vue')
  return { useMicAudioCheck: () => ({ available: vue.ref(false) }) }
})
vi.mock('@features/video/playbackWatchdog', () => ({ createPlaybackWatchdog: () => ({ start() {}, stop() {} }) }))
vi.mock('@features/video/mediaSync', () => ({ createMediaSyncLoop: () => ({ start() {}, stop() {} }), syncFollower() {} }))
vi.mock('hls.js', async (original) => {
  const real = await original<typeof import('hls.js')>()
  class Hls {
    static isSupported = () => true
    source = ''
    url = ''
    private handlers = new Map<string, Array<(event: string, data: unknown) => void>>()
    constructor() { h.made.push(this) }
    loadSource(url: string) { this.source = this.url = url }
    attachMedia() {}
    stopLoad() {}
    destroy() {}
    on(event: string, fn: (event: string, data: unknown) => void) {
      this.handlers.set(event, [...(this.handlers.get(event) ?? []), fn])
    }
    /** The playlist arrived and adds up to no playable time. */
    empty() {
      for (const fn of this.handlers.get(real.Events.LEVEL_LOADED) ?? []) fn('', { details: { live: false, totalduration: 0 } })
    }
  }
  return { ...real, default: Hls }
})

import { useYanhe2Player } from './useYanhe2Player'

const video = () => ({
  currentTime: 0, paused: true, playbackRate: 1, src: '',
  play: async () => {}, pause() {}, load() {}, removeAttribute() {}, addEventListener() {}, removeEventListener() {},
}) as unknown as HTMLVideoElement

const camera = { type: 'camera', format: 'hls', url: 'https://example.com/camera.m3u8' }
const screen = { type: 'screen', format: 'mp4', url: 'https://example.com/screen.mp4' }

let scope: EffectScope
async function open(streams: unknown[], options: { mode?: string; canFallBack?: boolean } = {}) {
  h.playback = { mode: options.mode ?? 'recorded', streams, audioUrl: null }
  const videoPlayer = ref<HTMLVideoElement | null>(null)
  const player = scope.run(() => useYanhe2Player({
    account: 'a', courseId: '1', subId: '2', videoPlayer,
    cameraVideoPlayer: ref(null), screenVideoPlayer: ref(null), micAudioPlayer: ref(null),
    developerMode: ref(false), preferMicAudio: ref(false),
    canFallBack: () => options.canFallBack !== false,
  }))!
  await player.load()
  videoPlayer.value = video()
  await nextTick()
  return player
}

beforeEach(() => {
  h.made.length = 0
  h.mode = 'external'
  h.enabled = false
  scope = effectScope()
  vi.stubGlobal('window', {
    electronAPI: {
      video: { registerClient: async () => 'c', unregisterClient: async () => {} },
      intranet: { getStatus: async () => ({ enabled: h.enabled }) },
    },
  })
})
afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
})

describe('a Yanhe 2.0 stream with no video in it', () => {
  it('stays on screen with its notice when there is no other stream', async () => {
    const player = await open([camera])
    expect(player.visibleEmptyStreamTypes.value).toEqual([])
    h.made[0].empty()
    expect(player.visibleEmptyStreamTypes.value).toEqual(['camera'])
    expect(player.problem.value).toBeNull()
    await player.load()
    expect(player.visibleEmptyStreamTypes.value).toEqual([])
  })

  it('is left for the next stream when there is one', async () => {
    const player = await open([screen, camera])
    player.selectStream('camera')
    await nextTick()
    h.made[0].empty()
    expect(player.selected.value).toBe('screen')
    expect(player.fallbackNotice.value).toEqual({ from: 'camera', to: 'screen', reason: 'empty' })
    expect(player.visibleEmptyStreamTypes.value).toEqual([])
  })

  it('stops a task at once', async () => {
    const player = await open([camera], { canFallBack: false })
    h.made[0].empty()
    expect(player.problem.value).toBe('player')
  })
})

describe('the high speed warning', () => {
  it.each([
    ['external', false, true],
    ['auto', false, true],
    ['auto', true, false],
    ['internal', false, false],
  ])('connection mode %s, intranet %s: warns above 2x = %s', async (mode, enabled, warns) => {
    h.mode = mode
    h.enabled = enabled
    const player = await open([camera])
    player.setPlaybackRate(2)
    expect(player.showSpeedWarning.value).toBe(false)
    player.setPlaybackRate(3)
    expect(player.showSpeedWarning.value).toBe(warns)
  })

  it('is for recordings only', async () => {
    const player = await open([camera], { mode: 'live' })
    player.setPlaybackRate(3)
    expect(player.showSpeedWarning.value).toBe(false)
  })
})
