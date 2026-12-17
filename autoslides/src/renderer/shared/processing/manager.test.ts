import { describe, expect, it, vi } from 'vitest'

vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }))
vi.mock('./pipeline', () => ({
  SlideExtractionPipeline: class {
    destroy = vi.fn()
    constructor(readonly mode: string, readonly instanceId?: string) {}
  },
}))

import { slideExtractionManager } from './manager'

describe('SlideExtractionManager.getPipeline', () => {
  it('reuses an instance in the same mode and replaces it in the other', () => {
    const live = slideExtractionManager.getPipeline('live', 'tab-1')
    expect(slideExtractionManager.getPipeline('live', 'tab-1')).toBe(live)
    const recorded = slideExtractionManager.getPipeline('recorded', 'tab-1')
    expect(recorded).not.toBe(live)
    expect(recorded.mode).toBe('recorded')
    expect(live.destroy).toHaveBeenCalled()
    expect(slideExtractionManager.getPipeline('recorded', 'tab-1')).toBe(recorded)
  })
})
