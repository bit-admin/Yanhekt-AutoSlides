// A job of the Task or Download list says when the built-in AI was busy, and
// the line above the list shows it for the latest finished job only.
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }))
vi.mock('./authService', () => ({ tokenManager: { getToken: () => 't' } }))
vi.mock('./slideMetadataClient', () => ({ readExtractionSsimThreshold: async () => null, recordPostProcessing: async () => {} }))
vi.mock('@shared/autoCrop', () => ({ createInPlaceAutoCropper: () => ({ crop: async () => false, destroy() {} }) }))
vi.mock('@shared/postProcessing/imageSources', () => ({
  createSlideExtractionDataSource: () => ({
    readForPHash: async () => null,
    readForAI: async () => 'AAAA',
    moveToTrash: async () => true,
  }),
}))

import { configStore } from './configStore'
import { latestBusyJob, PostProcessingService, type PostProcessJob } from './postProcessingService'

async function run(serviceType: string, answer: { success: boolean; error?: string; errorKind?: string; result?: unknown }) {
  vi.stubGlobal('window', {
    electronAPI: {
      ai: { getClassificationPrompts: async () => ({ distinguish: true, single: 's', batch: 'b' }) },
    },
  })
  Object.assign(configStore, {
    slideExtraction: { enableDuplicateRemoval: false, enableExclusionList: false },
    enableAIFiltering: true,
    aiFiltering: { classifierMode: 'llm', serviceType },
  })
  const classify = async () => answer
  PostProcessingService.setClassifierFactory(() => ({ classifySingleImage: classify, classifyMultipleImages: classify }) as never)
  const id = PostProcessingService.addJob(`task-${Math.random()}`, '/out/slides_x', ['Slide_001.png', 'Slide_002.png'])
  await vi.waitFor(() => expect(PostProcessingService.getJob(id)?.status).toBe('completed'))
  return PostProcessingService.getJob(id)!
}

afterEach(() => vi.unstubAllGlobals())

describe('post-processing jobs and a busy built-in AI', () => {
  it.each([
    ['rate_limited', 'HTTP 429: x'],
    ['server_error', 'HTTP 502: x'],
  ])('flags a run the built-in AI refused with %s', async (errorKind, error) => {
    const job = await run('builtin', { success: false, error, errorKind })
    expect(job.builtinAiBusy).toBe(true)
    expect(job.progress.failed).toBe(2)
  })

  it('does not flag another service, a pause or a run that worked', async () => {
    expect((await run('custom', { success: false, error: 'HTTP 429: x', errorKind: 'rate_limited' })).builtinAiBusy).toBe(false)
    expect((await run('builtin', { success: false, error: 'HTTP 503: x', errorKind: 'ai_paused' })).builtinAiBusy).toBe(false)
    expect((await run('builtin', { success: true, result: { image_0: 'slide', image_1: 'slide' } })).builtinAiBusy).toBe(false)
  })

  it('shows busy for the latest finished job only, until a later run works or it is dismissed', () => {
    const job = (completedAt: number | undefined, builtinAiBusy?: boolean) => ({ completedAt, builtinAiBusy }) as PostProcessJob
    const busy = job(10, true)
    expect(latestBusyJob([])).toBeUndefined()
    expect(latestBusyJob([job(5, false), busy])).toBe(busy)
    expect(latestBusyJob([busy, job(undefined)])).toBe(busy)
    expect(latestBusyJob([busy, job(20, false)])).toBeUndefined()
    busy.builtinAiBusy = false
    expect(latestBusyJob([busy])).toBeUndefined()
  })
})
