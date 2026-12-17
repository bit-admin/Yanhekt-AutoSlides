// A playback page's side of watch notes, for the Yanhekt and the Yanhe 2.0
// player alike. Extraction started by a student watching opens the tab's
// Obsidian or Notion queue (the store checks the settings and the tab's
// origin); each completed post-processing pass releases the slides it kept; a
// stop lets a pass in flight finish, then drops what no pass has cleared.
//
// Values are read through functions when needed, so a page can create this
// before the composables some of them come from.
import { watch } from 'vue'
import { watchNotesStore } from './watchNotesStore'

export interface UseWatchNotesOptions {
  tabId: () => string | undefined
  /** The extraction's id on its `slideExtracted` events. */
  instanceId: () => string | null
  /** The `slides_*` folder the running extraction writes to: the note is named after it. */
  slidesFolderName: () => string | null
  isExtracting: () => boolean
  isPostProcessing: () => boolean
  /** The task queue is driving the page: its slides are not watch notes. */
  isTask: () => boolean
}

export function useWatchNotes(options: UseWatchNotesOptions) {
  /** Resolves once no post-processing pass is in flight (immediately if idle). */
  const whenPostProcessingIdle = (): Promise<void> => {
    if (!options.isPostProcessing()) return Promise.resolve()
    return new Promise((resolve) => {
      const stopWatch = watch(options.isPostProcessing, (busy) => {
        if (busy) return
        stopWatch()
        resolve()
      })
    })
  }

  watch(options.isExtracting, (running) => {
    const tabId = options.tabId()
    if (!tabId) return
    if (running) {
      const instanceId = options.instanceId()
      if (options.isTask()) watchNotesStore.onTaskStarted(tabId)
      else if (instanceId) void watchNotesStore.onExtractionStarted(tabId, instanceId, options.slidesFolderName())
      return
    }
    void whenPostProcessingIdle().then(() => {
      // Switched on again meanwhile: what is held now belongs to that run.
      if (!options.isExtracting()) watchNotesStore.onExtractionStopped(tabId)
    })
  })

  /** For `usePostProcessing`: tells the store which slides a pass kept and which it trashed. */
  const onPassCompleted = ({ kept, removed }: { kept: string[]; removed: string[] }): void => {
    window.dispatchEvent(new CustomEvent('slidesPostProcessed', {
      detail: { instanceId: options.instanceId(), kept, removed },
    }))
  }

  return { onPassCompleted }
}
