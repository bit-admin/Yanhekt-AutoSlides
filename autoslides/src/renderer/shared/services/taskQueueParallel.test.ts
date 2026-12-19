import { beforeEach, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

const runTask = vi.hoisted(() => vi.fn(() => new Promise<void>(() => {})))
vi.mock('@shared/utils/logger', () => ({ createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }) }))
vi.mock('./postProcessingService', () => ({ PostProcessingService: { getJob: () => undefined } }))
vi.mock('@shared/orchestration/taskCoordinator', () => ({
  TaskCoordinator: { runTask, pauseTask: vi.fn() }, isTaskCancelled: () => false,
}))

import { configStore } from './configStore'
import { TaskQueue } from './taskQueueService'

const running = () => TaskQueue.tasks.filter((task) => task.status === 'in_progress').length

beforeEach(() => { configStore.parallelTasks = 1 })

it('starts waiting tasks at once when Parallel Tasks is raised, and stops none when it is lowered', async () => {
  for (const n of [1, 2, 3]) {
    TaskQueue.addToQueue({ name: `T${n}`, courseTitle: 'C', sessionTitle: `S${n}`, sessionId: `90000${n}`, courseId: '80101' })
  }
  configStore.parallelTasks = 2
  await nextTick()
  // A paused list stays paused.
  expect(running()).toBe(0)

  TaskQueue.startQueue()
  expect(running()).toBe(2)
  configStore.parallelTasks = 3
  await nextTick()
  expect(running()).toBe(3)
  configStore.parallelTasks = 1
  await nextTick()
  expect(running()).toBe(3)
})
