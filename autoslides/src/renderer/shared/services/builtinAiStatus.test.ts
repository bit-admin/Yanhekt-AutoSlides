import { beforeEach, describe, expect, it } from 'vitest'
import {
  builtinAiRunPaused,
  builtinAiStatus,
  markBuiltinAiAnswered,
  markBuiltinAiPaused,
  setBuiltinAiStatus
} from './builtinAiStatus'
import { configStore } from './configStore'

const store = configStore as unknown as Record<string, unknown>

beforeEach(() => {
  setBuiltinAiStatus({ state: 'available', model: 'm', notice: null, blocked: false })
  store.enableAIFiltering = true
  store.aiFiltering = { classifierMode: 'llm', serviceType: 'builtin' }
})

describe('builtinAiStatus', () => {
  it('a run the built-in AI answers clears a paused status and its notice', () => {
    setBuiltinAiStatus({ state: 'paused', model: 'm', notice: { en: 'Back soon', zh: '稍后恢复' }, blocked: false })
    expect(builtinAiRunPaused.value).toBe(true)
    markBuiltinAiAnswered()
    expect(builtinAiStatus.value).toEqual({ state: 'available', model: 'm', notice: null, blocked: false })
    expect(builtinAiRunPaused.value).toBe(false)
  })

  it('a custom service answering leaves the built-in AI paused', () => {
    markBuiltinAiPaused()
    store.aiFiltering = { classifierMode: 'llm', serviceType: 'custom' }
    markBuiltinAiAnswered()
    expect(builtinAiStatus.value.state).toBe('paused')
  })

  it('changes nothing unless paused', () => {
    setBuiltinAiStatus({ state: 'unreachable', model: '', notice: null, blocked: true })
    markBuiltinAiAnswered()
    expect(builtinAiStatus.value.state).toBe('unreachable')
  })
})
