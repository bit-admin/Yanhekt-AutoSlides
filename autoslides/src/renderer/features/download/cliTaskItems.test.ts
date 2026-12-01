import { describe, expect, it } from 'vitest'
import type { TaskItem } from '@shared/services/taskQueueService'
import { listedTask, taskRemovable, taskSnapshot } from './cliTaskItems'

const task = (over: Partial<TaskItem> = {}): TaskItem => ({
  id: 't1',
  name: 'slides_课程-第1讲',
  courseTitle: '课程',
  sessionTitle: '第1讲',
  sessionId: '850101',
  courseId: '70101',
  status: 'queued',
  progress: 0,
  createdAt: 1,
  ...over,
})

describe('the Task panel rows the command line sees', () => {
  it('tells a task that left the list as removed', () => {
    expect(taskSnapshot('gone', undefined, undefined)).toEqual({ taskId: 'gone', state: 'removed', progress: 0, slidesDir: null, postProcessing: null })
  })

  it('tells the slides folder once the task noted it', () => {
    expect(taskSnapshot('t1', task({ status: 'completed', progress: 100, outputPath: '/out/slides_a' }), undefined)).toEqual({
      taskId: 't1', state: 'completed', progress: 100, slidesDir: '/out/slides_a', postProcessing: null,
    })
  })

  it('says which kind of task and site a row is, with plain ids', () => {
    expect(listedTask(task({ courseId: 'unknown' }), undefined)).toMatchObject({ kind: 'playback', source: 'yanhekt', yanhe2: null, courseId: null })
    const saved = listedTask(task({ external: true, sessionId: '', courseId: '', yanhe2Lecture: { courseId: '9001', subId: '9101' } }), undefined)
    expect(saved).toMatchObject({ kind: 'server_slides', source: 'yanhe2', yanhe2: { courseId: '9001', sessionId: '9101' }, sessionId: '', courseId: null })
  })

  it('offers Remove on every task but a running one', () => {
    expect(taskRemovable(task({ status: 'in_progress' }))).toBe(false)
    expect(taskRemovable(task({ status: 'error' }))).toBe(true)
  })
})
