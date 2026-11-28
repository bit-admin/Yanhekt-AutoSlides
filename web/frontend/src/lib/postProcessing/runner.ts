// Post-processing runner — the web analogue of the desktop's
// usePostProcessing slice. Runs the pHash phases (duplicates + exclusion) plus
// AI filtering (when enabled + configured) on a folder, detached from any Vue
// component so SPA navigation away from the playback page doesn't cancel an
// in-flight run. Two entry points share one pass core:
//  - runPostProcessing: the manual Post-process button (desktop gallery parity);
//  - triggerAutoPostProcessing: the per-slide watch-mode trigger — if a pass is
//    already in flight it queues a re-run instead of skipping, so slides that
//    arrive mid-pass still get processed.

import { reactive } from 'vue'
import { PostProcessingPipeline } from './pipeline'
import { createSlideStoreDataSource } from './imageSources'
import { duplicateSSIMCheckFrom, filterEnabledExclusionItems } from './types'
import type { PostProcessingProgress, TrashReason } from './types'
import { parseResultError } from './errorModel'
import { AI_FILTERING_DEFAULTS, EXTRACTION_DEFAULTS, POST_PROCESSING_DEFAULTS } from '../extractionDefaults'
import { getFolderMetadata, listActiveImages, setFolderPostProcessing, setSlideAIDecision } from '../slideStore'
import { createClassifier, isAIFilteringActive } from '../ai/aiFilteringClient'
import { createInPlaceAutoCropper } from '../autoCrop/inPlaceAutoCropper'
import { authStore } from '../../stores/authStore'
import { compareToolImages } from '../toolFolders'
import { createLogger } from '../logger'
const log = createLogger('PostProcessing')

export interface PostProcessingRunStatus {
  state: 'running' | 'done' | 'error'
  progress: PostProcessingProgress | null
  duplicatesRemoved: number
  excludedRemoved: number
  aiRemoved: number
  aiFailedCount: number
  // First AI failure's ErrorType, for the compact warning line in the panel.
  aiErrorType: string | null
}

// Keyed by folder name; readable from both the extraction panel and the
// Slides page. Entries persist for the session so a finished run's summary
// stays visible until the next run on the same folder replaces it.
export const postProcessingStatus = reactive<Record<string, PostProcessingRunStatus>>({})

const inFlight = new Set<string>()
/** Folders where a new slide arrived while a pass was running → run again. */
const pendingRerun = new Set<string>()

export type PostProcessingGalleryHooks = {
  /** Splice trashed slides out of the in-memory playback strip (optional). */
  onItemRemoved?: (filename: string, reason: TrashReason) => void
  /** Refresh strip thumbnail after a successful in-place auto-crop. */
  onItemCropped?: (filename: string) => void | Promise<void>
}

/**
 * One full pipeline pass over the folder's active images. Caller must hold the
 * per-folder inFlight slot.
 */
async function runOnePass(
  folder: string,
  promptType: 'live' | 'recorded',
  gallery?: PostProcessingGalleryHooks,
): Promise<void> {
  postProcessingStatus[folder] = {
    state: 'running',
    progress: null,
    duplicatesRemoved: 0,
    excludedRemoved: 0,
    aiRemoved: 0,
    aiFailedCount: 0,
    aiErrorType: null,
  }

  try {
    const images = await listActiveImages(folder)
    const imageFiles = images.map((i) => i.name).sort(compareToolImages)

    const aiActive = isAIFilteringActive()
    // Files with a persisted verdict skip phase 3 — on every pass, including
    // manual ones (deliberate deviation from desktop, which excludes only on
    // auto passes): a full pass here re-classifies only new slides, and a
    // slide the user restored from AI trash stays restored. Re-extracting the
    // folder overwrites the records and clears the verdicts.
    const phase3ExcludeFiles = aiActive
      ? images.filter((i) => i.aiDecision != null).map((i) => i.name)
      : []

    // Auto-crop + post-crop dedup always on when AI filtering is active (no web toggles).
    const cropper = aiActive ? createInPlaceAutoCropper(folder) : null

    // Phase-1 pHash matches are confirmed with the threshold this folder was extracted with.
    const extraction = (await getFolderMetadata(folder).catch(() => null))?.extraction
    const extractionThreshold = extraction?.ssimThreshold
    // One slide per AI request, except a folder of saved Yanhe 2.0 server
    // slides, which goes in batches (owner, 2026-11-29) — from any caller.
    const aiBatchSize = extraction?.extractor === 'yanhe2' ? AI_FILTERING_DEFAULTS.serverSlidesBatchSize : 1

    try {
      const result = await PostProcessingPipeline.run(
        {
          outputPath: folder,
          imageFiles,
          config: {
            pHashThreshold: POST_PROCESSING_DEFAULTS.pHashThreshold,
            duplicateSSIMCheck: duplicateSSIMCheckFrom(EXTRACTION_DEFAULTS, extractionThreshold),
            enableDuplicateRemoval: POST_PROCESSING_DEFAULTS.enableDuplicateRemoval,
            enableExclusionList: POST_PROCESSING_DEFAULTS.enableExclusionList,
            enableAIFiltering: aiActive,
            exclusionList: filterEnabledExclusionItems(POST_PROCESSING_DEFAULTS.pHashExclusionList).map(
              (item) => ({ name: item.name, pHash: item.pHash }),
            ),
            aiBatchSize,
            aiImageResizeWidth: AI_FILTERING_DEFAULTS.imageResizeWidth,
            aiImageResizeHeight: AI_FILTERING_DEFAULTS.imageResizeHeight,
          },
          promptType,
          phase3ExcludeFiles,
          token: authStore.token.value ?? undefined,
        },
        createSlideStoreDataSource(folder),
        {
          onProgress: (snap) => {
            const status = postProcessingStatus[folder]
            if (status) {
              status.progress = { ...snap, phase1: { ...snap.phase1 }, phase2: { ...snap.phase2 }, phase3: { ...snap.phase3 } }
            }
          },
          onItemRemoved: (filename, reason) => gallery?.onItemRemoved?.(filename, reason),
          classifier: aiActive ? createClassifier() : undefined,
          autoCrop: cropper ? (filename) => cropper.crop(filename) : undefined,
          onItemCropped: gallery?.onItemCropped
            ? (filename) => gallery.onItemCropped!(filename)
            : undefined,
          // Persist every verdict (including 'slide') — this is what feeds the
          // exclude list above. Failed classifications persist nothing, so they
          // are retried on the next pass.
          onItemClassified: (filename, classification) => {
            void setSlideAIDecision(folder, filename, classification)
          },
        },
      )

      await setFolderPostProcessing(folder, {
        ran: true,
        duplicateRemoval: POST_PROCESSING_DEFAULTS.enableDuplicateRemoval,
        exclusionList: POST_PROCESSING_DEFAULTS.enableExclusionList,
        aiFiltering: aiActive,
        aiClassifierMode: aiActive ? 'llm' : null,
        completedAt: new Date().toISOString(),
      })

      const aiFailed = result.failed.filter((f) => f.filename !== '*')
      postProcessingStatus[folder] = {
        state: result.status === 'completed' ? 'done' : 'error',
        progress: postProcessingStatus[folder]?.progress ?? null,
        duplicatesRemoved: result.duplicatesRemoved.length,
        excludedRemoved: result.excludedRemoved.length,
        aiRemoved: result.aiNotSlide.length + result.aiMaybeSlideEdit.length,
        aiFailedCount: aiFailed.length,
        aiErrorType: aiFailed.length > 0
          ? parseResultError({ success: false, error: aiFailed[0].message, errorKind: aiFailed[0].errorKind }).type
          : null,
      }
      log.info(
        `Post-processing ${result.status} for ${folder}: ${result.duplicatesRemoved.length} duplicates, ${result.excludedRemoved.length} excluded, ${result.aiNotSlide.length + result.aiMaybeSlideEdit.length} AI-filtered (${aiFailed.length} failed)`,
      )
    } catch (error) {
      log.error(`Post-processing failed for ${folder}:`, error)
      const status = postProcessingStatus[folder]
      postProcessingStatus[folder] = {
        state: 'error',
        progress: status?.progress ?? null,
        duplicatesRemoved: status?.duplicatesRemoved ?? 0,
        excludedRemoved: status?.excludedRemoved ?? 0,
        aiRemoved: status?.aiRemoved ?? 0,
        aiFailedCount: status?.aiFailedCount ?? 0,
        aiErrorType: status?.aiErrorType ?? null,
      }
    } finally {
      cropper?.destroy()
    }
  } catch (error) {
    // Outer guard for failures before the pipeline try (e.g. listActiveImages).
    log.error(`Post-processing failed for ${folder}:`, error)
    const status = postProcessingStatus[folder]
    postProcessingStatus[folder] = {
      state: 'error',
      progress: status?.progress ?? null,
      duplicatesRemoved: status?.duplicatesRemoved ?? 0,
      excludedRemoved: status?.excludedRemoved ?? 0,
      aiRemoved: status?.aiRemoved ?? 0,
      aiFailedCount: status?.aiFailedCount ?? 0,
      aiErrorType: status?.aiErrorType ?? null,
    }
  }
}

/** Manual Post-process button. Ignored while a pass is already running. */
export async function runPostProcessing(
  folder: string,
  promptType: 'live' | 'recorded',
  gallery?: PostProcessingGalleryHooks,
): Promise<void> {
  if (inFlight.has(folder)) {
    log.warn(`Post-processing already running for ${folder}`)
    return
  }
  inFlight.add(folder)
  try {
    await runOnePass(folder, promptType, gallery)
  } finally {
    inFlight.delete(folder)
  }
}

/**
 * Per-slide auto trigger (watch mode). If a pass for the folder is already in
 * flight, queues a re-run so the just-saved slide is also processed. Re-runs
 * are full passes, but phase 3 only classifies files without a persisted verdict.
 */
export async function triggerAutoPostProcessing(
  folder: string,
  promptType: 'live' | 'recorded',
  gallery?: PostProcessingGalleryHooks,
): Promise<void> {
  if (inFlight.has(folder)) {
    pendingRerun.add(folder)
    return
  }
  inFlight.add(folder)
  try {
    do {
      pendingRerun.delete(folder)
      await runOnePass(folder, promptType, gallery)
    } while (pendingRerun.has(folder))
  } finally {
    inFlight.delete(folder)
  }
}
