import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { computed, nextTick, ref, shallowRef } from 'vue'

vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }))

import { configStore } from '@shared/services/configStore'
import { usePerformanceOptimization } from './usePerformanceOptimization'

const power = { preventSleep: vi.fn(async () => {}), allowSleep: vi.fn(async () => {}) }

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  vi.stubGlobal('window', { electronAPI: { powerManagement: power } })
  vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} })
  vi.stubGlobal('navigator', {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const player = () => usePerformanceOptimization({
  mode: 'recorded', videoPlayer: ref(null), hls: shallowRef(null), currentPlaybackRate: ref(1), shouldVideoMute: computed(() => false), powerHolderId: 'tab',
})

it('turns sleep prevention on and off for a video that is already playing', async () => {
  configStore.preventSystemSleep = false
  const perf = player()
  await perf.requestPowerManagement()
  expect(power.preventSleep).not.toHaveBeenCalled()

  configStore.preventSystemSleep = true
  await nextTick()
  expect(power.preventSleep).toHaveBeenCalledWith('tab')

  configStore.preventSystemSleep = false
  await nextTick()
  expect(power.allowSleep).toHaveBeenCalledWith('tab')
  await perf.cleanupAll()
})

it('holds nothing for a video that is paused', async () => {
  configStore.preventSystemSleep = false
  const perf = player()
  await perf.requestPowerManagement()
  await perf.releasePowerManagement()
  configStore.preventSystemSleep = true
  await nextTick()
  expect(power.preventSleep).not.toHaveBeenCalled()
  await perf.cleanupAll()
})
