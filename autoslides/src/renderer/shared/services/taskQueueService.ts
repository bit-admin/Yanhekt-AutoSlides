import { reactive, computed, watch } from 'vue'
import { PostProcessingService, type PostProcessJob } from './postProcessingService'
import { configStore } from './configStore'
import { TaskCoordinator, type TaskContext, type Yanhe2TaskSource, isTaskCancelled } from '@shared/orchestration/taskCoordinator'
import { reduceTask, type TaskEvent } from '@shared/orchestration/taskMachine'
import { overrides } from '../overrideRegistry'
import type { SessionSnapshot } from './sessionSnapshot'
import { createLogger } from '@shared/utils/logger';
const log = createLogger('ServicesTaskQueue');

// How many tasks may run concurrently. Mirrors the main-process clamp (1–10) so
// a hand-edited config.json above the UI cap of 5 still works for power users.
const getParallelTasks = (): number => {
  const raw = configStore.parallelTasks ?? 2
  return Math.max(1, Math.min(10, raw))
}

export type TaskStatus = 'queued' | 'in_progress' | 'error' | 'completed'

export interface TaskItem {
  id: string
  name: string
  courseTitle: string
  sessionTitle: string
  sessionId: string
  courseId: string
  status: TaskStatus
  progress: number
  error?: string
  createdAt: number
  startedAt?: number
  completedAt?: number
  // Post-processing tracking
  postProcessJobId?: string
  outputPath?: string
  extractedSlideFiles?: string[]
  /** Run by its caller, not by this queue (`addExternalTask`). */
  external?: boolean
  /** The Yanhekt session to play, as it was queued; its tab is built from it. */
  session?: SessionSnapshot
  /** Played from Yanhe 2.0 rather than Yanhekt. */
  yanhe2?: Yanhe2TaskSource
  /** An external task's Yanhe 2.0 lecture (aita ids), for listing only: it is never played. */
  yanhe2Lecture?: { courseId: string; subId: string }
}

export interface TaskQueueState {
  tasks: TaskItem[]
  isProcessing: boolean
  // Tasks currently playing + extracting. Up to `parallelTasks` at once; each
  // runs in its own playback tab. Post-processing still funnels into the single
  // serial PostProcessingService queue.
  activeTaskIds: string[]
}

export type TaskQueueAddResult =
  | { added: true; item: TaskItem }
  | { added: false; existingItem: TaskItem }

class TaskQueueService {
  private state: TaskQueueState = reactive({
    tasks: [],
    isProcessing: false,
    activeTaskIds: []
  })

  constructor() {
    // A raised limit starts waiting tasks at once, as the download limit does.
    // A lowered one stops nothing: running tasks finish.
    watch(() => configStore.parallelTasks, () => this.fillSlots())
  }

  // Computed properties for easy access
  get tasks() {
    return this.state.tasks
  }

  get isProcessing() {
    return this.state.isProcessing
  }

  // First active task — kept for backward compatibility with single-task UI.
  get currentTask() {
    const id = this.state.activeTaskIds[0]
    return id ? this.state.tasks.find(task => task.id === id) ?? null : null
  }

  get activeTaskCount() {
    return this.state.activeTaskIds.length
  }

  get queuedCount() {
    return this.state.tasks.filter(task => task.status === 'queued').length
  }

  get inProgressCount() {
    return this.state.tasks.filter(task => task.status === 'in_progress').length
  }

  get completedCount() {
    return this.state.tasks.filter(task => task.status === 'completed').length
  }

  get errorCount() {
    return this.state.tasks.filter(task => task.status === 'error').length
  }

  /**
   * The single writer of a task's status/progress fields. Runs the event through
   * the pure machine and applies its patch, translating the timestamp sentinels.
   */
  private applyTask(task: TaskItem, event: TaskEvent): void {
    const patch = reduceTask(task.status, event)
    if (!patch) return
    if (patch.status !== undefined) task.status = patch.status
    if (patch.progress !== undefined) task.progress = patch.progress
    if (patch.error !== undefined) task.error = patch.error
    if (patch.startedAt === 'now') task.startedAt = Date.now()
    else if (patch.startedAt === 'clear') delete task.startedAt
    if (patch.completedAt === 'now') task.completedAt = Date.now()
  }

  private toContext(task: TaskItem): TaskContext {
    return {
      taskId: task.id,
      sessionId: task.sessionId,
      courseId: task.courseId,
      courseTitle: task.courseTitle,
      sessionTitle: task.sessionTitle,
      session: task.session,
      yanhe2: task.yanhe2
    }
  }

  // Add task to queue
  addToQueue(taskData: {
    name: string
    courseTitle: string
    sessionTitle: string
    sessionId: string
    courseId: string
    session?: SessionSnapshot
    yanhe2?: Yanhe2TaskSource
  }): TaskQueueAddResult {
    // Check if task already exists
    const existingTask = this.state.tasks.find(
      task => task.sessionId === taskData.sessionId &&
               task.name === taskData.name
    )

    if (existingTask) {
      return { added: false, existingItem: existingTask }
    }

    const newTask: TaskItem = {
      id: this.generateTaskId(),
      name: taskData.name,
      courseTitle: taskData.courseTitle,
      sessionTitle: taskData.sessionTitle,
      sessionId: taskData.sessionId,
      courseId: taskData.courseId,
      status: 'queued',
      progress: 0,
      createdAt: Date.now(),
      ...(taskData.session ? { session: taskData.session } : {}),
      ...(taskData.yanhe2 ? { yanhe2: taskData.yanhe2 } : {})
    }

    this.state.tasks.push(newTask)
    return { added: true, item: newTask }
  }

  /**
   * Add a task that its caller runs itself: no playback tab and no slot, and
   * the queue's Start and Pause leave it alone. It waits as `queued` until the
   * caller calls `beginExternalTask`, then reports progress and the outcome
   * with `updateTaskProgress` / `updateTaskStatus`, and may hand its slides to
   * `startPostProcessing` like any other task.
   */
  addExternalTask(taskData: {
    name: string
    courseTitle: string
    sessionTitle: string
    sessionId: string
    courseId: string
    yanhe2Lecture?: { courseId: string; subId: string }
  }): TaskQueueAddResult {
    const { yanhe2Lecture, ...row } = taskData
    const added = this.addToQueue(row)
    if (!added.added) return added
    // The reactive row, not the object that was pushed: writes to that one are not tracked.
    const task = this.state.tasks.find(item => item.id === added.item.id) ?? added.item
    task.external = true
    if (yanhe2Lecture) task.yanhe2Lecture = { courseId: String(yanhe2Lecture.courseId), subId: String(yanhe2Lecture.subId) }
    return { added: true, item: task }
  }

  /** Mark an external task as running. False when it is gone (removed while it waited) or not waiting. */
  beginExternalTask(taskId: string): boolean {
    const task = this.state.tasks.find(item => item.id === taskId)
    if (!task?.external || task.status !== 'queued') return false
    this.applyTask(task, { type: 'START' })
    return true
  }

  // Start processing queue
  startQueue(): void {
    if (overrides.suppressRealWork) return // demo mode never runs real extraction
    if (this.state.isProcessing) {
      return // Already processing
    }

    this.state.isProcessing = true
    this.fillSlots()
  }

  // Pause processing queue
  pauseQueue(): void {
    this.state.isProcessing = false

    // Tell every active task's playback driver to stop, then revert each to
    // queued so they can be picked up again on the next startQueue.
    for (const taskId of [...this.state.activeTaskIds]) {
      const task = this.state.tasks.find(t => t.id === taskId)
      if (task && task.status === 'in_progress') {
        TaskCoordinator.pauseTask(this.toContext(task))
        this.applyTask(task, { type: 'PAUSE' })
      }
    }
    this.state.activeTaskIds = []
  }

  /** A row that will still write: waiting, running, or its post-processing is not done. */
  private isUnfinished(task: TaskItem): boolean {
    if (task.status === 'queued' || task.status === 'in_progress') return true
    const job = task.postProcessJobId ? PostProcessingService.getJob(task.postProcessJobId) : undefined
    return job?.status === 'queued' || job?.status === 'processing'
  }

  /** Whether this lecture still has a task row that will write. */
  isLectureBusy(sessionId: string): boolean {
    return this.state.tasks.some(task => String(task.sessionId) === String(sessionId) && this.isUnfinished(task))
  }

  /** Drop this lecture's finished rows, so a requested fresh run can be queued. */
  dropFinishedLecture(sessionId: string): void {
    this.state.tasks = this.state.tasks.filter(
      task => String(task.sessionId) !== String(sessionId) || this.isUnfinished(task)
    )
  }

  // Clear completed and error tasks whose post-processing is also done
  clearCompleted(): void {
    this.state.tasks = this.state.tasks.filter(task => this.isUnfinished(task))
  }

  // Remove specific task
  removeTask(taskId: string): void {
    const taskIndex = this.state.tasks.findIndex(task => task.id === taskId)
    if (taskIndex === -1) return

    const task = this.state.tasks[taskIndex]

    // If removing an active task, stop its driver and free its slot.
    if (this.state.activeTaskIds.includes(task.id)) {
      // Tell the playback driver to stop video + slide extraction.
      if (task.status === 'in_progress') {
        TaskCoordinator.pauseTask(this.toContext(task))
      }

      this.removeActive(task.id)
      this.state.tasks.splice(taskIndex, 1)

      if (this.state.isProcessing) {
        this.fillSlots()
      }
    } else {
      this.state.tasks.splice(taskIndex, 1)
    }
  }

  // Update task status
  updateTaskStatus(taskId: string, status: TaskStatus, error?: string): void {
    const task = this.state.tasks.find(task => task.id === taskId)
    if (!task) return

    const event: TaskEvent =
      status === 'in_progress' ? { type: 'START' }
        : status === 'completed' ? { type: 'COMPLETE' }
          : status === 'error' ? { type: 'FAIL', error: error ?? '' }
            : { type: 'PAUSE' }
    this.applyTask(task, event)

    if (status === 'completed' || status === 'error') {
      // Free this task's slot and pull in the next queued task (if any).
      if (this.state.activeTaskIds.includes(task.id)) {
        this.removeActive(task.id)
        if (this.state.isProcessing) {
          this.fillSlots()
        }
      }
    }
  }

  // Update task progress
  updateTaskProgress(taskId: string, progress: number): void {
    const task = this.state.tasks.find(task => task.id === taskId)
    if (task) {
      this.applyTask(task, { type: 'PROGRESS', value: progress })
    }
  }

  // Get next queued task (skipping any already running).
  private getNextQueuedTask(): TaskItem | null {
    return this.state.tasks.find(
      task => task.status === 'queued' && !task.external && !this.state.activeTaskIds.includes(task.id)
    ) || null
  }

  private removeActive(taskId: string): void {
    const idx = this.state.activeTaskIds.indexOf(taskId)
    if (idx !== -1) this.state.activeTaskIds.splice(idx, 1)
  }

  // Launch queued tasks until `parallelTasks` are running concurrently. Called
  // on startQueue and whenever a slot frees up (task complete/error/remove).
  private fillSlots(): void {
    if (!this.state.isProcessing) return

    const limit = getParallelTasks()
    while (this.state.activeTaskIds.length < limit) {
      const next = this.getNextQueuedTask()
      if (!next) break
      this.startTask(next)
    }

    // Nothing running and nothing queued — the queue has drained.
    if (this.state.activeTaskIds.length === 0 && !this.hasQueuedTasks) {
      this.state.isProcessing = false
    }
  }

  // Start one task: claim a slot, then drive it through the coordinator
  // (navigate → open its playback tab → wait for the driver → start it).
  // Resolves once running; rejects if the page never becomes ready, in which
  // case we fail the task so the slot frees and the queue advances.
  private startTask(task: TaskItem): void {
    this.state.activeTaskIds.push(task.id)
    this.applyTask(task, { type: 'START' })

    void TaskCoordinator.runTask(this.toContext(task)).catch((err) => {
      // Paused or removed while starting: not a failure, and the task may
      // already be running again under a new start.
      if (isTaskCancelled(err)) return
      log.warn('[TaskQueue] Failed to start task:', task.id, err)
      const message = err instanceof Error ? err.message : String(err)
      // Only fail if the task is still active (a pause/remove may have moved on).
      if (this.state.activeTaskIds.includes(task.id)) {
        this.updateTaskStatus(task.id, 'error', message)
      }
    })
  }

  // Generate unique task ID
  private generateTaskId(): string {
    return `task_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`
  }

  // Get task by ID
  getTask(taskId: string): TaskItem | null {
    return this.state.tasks.find(task => task.id === taskId) || null
  }

  // Check if queue has tasks it can start itself (an external task waits for its own caller)
  get hasQueuedTasks(): boolean {
    return this.state.tasks.some(task => task.status === 'queued' && !task.external)
  }

  // Check if queue is empty
  get isEmpty(): boolean {
    return this.state.tasks.length === 0
  }

  /**
   * Where a task's slides went, noted when it completes, with or without
   * post-processing after it (the command line reports it).
   */
  recordOutput(taskId: string, outputPath: string | null | undefined): void {
    const task = this.state.tasks.find(t => t.id === taskId)
    if (task && outputPath) task.outputPath = outputPath
  }

  // Start post-processing for a completed task
  startPostProcessing(taskId: string, outputPath: string, imageFiles: string[]): string | null {
    const task = this.state.tasks.find(t => t.id === taskId)
    if (!task) {
      log.warn(`[TaskQueue] Cannot start post-processing: task ${taskId} not found`)
      return null
    }

    if (imageFiles.length === 0) {
      log.debug(`[TaskQueue] No images to post-process for task ${taskId}`)
      return null
    }

    // Store info on the task
    task.outputPath = outputPath
    task.extractedSlideFiles = imageFiles

    // Create post-processing job
    const jobId = PostProcessingService.addJob(taskId, outputPath, imageFiles)
    task.postProcessJobId = jobId

    log.debug(`[TaskQueue] Started post-processing job ${jobId} for task ${taskId}`)
    return jobId
  }

  // Get post-processing job for a task
  getPostProcessJob(taskId: string): PostProcessJob | undefined {
    const task = this.state.tasks.find(t => t.id === taskId)
    if (!task || !task.postProcessJobId) {
      return undefined
    }
    return PostProcessingService.getJob(task.postProcessJobId)
  }
}

// Create singleton instance
export const TaskQueue = new TaskQueueService()

// Export reactive computed properties for components
export const taskQueueState = computed(() => ({
  tasks: TaskQueue.tasks,
  isProcessing: TaskQueue.isProcessing,
  currentTask: TaskQueue.currentTask,
  queuedCount: TaskQueue.queuedCount,
  inProgressCount: TaskQueue.inProgressCount,
  completedCount: TaskQueue.completedCount,
  errorCount: TaskQueue.errorCount,
  hasQueuedTasks: TaskQueue.hasQueuedTasks,
  isEmpty: TaskQueue.isEmpty
}))
