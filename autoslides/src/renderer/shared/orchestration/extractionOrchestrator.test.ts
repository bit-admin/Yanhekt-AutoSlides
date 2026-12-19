import { beforeEach, describe, expect, it, vi } from 'vitest'

const pp = vi.hoisted(() => ({
  addJob: vi.fn(() => 'job-1'),
  abortJob: vi.fn(),
  getJob: vi.fn(() => ({ id: 'job-1', status: 'processing' })),
  subscribe: vi.fn(() => () => {}),
}))

vi.mock('@shared/services/postProcessingService', () => ({ PostProcessingService: pp }))
vi.mock('@shared/services/configStore', () => ({ configStore: { slideExtraction: { enablePngColorReduction: false } } }))
vi.mock('@shared/services/slideMetadataClient', () => ({ recordRecordedExtraction: async () => {} }))
vi.mock('@shared/services/slideTimelineClient', () => ({ ensureRecordedHostFields: async () => {} }))
vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }))

import { ExtractionOrchestrator } from './extractionOrchestrator'
import type { DownloadItem } from '@shared/services/downloadService'

let releaseList: (files: string[]) => void
const cancelExtraction = vi.fn(async () => true)
const runExtraction = vi.fn()
const listSlides = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  runExtraction.mockResolvedValue({ success: true, slideCount: 1, slidesDir: '/out/slides_a' })
  listSlides.mockImplementation(() => new Promise<string[]>((resolve) => { releaseList = resolve }))
  vi.stubGlobal('window', {
    electronAPI: {
      qtExtractor: {
        runExtraction,
        cancelExtraction,
        onProgress: () => {},
        onSlidesExtracted: () => {},
      },
      slideExtraction: {
        listSlides,
      },
    },
  })
})

const makeItem = (): DownloadItem =>
  ({
    id: 'item-1',
    videoType: 'screen',
    status: 'completed',
    extractionStatus: 'pending',
    autoPostProcessAfter: true,
    ssimThreshold: 0.99,
    extractionEnableDownsampling: true,
    extractionDownsampleWidth: 480,
    extractionDownsampleHeight: 270,
    extractorOutputDir: '/out',
  }) as unknown as DownloadItem

const runOne = (orchestrator: ExtractionOrchestrator, item: DownloadItem) =>
  (orchestrator as unknown as { runOne(item: DownloadItem, path: string): Promise<void> }).runOne(item, '/out/a.mp4')
const settle = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve()
}

describe('cancelling a download while its slides are post-processed', () => {
  it('queues no post-processing when cancelled while the slides were being listed', async () => {
    const orchestrator = new ExtractionOrchestrator()
    const item = makeItem()
    orchestrator.setJobProvider(() => [item])
    const run = runOne(orchestrator, item)
    await settle()
    expect(item.extractionStatus).toBe('extracting')

    // The item is extracting as far as the queue knows; cancelling it now
    // lands while listSlides is still out.
    await orchestrator.cancelExtraction(item.id)
    releaseList(['Slide_1.png'])
    await run

    expect(item.extractionStatus).toBe('cancelled')
    expect(pp.addJob).not.toHaveBeenCalled()
  })

  it('stops the post-processing job of a cancelled item', async () => {
    const orchestrator = new ExtractionOrchestrator()
    const item = makeItem()
    orchestrator.setJobProvider(() => [item])
    const run = runOne(orchestrator, item)
    await settle()
    releaseList(['Slide_1.png'])
    await run
    expect(item.extractionStatus).toBe('post_processing')
    expect(item.postProcessJobId).toBe('job-1')

    await orchestrator.cancelExtraction(item.id)
    expect(item.extractionStatus).toBe('cancelled')
    expect(pp.abortJob).toHaveBeenCalledWith('job-1')
  })
})

describe('a run that gave no slides', () => {
  const settled = async (patch: Partial<DownloadItem> = {}) => {
    const orchestrator = new ExtractionOrchestrator()
    const item = { ...makeItem(), ...patch } as DownloadItem
    orchestrator.setJobProvider(() => [item])
    await runOne(orchestrator, item)
    return item
  }

  it('shows the reason the Extractor gave', async () => {
    runExtraction.mockResolvedValue({ success: false, error: 'Failed to open video for analysis' })
    const item = await settled()
    expect(item.extractionStatus).toBe('error')
    expect(item.extractionError).toBe('Failed to open video for analysis')
  })

  it('does not go on with a folder an earlier run left on the item', async () => {
    runExtraction.mockResolvedValue({ success: false, error: 'Video file not found: /out/a.mp4' })
    const item = await settled({ slidesDir: '/out/slides_old' })
    expect(item.extractionStatus).toBe('error')
    expect(item.extractionError).toBe('Video file not found: /out/a.mp4')
    expect(listSlides).not.toHaveBeenCalled()
  })

  it('is cancelled, not failed, when the run was cancelled', async () => {
    runExtraction.mockResolvedValue({ success: false, cancelled: true })
    const item = await settled()
    expect(item.extractionStatus).toBe('cancelled')
    expect(item.extractionError).toBeFalsy()
  })

  it('reports a broken IPC call and a success without a folder', async () => {
    runExtraction.mockRejectedValue(new Error('IPC closed'))
    expect((await settled()).extractionError).toBe('IPC closed')
    runExtraction.mockResolvedValue({ success: true, slideCount: 0, slidesDir: '' })
    expect((await settled()).extractionError).toBe('Extractor did not report a slides directory')
  })
})

describe('the extraction worker', () => {
  it('settles a failed download behind one that is still downloading', async () => {
    const orchestrator = new ExtractionOrchestrator()
    const running = { ...makeItem(), id: 'item-1', status: 'downloading' } as DownloadItem
    const failed = { ...makeItem(), id: 'item-2', status: 'error', error: 'Network error' } as DownloadItem
    orchestrator.setJobProvider(() => [running, failed])
    orchestrator.notifyChange()
    await settle()

    expect(failed.extractionStatus).toBe('cancelled')
    expect(running.extractionStatus).toBe('pending')
  })
})
