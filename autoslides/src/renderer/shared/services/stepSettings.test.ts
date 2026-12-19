import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ extractedWith: null as number | null, readMetadata: vi.fn() }))
vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }))
vi.mock('./slideMetadataClient', () => ({ readExtractionSsimThreshold: h.readMetadata }))

import { configStore } from './configStore'
import { readExtractionSettings, readPostProcessingSettings, readTaskSpeed, ssimThresholdFor } from './stepSettings'

const prompts = vi.fn(async (distinguish: boolean) => ({ distinguish, single: 's', batch: 'b' }))

beforeEach(() => {
  vi.clearAllMocks()
  h.readMetadata.mockImplementation(async () => h.extractedWith)
  h.extractedWith = null
  vi.stubGlobal('window', { electronAPI: { ai: { getClassificationPrompts: prompts } } })
  Object.assign(configStore, {
    taskSpeed: 10,
    enableAIFiltering: true,
    distinguishMaybeSlide: true,
    enableAutoCropAIFilteredEdit: true,
    slideExtraction: {
      ssimPresetMode: 'adaptive',
      ssimThreshold: 0.95,
      pHashThreshold: 10,
      pHashExclusionList: [
        { id: 'a', name: 'A', pHash: '0', createdAt: 0, isPreset: true, isEnabled: false },
        { id: 'b', name: 'B', pHash: '1', createdAt: 0 },
      ],
      autoCropDetectorMode: 'canny_only',
      autoCrop: { marginFrac: 0.02 },
    },
    aiFiltering: { classifierMode: 'llm', serviceType: 'custom', batchSize: 4, mlThresholds: { trustLow: 0.5, trustHigh: 0.9, slideCheckLow: 0.2 } },
  })
})

describe('the SSIM threshold of an extraction', () => {
  it('comes from its own classrooms when adaptive, never from the stored number', () => {
    expect(readExtractionSettings([{ name: '综教A101' }]).ssimThreshold).toBe(0.998)
    expect(readExtractionSettings([{ name: '文萃楼B203' }]).ssimThreshold).toBe(0.9987)
    expect(readExtractionSettings(null).ssimThreshold).toBe(0.9987)
  })

  it('is the preset\'s value, or the typed one for Custom', () => {
    expect(ssimThresholdFor({ ssimPresetMode: 'strict', ssimThreshold: 0.95 }, [{ name: '综教A101' }])).toBe(0.999)
    expect(ssimThresholdFor({ ssimPresetMode: 'custom', ssimThreshold: 0.95 }, null)).toBe(0.95)
  })
})

describe('a post-processing run', () => {
  it('keeps the settings it started with', async () => {
    const reading = readPostProcessingSettings('/out/slides_a')
    // Saved while the run was still being prepared.
    configStore.distinguishMaybeSlide = false
    configStore.slideExtraction.autoCrop.marginFrac = 0.5
    configStore.aiFiltering.classifierMode = 'ml'
    const run = await reading
    expect(prompts).toHaveBeenCalledWith(true)
    // The prompt and the crop step agree on whether there is a third class.
    expect(run.classifier).toMatchObject({ mode: 'llm', distinguishMaybeSlide: true, prompts: { distinguish: true } })
    expect(run.config.distinguishMaybeSlide).toBe(true)
    expect(run.autoCrop).toMatchObject({ mode: 'canny_only', canny: { marginFrac: 0.02 } })
    expect(run.config.exclusionList.map((item) => item.name)).toEqual(['B'])
    // Plain data: these cross IPC and worker boundaries.
    expect(() => structuredClone(run)).not.toThrow()

    const next = await readPostProcessingSettings('/out/slides_a')
    expect(next.classifier).toMatchObject({ mode: 'ml', distinguishMaybeSlide: false, prompts: undefined })
    expect(next.autoCrop).toBeNull()
  })

  it('compares duplicates with the threshold the folder was extracted with', async () => {
    h.extractedWith = 0.998
    expect((await readPostProcessingSettings('/out/a')).config.duplicateSSIMCheck?.ssimThreshold).toBe(0.998)
    h.extractedWith = null
    expect((await readPostProcessingSettings('/out/a')).config.duplicateSSIMCheck?.ssimThreshold).toBe(0.9987)
  })

  it('can only classify, and one image at a time', async () => {
    const { config } = await readPostProcessingSettings('/out/a', { aiOnly: true, oneByOne: true })
    expect(config).toMatchObject({ enableDuplicateRemoval: false, enableExclusionList: false, duplicateSSIMCheck: undefined, aiBatchSize: 1 })
  })
})

it('reads the task speed anew at each start', () => {
  expect(readTaskSpeed()).toBe(10)
  configStore.taskSpeed = 5
  expect(readTaskSpeed()).toBe(5)
})
