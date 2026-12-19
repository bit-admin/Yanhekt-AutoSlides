import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

const h = vi.hoisted(() => ({
  run: vi.fn(),
  stop: vi.fn(),
  record: vi.fn(),
  ensureDirectory: vi.fn(async () => undefined),
}))

vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }))
vi.mock('@shared/processing', () => ({ slideExtractionManager: { run: h.run, remove: vi.fn() } }))
vi.mock('@shared/services/ssimThresholdService', () => ({
  SSIM_PRESET_VALUES: { normal: 0.9987 },
  ssimThresholdService: {
    setCurrentClassrooms: vi.fn(),
    getThresholdValue: (_preset: string, rooms: { name: string }[]) => (rooms.some((r) => r.name.includes('综教')) ? 0.998 : 0.9987),
  },
}))
vi.mock('@shared/services/slideMetadataClient', () => ({ recordRecordedExtraction: h.record }))
vi.mock('@shared/services/configStore', () => ({ configStore: { outputDirectory: '/out', slideExtraction: { ssimPresetMode: 'adaptive', ssimThreshold: 0.999 } } }))
vi.mock('@features/course/liveSessionIds', () => ({
  knownLiveCourseNumber: vi.fn(), rememberLiveSessionId: vi.fn(), resolveLiveSessionId: vi.fn(),
}))

import { useSlideExtraction, type ExtractionLecture } from './useSlideExtraction'

const RECORDED: ExtractionLecture = {
  courseTitle: '泛函分析', sessionTitle: '第4周 星期一 第4大节', courseId: '80101', sessionId: '900101', source: { classrooms: ['明理楼A302'] },
}
const handle = () => ({ stop: h.stop, getStatus: () => ({ isRunning: true, slideCount: 0, verificationState: 'none', currentVerification: 0 }) })

function extraction(mode: { value: 'live' | 'recorded' }, resolveLecture: () => Promise<ExtractionLecture | null>) {
  return useSlideExtraction({
    mode: () => mode.value, course: ref(null), session: ref(null), currentPlaybackRate: ref(2), resolveLecture: vi.fn(resolveLecture),
  })
}
const switchTo = async (e: ReturnType<typeof extraction>, on: boolean) => {
  e.isSlideExtractionEnabled.value = on
  await e.toggleSlideExtraction()
}
const folder = () => (h.run.mock.lastCall?.[0] as { outputPath: string }).outputPath

beforeEach(() => {
  vi.clearAllMocks()
  h.run.mockImplementation(async () => handle())
  vi.stubGlobal('window', { electronAPI: { slideExtraction: { ensureDirectory: h.ensureDirectory } } })
})

describe('useSlideExtraction with a looked-up lecture', () => {
  it('names a recording by course and session', async () => {
    await switchTo(extraction({ value: 'recorded' }, async () => RECORDED), true)
    expect(folder()).toBe('/out/slides_泛函分析_第4周_星期一_第4大节__c80101s900101')
    expect(h.run.mock.lastCall?.[0]).toMatchObject({ mode: 'recorded', initialPlaybackRate: 2 })
    expect(h.record).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'recorded' }))
  })

  it('knows the folder name by the time the run reports itself running', async () => {
    const e = extraction({ value: 'recorded' }, async () => RECORDED)
    let atRun: string | null = null
    h.run.mockImplementation(async () => { atRun = e.slidesFolderName.value; return handle() })
    expect(e.slidesFolderName.value).toBeNull()
    await switchTo(e, true)
    expect(atRun).toBe('slides_泛函分析_第4周_星期一_第4大节__c80101s900101')
  })

  it('names a live class with its broadcast id too, at 1x', async () => {
    await switchTo(extraction({ value: 'live' }, async () => ({ ...RECORDED, liveId: '760101' })), true)
    expect(folder()).toBe('/out/slides_泛函分析_第4周_星期一_第4大节__c80101s900101l760101')
    expect(h.run.mock.lastCall?.[0]).toMatchObject({ mode: 'live', courseInfo: { mode: 'live' }, initialPlaybackRate: 1 })
    expect(h.record).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'live', trigger: 'watch' }))
  })

  it('marks a live class without a broadcast id, and leaves the session id out of the name', async () => {
    await switchTo(extraction({ value: 'live' }, async () => RECORDED), true)
    expect(folder()).toBe('/out/slides_泛函分析_第4周_星期一_第4大节_直播__c80101')
    const bare = { ...RECORDED, courseId: '', sessionId: '', sessionTitle: '2026-12-17 第11-13节' }
    await switchTo(extraction({ value: 'live' }, async () => bare), true)
    expect(folder()).toBe('/out/slides_泛函分析_2026-12-17_第11-13节_直播')
  })

  it('reads the mode at each start, and empties the gallery when it changed', async () => {
    const mode = { value: 'live' as 'live' | 'recorded' }
    const e = extraction(mode, async () => RECORDED)
    await switchTo(e, true)
    e.extractedSlides.value = [{ id: '1' } as never]
    await switchTo(e, false)
    await switchTo(e, true)
    expect(e.extractedSlides.value).toHaveLength(1)
    await switchTo(e, false)
    mode.value = 'recorded'
    await switchTo(e, true)
    expect(e.extractedSlides.value).toHaveLength(0)
    expect(h.run.mock.lastCall?.[0]).toMatchObject({ mode: 'recorded' })
  })

  it('runs with the threshold of its own classrooms and records that one, not the stored one', async () => {
    const threshold = () => (h.run.mock.lastCall?.[0] as { settings: { ssimThreshold: number } }).settings.ssimThreshold
    await switchTo(extraction({ value: 'recorded' }, async () => ({ ...RECORDED, source: { classrooms: ['综教B101'] } })), true)
    expect(threshold()).toBe(0.998)
    expect(h.record).toHaveBeenLastCalledWith(expect.objectContaining({ ssimThreshold: 0.998 }))
    await switchTo(extraction({ value: 'recorded' }, async () => RECORDED), true)
    expect(threshold()).toBe(0.9987)
    expect(h.record).toHaveBeenLastCalledWith(expect.objectContaining({ ssimThreshold: 0.9987 }))
  })

  it('does not run when switched off during the lookup', async () => {
    let answer: (lecture: ExtractionLecture) => void = () => undefined
    const e = extraction({ value: 'live' }, () => new Promise((resolve) => { answer = resolve }))
    const starting = switchTo(e, true)
    await switchTo(e, false)
    answer(RECORDED)
    await starting
    expect(h.run).not.toHaveBeenCalled()
    expect(e.isSlideExtractionEnabled.value).toBe(false)
  })

  it('stops a run that finished starting after it was switched off', async () => {
    let started: (value: unknown) => void = () => undefined
    h.run.mockImplementation(() => new Promise((resolve) => { started = resolve }))
    const e = extraction({ value: 'live' }, async () => RECORDED)
    const starting = switchTo(e, true)
    await vi.waitFor(() => expect(h.run).toHaveBeenCalled())
    await switchTo(e, false)
    started(handle())
    await starting
    expect(h.stop).toHaveBeenCalledTimes(1)
    expect(e.slideExtractorInstance.value).toBeNull()
  })

  it('goes back off when the lecture cannot be looked up', async () => {
    const e = extraction({ value: 'live' }, async () => null)
    await switchTo(e, true)
    expect(e.isSlideExtractionEnabled.value).toBe(false)
    expect(h.run).not.toHaveBeenCalled()
  })
})
