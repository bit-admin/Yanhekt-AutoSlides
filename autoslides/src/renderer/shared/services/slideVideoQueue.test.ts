import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SLIDE_VIDEO_OPTIONS } from '@common/slideVideo'

vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }))
vi.mock('@shared/overrideRegistry', () => ({ overrides: {} }))

interface Pending { jobId: string; resolve: () => void; reject: (error: Error) => void }

let pending: Pending[]
let progressListener: ((progress: { jobId?: string; percent: number; phase: string }) => void) | null
let make: ReturnType<typeof vi.fn>

const target = (n: number) => ({ key: `k${n}`, displayName: `Lecture ${n}`, slidesFolder: `/out/slides_${n}`, screenPath: `/out/screen_${n}.mp4`, micPath: null })

async function freshQueue() {
  vi.resetModules()
  const { SlideVideoQueue } = await import('./slideVideoQueue')
  return SlideVideoQueue
}

beforeEach(() => {
  pending = []
  progressListener = null
  make = vi.fn((request: { jobId: string; parallel: number }) =>
    new Promise<void>((resolve, reject) => pending.push({ jobId: request.jobId, resolve, reject })))
  vi.stubGlobal('window', {
    electronAPI: {
      slideVideo: {
        make,
        cancel: vi.fn(async () => true),
        onProgress: (listener: typeof progressListener) => {
          progressListener = listener
          return () => { progressListener = null }
        },
      },
    },
  })
})

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('SlideVideoQueue', () => {
  it('runs up to the chosen number at once and starts the next as one finishes', async () => {
    const queue = await freshQueue()
    queue.enqueue([target(1), target(2), target(3), target(4), target(5)], DEFAULT_SLIDE_VIDEO_OPTIONS, 2)
    expect(make).toHaveBeenCalledTimes(2)
    expect(make.mock.calls.every(([request]) => request.parallel === 2)).toBe(true)

    pending[0].resolve()
    await settle()
    expect(make).toHaveBeenCalledTimes(3)
    expect(queue.runningJobs.value).toHaveLength(2)
  })

  it('reports the whole batch: finished count as 100, running by their progress, queued as 0', async () => {
    const queue = await freshQueue()
    queue.enqueue([target(1), target(2), target(3), target(4)], DEFAULT_SLIDE_VIDEO_OPTIONS, 2)
    progressListener!({ jobId: pending[0].jobId, percent: 50, phase: 'encoding' })
    progressListener!({ jobId: pending[1].jobId, percent: 30, phase: 'encoding' })
    expect(queue.batch.value).toEqual({ total: 4, done: 0, running: 2, percent: 20 })
    expect(queue.activeJob.value).toBeNull()

    pending[0].resolve()
    await settle()
    // 100 + 30 + 0 (just started) + 0 (queued) over 4.
    expect(queue.batch.value).toEqual({ total: 4, done: 1, running: 2, percent: 32 })
  })

  it('one at a time keeps the single-video view', async () => {
    const queue = await freshQueue()
    queue.enqueue([target(1)], DEFAULT_SLIDE_VIDEO_OPTIONS)
    expect(make).toHaveBeenCalledTimes(1)
    expect(make.mock.calls[0][0].parallel).toBe(1)
    expect(queue.activeJob.value?.target.displayName).toBe('Lecture 1')
  })

  it('cancel stops every running video and drops the queued ones', async () => {
    const queue = await freshQueue()
    queue.enqueue([target(1), target(2), target(3)], DEFAULT_SLIDE_VIDEO_OPTIONS, 2)
    await queue.cancelCurrent()
    expect(window.electronAPI.slideVideo.cancel).toHaveBeenCalledOnce()
    expect(queue.cancelledCount.value).toBe(3)
    for (const run of pending) run.reject(new Error('Slide video cancelled'))
    await settle()
    expect(make).toHaveBeenCalledTimes(2)
    expect(queue.hasWork.value).toBe(false)
  })
})
