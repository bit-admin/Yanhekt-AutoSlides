import type { AppConfig } from '@common/types'
import { slideExtractionManager } from '@shared/processing/manager'
import { DownloadService } from '@shared/services/downloadService'
import { downloadRowIsUnfinished } from '@shared/services/downloadRowState'
import { PostProcessingService } from '@shared/services/postProcessingService'
import { TaskQueue } from '@shared/services/taskQueueService'
import { changedTimings, PROMPTS_TIMING, type SettingTiming } from './settingTiming'

/** What Save compares: every setting, and the AI prompts beside them. */
export interface SavedSettings {
  config: AppConfig
  prompts: unknown
}

/** As stored now, asked of main: configStore may still be a broadcast behind. */
export async function readSavedSettings(): Promise<SavedSettings> {
  const { config } = window.electronAPI
  const [stored, simple, distinguish] = await Promise.all([
    config.get(), config.getAIPrompts('simple'), config.getAIPrompts('distinguish'),
  ])
  return { config: stored, prompts: { simple, distinguish } }
}

/** Is there work now that goes on with the old value of a setting of this timing? */
const inProgress: Record<SettingTiming, () => boolean> = {
  task: () => TaskQueue.tasks.some((task) => task.status === 'in_progress'),
  download: () => DownloadService.downloadItems.some((item) => item.status === 'downloading' || item.status === 'processing'),
  extraction: () =>
    slideExtractionManager.getAll().some((pipeline) => pipeline.isActive)
    || DownloadService.downloadItems.some((item) => item.extractionStatus === 'extracting' || item.extractionStatus === 'normalizing'),
  postProcessing: () => PostProcessingService.jobs.some((job) => job.status === 'processing'),
  listed: () => DownloadService.downloadItems.some((item) => item.videoType === 'screen' && downloadRowIsUnfinished(item)),
  now: () => false,
  nextOpen: () => false,
  notASetting: () => false,
}

/** Whether some work in progress keeps the old value of something this save changed. */
export function runningWorkKeepsOld(before: SavedSettings, after: SavedSettings): boolean {
  const timings = changedTimings(before.config, after.config)
  if (JSON.stringify(before.prompts) !== JSON.stringify(after.prompts)) timings.add(PROMPTS_TIMING)
  return [...timings].some((timing) => inProgress[timing]())
}
