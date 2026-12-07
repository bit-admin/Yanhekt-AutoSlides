import { describe, expect, it, vi } from 'vitest'
import { runAIPhase } from './phase3AI'
import { builtinAiStatus, setBuiltinAiStatus } from '@shared/services/builtinAiStatus'
import type { PipelineDataSource, PostProcessingConfig, PostProcessingContext } from './types'

vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }))

const files = Array.from({ length: 10 }, (_, i) => `Slide_${String(i + 1).padStart(3, '0')}.png`)
const config = { aiBatchSize: 4, aiImageResizeWidth: 768, aiImageResizeHeight: 432, distinguishMaybeSlide: false } as PostProcessingConfig
const dataSource: PipelineDataSource = {
  readForPHash: async () => null,
  readForAI: async () => 'AAAA',
  moveToTrash: async () => true,
}

describe('runAIPhase, built-in AI paused', () => {
  it('stops at the first ai_paused answer, sends nothing more, and marks the status paused', async () => {
    setBuiltinAiStatus({ state: 'available', model: 'm', notice: null, blocked: false })
    const classifyMultipleImages = vi.fn(async () => ({ success: false, error: 'HTTP 503: paused', errorKind: 'ai_paused' as const }))
    const ctx: PostProcessingContext = {
      classifier: { classifySingleImage: vi.fn(), classifyMultipleImages } as never,
    }
    const result = await runAIPhase({ files, config, token: 't' }, dataSource, ctx, () => {})
    expect(classifyMultipleImages).toHaveBeenCalledTimes(1)
    expect(result.failed.map((f) => f.filename)).toEqual(files)
    expect(result.failed.every((f) => f.errorKind === 'ai_paused' && f.errorType === 'service_unavailable')).toBe(true)
    expect(result.aiNotSlide).toEqual([])
    expect(builtinAiStatus.value.state).toBe('paused')
  })
})
