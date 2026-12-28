// Post-process and Save for server slides: save them as the lecture's folder
// (lib/serverSlideSave.ts), then post-process that folder like an extraction.
// Module state keyed by folder, so a save outlives the playback page and the
// button shows the same state when the lecture is opened again.

import { reactive } from 'vue'
import { i18n } from '../../i18n'
import { reducePngColorsFromImageData } from '../../lib/pngColorReduction'
import { runPostProcessing } from '../../lib/postProcessing/runner'
import { saveServerSlides } from '../../lib/serverSlideSave'
import {
  getFolderMetadata,
  listActiveImages,
  recordWatchExtraction,
  removeFolders,
  saveSlideBlob,
  type WatchExtractionRecord,
} from '../../lib/slideStore'
import { dialogStore } from '../../stores/dialogStore'
import { createLogger } from '../../lib/logger'

const log = createLogger('ServerSlideSave')

/** `saving` until the slides are written; `saved` once the folder holds them. */
export const serverSlideSaveState = reactive<Record<string, 'saving' | 'saved'>>({})

/** Saves still able to stop (before their first write), by folder. */
const stoppers = new Map<string, AbortController>()

/** Stop a save of `folder` that has not written anything yet (the user left the page). */
export function stopServerSlideSave(folder: string): void {
  stoppers.get(folder)?.abort()
}

/**
 * Whether `folder` holds saved server slides, read again each time the
 * lecture opens: after a reload, or after the folder was deleted on the
 * Slides page (the button is offered again then).
 */
export async function checkSavedServerSlides(folder: string): Promise<void> {
  const saving = () => serverSlideSaveState[folder] === 'saving'
  if (saving()) return
  try {
    const [metadata, active] = await Promise.all([getFolderMetadata(folder), listActiveImages(folder)])
    if (saving()) return
    if (metadata?.extraction?.extractor === 'yanhe2' && active.length > 0) serverSlideSaveState[folder] = 'saved'
    else delete serverSlideSaveState[folder]
  } catch {
    // Unknown: left as it was.
  }
}

/**
 * One server slide as PNG bytes, indexed to 128 colors: fetched from aita (CORS
 * `*`, no credentials). Inside WebVPN it is same-origin and needs WebVPN's cookie.
 */
async function fetchAsPng(url: string): Promise<Blob | null> {
  const response = await fetch(url, { credentials: __WEBVPN__ ? 'same-origin' : 'omit' })
  if (!response.ok) return null
  const bitmap = await createImageBitmap(await response.blob())
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(bitmap, 0, 0)
    const reduced = await reducePngColorsFromImageData(ctx.getImageData(0, 0, canvas.width, canvas.height))
    if (reduced) return reduced
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  } finally {
    bitmap.close()
  }
}

export interface ServerSlideSaveRequest {
  folder: string
  urls: string[]
  source: WatchExtractionRecord['source']
  /** Called once the old folder is gone, so the page can drop what it showed of it. */
  onReplaced?: () => void
  /** Adds the registrar number after the metadata, as extraction does. */
  addCourseNumber?: () => Promise<void>
}

/** Save, then post-process. Feedback is the button and the post-processing status; only a failure says more. */
export async function saveAndPostProcessServerSlides(request: ServerSlideSaveRequest): Promise<void> {
  const { folder } = request
  if (serverSlideSaveState[folder]) return
  const { t } = i18n.global
  serverSlideSaveState[folder] = 'saving'
  const stopper = new AbortController()
  stoppers.set(folder, stopper)
  let replaced = false
  let result: Awaited<ReturnType<typeof saveServerSlides>>
  try {
    result = await saveServerSlides(folder, request.urls, {
      fetchAsPng,
      countActive: async (name) => (await listActiveImages(name)).length,
      folderExists: async (name) => (await getFolderMetadata(name)) !== null,
      confirmReplace: (count) =>
        dialogStore.confirm({
          title: t('playback.serverReplaceTitle'),
          message: t('playback.serverReplaceMessage', { count }, count),
          confirmText: t('playback.serverReplace'),
          danger: true,
        }),
      removeFolder: async (name) => {
        await removeFolders([name])
        if (!replaced) {
          replaced = true
          request.onReplaced?.()
        }
      },
      recordMetadata: (name) =>
        recordWatchExtraction({
          folder: name,
          kind: 'recorded',
          source: request.source,
          extraction: { extractor: 'yanhe2', trigger: 'auto' },
        }),
      saveBlob: (name, filename, blob) => saveSlideBlob(name, filename, blob),
      now: () => Date.now(),
    }, stopper.signal)
  } catch (error) {
    log.error('Saving server slides failed:', error)
    result = 'failed'
  } finally {
    stoppers.delete(folder)
  }

  if (result !== 'saved') {
    delete serverSlideSaveState[folder]
    if (result === 'failed') {
      await dialogStore.alert({ message: t('playback.serverSaveFailed') })
    }
    return
  }
  serverSlideSaveState[folder] = 'saved'
  void request.addCourseNumber?.().catch(() => undefined)
  // The runner batches AI requests for this folder (its metadata says yanhe2).
  await runPostProcessing(folder, 'recorded')
}
