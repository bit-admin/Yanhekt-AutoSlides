// Top-level orchestrator for the post-processing pipeline.
// Ported from autoslides/src/renderer/shared/postProcessing/pipeline.ts.
//
// Web changes: phase 3 (AI classification) is LLM only (one image per request,
// batches for saved server slides), gated on
// `enableAIFiltering` plus an injected ctx.classifier; `phase3ExcludeFiles`
// lets callers skip files that already carry a persisted verdict. Phases 1 + 2
// (duplicate + exclusion pHash) are unchanged. Phase 3 may auto-crop
// may_be_slide_edit frames; optional phase 3b re-dedups those crops (20.53).

import { runDuplicatePhase } from './phase1Duplicates'
import { runExclusionPhase } from './phase2Exclusion'
import { runAIPhase } from './phase3AI'
import { runPostCropDedup } from './postCropDedup'
import { createPostProcessorWorker, createWorkerHelpers } from './workerHelpers'
import type {
  PipelineDataSource,
  PostProcessingContext,
  PostProcessingInput,
  PostProcessingProgress,
  PostProcessingResult,
  SlideHashInfo
} from './types'
import { createLogger } from '../logger';
const log = createLogger('PostProcessingPipeline');

function freshProgress(totalImages: number): PostProcessingProgress {
  return {
    phase: 'idle',
    phase1: { processed: 0, total: totalImages, duplicatesRemoved: 0, skipped: false },
    phase2: { processed: 0, total: totalImages, excludedRemoved: 0, skipped: false },
    phase3: {
      processed: 0,
      total: totalImages,
      batchesCompleted: 0,
      batchesTotal: 0,
      aiFiltered: 0,
      aiFilteredEdit: 0,
      failed: 0,
      retrying: 0,
      skipped: true
    }
  }
}

async function computeAllHashes(
  files: string[],
  dataSource: PipelineDataSource,
  calculatePHash: (img: ImageData) => Promise<string>,
  ctx: PostProcessingContext
): Promise<SlideHashInfo[]> {
  const hashes: SlideHashInfo[] = []
  for (const filename of files) {
    if (ctx.signal?.aborted) break
    try {
      const imageData = await dataSource.readForPHash(filename)
      if (!imageData) {
        hashes.push({ filename, pHash: '', error: 'Failed to read image' })
        continue
      }
      const pHash = await calculatePHash(imageData)
      hashes.push({ filename, pHash })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.warn(`[PostProcessing] pHash failed for ${filename}: ${message}`)
      hashes.push({ filename, pHash: '', error: message })
    }
  }
  return hashes
}

export class PostProcessingPipeline {
  static async run(
    input: PostProcessingInput,
    dataSource: PipelineDataSource,
    ctx: PostProcessingContext = {}
  ): Promise<PostProcessingResult> {
    const progress = freshProgress(input.imageFiles.length)
    progress.phase1.skipped = !input.config.enableDuplicateRemoval
    progress.phase2.skipped = !input.config.enableExclusionList
    progress.phase3.skipped = !input.config.enableAIFiltering

    const emit = () => ctx.onProgress?.(progress)
    emit()

    const failed: PostProcessingResult['failed'] = []
    const removedDuplicates: string[] = []
    const removedExcluded: string[] = []
    const aiNotSlide: string[] = []
    const aiMaybeSlideEdit: string[] = []
    const trashedSet = new Set<string>()
    const cachedHashes = new Map<string, string>()

    const needsPHash = input.config.enableDuplicateRemoval || input.config.enableExclusionList
    let worker: ReturnType<typeof createPostProcessorWorker> | null = null

    try {
      let slideHashes: SlideHashInfo[] = []

      if (needsPHash) {
        worker = createPostProcessorWorker()
        const helpers = createWorkerHelpers(worker)
        slideHashes = await computeAllHashes(input.imageFiles, dataSource, helpers.calculatePHash, ctx)
        for (const h of slideHashes) {
          if (h.pHash && !h.error) cachedHashes.set(h.filename, h.pHash)
        }

        if (ctx.signal?.aborted) {
          return finalize('cancelled')
        }

        if (input.config.enableDuplicateRemoval) {
          progress.phase = 'phase1'
          emit()
          const phase1 = await runDuplicatePhase(
            slideHashes,
            input.config.pHashThreshold,
            helpers,
            dataSource,
            ctx,
            (processed, removed) => {
              progress.phase1.processed = processed
              progress.phase1.duplicatesRemoved = removed
              emit()
            },
            input.config.duplicateSSIMCheck
          )
          for (const f of phase1.duplicatesRemoved) {
            removedDuplicates.push(f)
            trashedSet.add(f)
          }
        }

        if (ctx.signal?.aborted) {
          return finalize('cancelled')
        }

        if (input.config.enableExclusionList && input.config.exclusionList.length > 0) {
          progress.phase = 'phase2'
          emit()
          const phase2 = await runExclusionPhase(
            slideHashes,
            trashedSet,
            input.config.exclusionList,
            input.config.pHashThreshold,
            helpers,
            dataSource,
            ctx,
            (processed, removed) => {
              progress.phase2.processed = processed
              progress.phase2.excludedRemoved = removed
              emit()
            }
          )
          for (const f of phase2.excludedRemoved) {
            removedExcluded.push(f)
            trashedSet.add(f)
          }
        }

        worker.terminate()
        worker = null
      }

      if (ctx.signal?.aborted) {
        return finalize('cancelled')
      }

      let autoCroppedKept: string[] = []

      if (input.config.enableAIFiltering) {
        const excludeSet = new Set(input.phase3ExcludeFiles ?? [])
        const remainingFiles = input.imageFiles.filter(
          (f) => !trashedSet.has(f) && !excludeSet.has(f)
        )
        progress.phase = 'phase3'
        progress.phase3.total = remainingFiles.length
        emit()

        const aiResult = await runAIPhase(
          { files: remainingFiles, config: input.config, token: input.token },
          dataSource,
          ctx,
          (stats) => {
            progress.phase3.processed = stats.processed
            progress.phase3.total = stats.total
            progress.phase3.batchesCompleted = stats.batchesCompleted
            progress.phase3.batchesTotal = stats.batchesTotal
            progress.phase3.aiFiltered = stats.aiFiltered
            progress.phase3.aiFilteredEdit = stats.aiFilteredEdit
            progress.phase3.failed = stats.failed
            progress.phase3.retrying = stats.retrying
            emit()
          }
        )
        for (const f of aiResult.aiNotSlide) {
          aiNotSlide.push(f)
          trashedSet.add(f)
        }
        for (const f of aiResult.aiMaybeSlideEdit) {
          aiMaybeSlideEdit.push(f)
          trashedSet.add(f)
        }
        autoCroppedKept = aiResult.autoCroppedKept
        failed.push(...aiResult.failed)
      }

      // Phase 3b: candidate pHash after successful edit-frame auto-crops.
      // Web hardcodes this path on (no user toggle), matching always-on auto-crop.
      if (!ctx.signal?.aborted && autoCroppedKept.length > 0) {
        const autoCroppedSet = new Set(autoCroppedKept)
        const nonCandidates = input.imageFiles.filter(
          (f) => !trashedSet.has(f) && !autoCroppedSet.has(f),
        )
        const postCropWorker = createPostProcessorWorker()
        try {
          const helpers = createWorkerHelpers(postCropWorker)
          const postCrop = await runPostCropDedup({
            candidates: autoCroppedKept,
            nonCandidates,
            pHashThreshold: input.config.pHashThreshold,
            worker: helpers,
            dataSource,
            ctx,
            cachedHashes,
          })
          for (const f of postCrop.duplicatesRemoved) {
            removedDuplicates.push(f)
            trashedSet.add(f)
          }
          progress.phase1.duplicatesRemoved = removedDuplicates.length
          emit()
        } finally {
          try {
            postCropWorker.terminate()
          } catch {
            // ignore
          }
        }
      }

      return finalize(ctx.signal?.aborted ? 'cancelled' : 'completed')
    } catch (error) {
      log.error('[PostProcessing] Pipeline error:', error)
      const message = error instanceof Error ? error.message : String(error)
      failed.push({
        filename: '*',
        errorType: 'unknown',
        message,
        retryCount: 0
      })
      return finalize('failed')
    } finally {
      if (worker) {
        try {
          worker.terminate()
        } catch {
          // ignore
        }
      }
    }

    function finalize(status: PostProcessingResult['status']): PostProcessingResult {
      progress.phase = status
      emit()
      return {
        status,
        duplicatesRemoved: removedDuplicates,
        excludedRemoved: removedExcluded,
        aiNotSlide,
        aiMaybeSlideEdit,
        failed
      }
    }
  }
}
