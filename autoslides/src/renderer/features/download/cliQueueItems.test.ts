import { describe, expect, it } from 'vitest'
import type { DownloadItem } from '@shared/services/downloadService'
import type { PostProcessJob } from '@shared/services/postProcessingService'
import { aiCancellable, extractionCancellable, isCliItem, listed, snapshot, type CliItem } from './cliQueueItems'

const item = (over: Partial<DownloadItem> & Pick<DownloadItem, 'id' | 'videoType'>): DownloadItem => ({
  name: `${over.videoType}_课程-第1讲`,
  courseTitle: '课程',
  sessionTitle: '第1讲',
  sessionId: '850101',
  courseId: '70101',
  status: 'queued',
  progress: 0,
  addedAt: 1,
  ...over,
})

const yanhe2 = { account: 'a', courseId: '9001', subId: '9101' }

describe('the Download panel rows the command line sees', () => {
  const queue: DownloadItem[] = [
    item({ id: 'screen', videoType: 'screen' }),
    item({ id: 'camera', videoType: 'camera' }),
    item({ id: 'audio', videoType: 'audio' }),
    // Yanhe 2.0 recordings of a lecture Yanhekt also has: same session id, other source.
    item({ id: 'y2-screen', videoType: 'screen', sessionId: '850102', yanhe2 }),
    item({ id: 'y2-camera', videoType: 'camera', sessionId: '850102', yanhe2 }),
    item({ id: 'y2-audio', videoType: 'audio', sessionId: '850102', yanhe2 }),
    // A Yanhe 2.0 lecture with no Yanhekt session.
    item({ id: 'y2-only', videoType: 'screen', sessionId: '', yanhe2 }),
    item({ id: 'y2-subtitles', videoType: 'subtitles', sessionId: '850102', yanhe2 }),
  ]

  it('are the recordings of both sites and Yanhe 2.0 subtitles, never Developer media', () => {
    const dev = item({ id: 'dev', videoType: 'screen', devMedia: { url: 'https://example.invalid/a.mp4', account: 'a', outputName: 'a' } } as Partial<DownloadItem> & Pick<DownloadItem, 'id' | 'videoType'>)
    expect([...queue, dev].filter(isCliItem).map((i) => i.id)).toEqual(['screen', 'camera', 'audio', 'y2-screen', 'y2-camera', 'y2-audio', 'y2-only', 'y2-subtitles'])
  })

  it('say which site a row comes from, with its Yanhe 2.0 ids', () => {
    const row = listed(item({ id: 'y', videoType: 'screen', sessionId: '', yanhe2 }) as CliItem)
    expect(row).toMatchObject({ source: 'yanhe2', sessionId: '', yanhe2: { courseId: '9001', sessionId: '9101' } })
  })

  it('are told as plain values', () => {
    const row = listed(item({ id: 'a', videoType: 'screen', sessionId: 850101 as unknown as string, courseId: 70101 as unknown as string, status: 'error', error: 'HTTP 500' }) as CliItem)
    expect(row).toEqual({
      itemId: 'a',
      state: 'error',
      progress: 0,
      error: 'HTTP 500',
      kind: 'screen',
      source: 'yanhekt',
      yanhe2: null,
      name: 'screen_课程-第1讲',
      sessionId: '850101',
      courseId: '70101',
      courseTitle: '课程',
      sessionTitle: '第1讲',
      addedAt: 1,
      completedAt: null,
      extraction: null,
    })
  })

  it('tell the file a finished download wrote, and only then', () => {
    expect(snapshot('a', item({ id: 'a', videoType: 'screen', status: 'completed', progress: 100, filePath: '/then/a.mp4' }))).toEqual({
      itemId: 'a', state: 'completed', progress: 100, filePath: '/then/a.mp4', extraction: null,
    })
    expect(snapshot('a', item({ id: 'a', videoType: 'screen', status: 'downloading', filePath: '/then/a.mp4' })).filePath).toBeUndefined()
  })

  it('reads a row that left the list as removed', () => {
    expect(snapshot('gone', undefined)).toEqual({ itemId: 'gone', state: 'removed', progress: 0, extraction: null })
  })
})

const job = (over: Omit<Partial<PostProcessJob>, 'progress'> & { progress?: Partial<PostProcessJob['progress']> } = {}): PostProcessJob => ({
  id: 'pp_1',
  taskId: 'a',
  outputPath: '/out/slides_a',
  imageFiles: ['Slide_1.png'],
  status: 'processing',
  errors: [],
  createdAt: 1,
  classifierMode: 'llm',
  ...over,
  progress: {
    phase: 'phase3',
    currentIndex: 12,
    total: 80,
    duplicatesRemoved: 3,
    excludedRemoved: 1,
    aiFiltered: 4,
    failed: 0,
    retrying: 0,
    ...over.progress,
  },
})

describe('the slide extraction the command line sees on a row', () => {
  const extracting = (over: Partial<DownloadItem> = {}): DownloadItem =>
    item({ id: 'a', videoType: 'screen', status: 'completed', progress: 100, extractionStatus: 'extracting', extractionProgress: 42, ...over })

  it('is null when none was taken', () => {
    expect(snapshot('a', item({ id: 'a', videoType: 'screen' })).extraction).toBeNull()
    expect(snapshot('a', item({ id: 'a', videoType: 'screen', extractionStatus: 'none' })).extraction).toBeNull()
  })

  it('tells the state, progress and slides folder', () => {
    expect(snapshot('a', extracting({ slidesDir: '/out/slides_a' })).extraction).toEqual({
      state: 'extracting', progress: 42, slidesDir: '/out/slides_a', postProcessing: null,
    })
  })

  it('tells the post-processing phase, counts and whether the AI phase can be cancelled', () => {
    const update = snapshot('a', extracting({ extractionStatus: 'post_processing', extractionProgress: 100 }), () => job())
    expect(update.extraction?.postProcessing).toEqual({
      state: 'running',
      phase: 'ai',
      done: 12,
      total: 80,
      removed: { duplicates: 3, excluded: 1, ai: 4 },
      failed: 0,
      aiCancellable: true,
      aiCancelRequested: false,
    })
  })

  it('says a failed post-processing job\'s first error, and no running phase once it ended', () => {
    const failed = job({ status: 'failed', errors: [{ filename: '*', errorType: 'unknown', message: 'boom', retryCount: 0 }], progress: { phase: 'completed' } })
    expect(snapshot('a', extracting({ extractionStatus: 'error' }), () => failed).extraction?.postProcessing).toMatchObject({
      state: 'failed', phase: null, done: 0, total: 0, aiCancellable: false, error: 'boom',
    })
  })

  it('offers the AI Cancel only where the panel does: an LLM classifier running phase 3, not asked yet', () => {
    expect(aiCancellable(job())).toBe(true)
    expect(aiCancellable(job({ classifierMode: 'ml' }))).toBe(false)
    expect(aiCancellable(job({ progress: { phase: 'phase1' } }))).toBe(false)
    expect(aiCancellable(job({ status: 'queued' }))).toBe(false)
    expect(aiCancellable(job({ cancelRequested: true }))).toBe(false)
    expect(aiCancellable(undefined)).toBe(false)
  })

  it('offers the extraction Cancel only where the panel does', () => {
    expect(extractionCancellable(extracting())).toBe(true)
    expect(extractionCancellable(extracting({ extractionStatus: 'normalizing' }))).toBe(true)
    expect(extractionCancellable(extracting({ extractionStatus: 'pending', status: 'downloading' }))).toBe(true)
    // The strip is hidden for a waiting extraction whose download failed.
    expect(extractionCancellable(extracting({ extractionStatus: 'pending', status: 'error' }))).toBe(false)
    // Post-processing has its own Cancel, on AI filtering.
    expect(extractionCancellable(extracting({ extractionStatus: 'post_processing' }))).toBe(false)
    expect(extractionCancellable(extracting({ extractionStatus: 'completed' }))).toBe(false)
  })
})
