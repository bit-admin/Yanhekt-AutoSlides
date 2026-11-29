// Phase 3 — AI classification with per-batch trash, pipeline-level retry, and
// 413 split-batch handling. Ported from
// autoslides/src/renderer/shared/postProcessing/phase3AI.ts.
//
// Trash moves happen IMMEDIATELY after each batch resolves, so a stall in
// batch N never loses batches 1..N-1's classifications. Retry policy kept from
// desktop: the transport already retried 429/502 internally, so this layer
// only re-tries genuine network/timeout failures (MAX_RETRIES=2). A 413 splits
// the batch instead.
//
// Web changes: the auto-crop gate has no settings (always tried on
// may_be_slide_edit when a cropper is injected), trash reasons live here (no
// trashWriter), and the stats carry `total` and the running AI counts.

import { parseError, type ErrorInfo } from './errorModel'
import type {
  ClassificationValue,
  ClassifierCallbacks,
  PipelineDataSource,
  PostProcessingConfig,
  PostProcessingContext,
  PostProcessingFailure,
  TrashReason,
  UnifiedClassificationResult
} from './types'
import { createLogger } from '../logger'

const log = createLogger('Phase3AI')

const MAX_RETRIES = 2
const RETRY_DELAY_BASE_MS = 1000

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export interface AIPhaseInput {
  files: string[]
  config: PostProcessingConfig
  token?: string
}

export interface AIPhaseResult {
  aiNotSlide: string[]
  aiMaybeSlideEdit: string[]
  /** Filenames that auto-cropped successfully and stayed active (for post-crop dedup). */
  autoCroppedKept: string[]
  failed: PostProcessingFailure[]
}

export interface AIPhaseStats {
  processed: number
  total: number
  batchesCompleted: number
  batchesTotal: number
  aiFiltered: number
  aiFilteredEdit: number
  failed: number
  retrying: number
}

export function trashReasonForAI(classification: 'not_slide' | 'may_be_slide_edit'): TrashReason {
  return classification === 'may_be_slide_edit' ? 'ai_filtered_edit' : 'ai_filtered'
}

export function trashReasonDetailsForAI(classification: 'not_slide' | 'may_be_slide_edit'): string {
  return classification === 'may_be_slide_edit'
    ? 'AI classified as may_be_slide_edit'
    : 'AI classified as not_slide'
}

interface BatchOutcome {
  notSlide: string[]
  maybeSlideEdit: string[]
  autoCroppedKept: string[]
  failed: PostProcessingFailure[]
  pending413: string[][] // batches whose payload was too large, queued for split
}

function emptyOutcome(): BatchOutcome {
  return { notSlide: [], maybeSlideEdit: [], autoCroppedKept: [], failed: [], pending413: [] }
}

function mergeOutcome(into: BatchOutcome, from: BatchOutcome): void {
  into.notSlide.push(...from.notSlide)
  into.maybeSlideEdit.push(...from.maybeSlideEdit)
  into.autoCroppedKept.push(...from.autoCroppedKept)
  into.failed.push(...from.failed)
  into.pending413.push(...from.pending413)
}

// Always returns a `{ image_0, image_1, ... }`-shaped result. Exactly one image
// goes to the single-image call (which asks for `{ classification }`), more go
// to the batch call (`{ image_N }`); each call owns its matching prompt.
async function dispatchClassification(
  classifier: ClassifierCallbacks,
  base64s: string[],
  token: string | undefined
): Promise<UnifiedClassificationResult> {
  if (base64s.length === 1) {
    const single = await classifier.classifySingleImage(base64s[0], token)
    if (single.success && single.result) {
      return { success: true, result: { image_0: single.result.classification } }
    }
    return { success: false, error: single.error, errorKind: single.errorKind }
  }
  return classifier.classifyMultipleImages(base64s, token)
}

interface PhaseState {
  stats: AIPhaseStats
  emit: () => void
}

async function applyClassificationsToTrash(
  validFilenames: string[],
  classifications: Record<string, ClassificationValue>,
  dataSource: PipelineDataSource,
  ctx: PostProcessingContext,
  state: PhaseState
): Promise<Pick<BatchOutcome, 'notSlide' | 'maybeSlideEdit' | 'autoCroppedKept'>> {
  const notSlide: string[] = []
  const maybeSlideEdit: string[] = []
  const autoCroppedKept: string[] = []
  for (let j = 0; j < validFilenames.length; j++) {
    const filename = validFilenames[j]
    // A file the answer left out stays (desktop parity).
    const cls = classifications[`image_${j}`] || 'slide'
    ctx.onItemClassified?.(filename, cls)
    if (cls === 'slide') continue

    // Desktop 20.53: try auto-crop on may_be_slide_edit before trash.
    // Web hardcodes this path on (no user toggle); distinguish prompts always on.
    if (cls === 'may_be_slide_edit' && ctx.autoCrop) {
      const cropped = await ctx.autoCrop(filename)
      if (cropped) {
        autoCroppedKept.push(filename)
        await ctx.onItemCropped?.(filename)
        continue
      }
    }

    const reason = trashReasonForAI(cls)
    const moved = await dataSource.moveToTrash(filename, reason, trashReasonDetailsForAI(cls))
    if (moved) {
      ctx.onItemRemoved?.(filename, reason)
      if (cls === 'may_be_slide_edit') {
        maybeSlideEdit.push(filename)
        state.stats.aiFilteredEdit += 1
      } else {
        notSlide.push(filename)
        state.stats.aiFiltered += 1
      }
    }
  }
  return { notSlide, maybeSlideEdit, autoCroppedKept }
}

async function processBatchWithRetry(
  batch: string[],
  input: AIPhaseInput,
  dataSource: PipelineDataSource,
  ctx: PostProcessingContext,
  state: PhaseState,
  retryCount = 0
): Promise<BatchOutcome> {
  const outcome = emptyOutcome()
  if (ctx.signal?.aborted) return outcome
  if (!ctx.classifier) {
    throw new Error('phase3AI requires ctx.classifier to be injected by the caller')
  }

  // Read & resize. A failed read counts as failed-without-classification.
  const validFilenames: string[] = []
  const validBase64: string[] = []
  for (const filename of batch) {
    const base64 = await dataSource.readForAI(
      filename,
      input.config.aiImageResizeWidth,
      input.config.aiImageResizeHeight
    )
    if (base64) {
      validFilenames.push(filename)
      validBase64.push(base64)
    } else {
      outcome.failed.push({ filename, errorType: 'unknown', message: 'Failed to read image for AI', retryCount })
    }
  }
  if (validBase64.length === 0) return outcome

  let result: UnifiedClassificationResult
  let errorInfo: ErrorInfo | null = null
  try {
    result = await dispatchClassification(ctx.classifier, validBase64, input.token)
    if (!result.success || !result.result) errorInfo = parseError(result)
  } catch (thrown) {
    errorInfo = parseError(thrown)
    result = { success: false, error: errorInfo.message }
  }

  if (result.success && result.result) {
    const applied = await applyClassificationsToTrash(validFilenames, result.result, dataSource, ctx, state)
    outcome.notSlide.push(...applied.notSlide)
    outcome.maybeSlideEdit.push(...applied.maybeSlideEdit)
    outcome.autoCroppedKept.push(...applied.autoCroppedKept)
    return outcome
  }

  const err = errorInfo ?? parseError(result)
  if (err.type === '413') {
    outcome.pending413.push(validFilenames)
    return outcome
  }
  if (err.retryable && retryCount < MAX_RETRIES && !ctx.signal?.aborted) {
    const delay = RETRY_DELAY_BASE_MS * (retryCount + 1)
    log.debug(`AI batch ${err.type} (attempt ${retryCount + 1}/${MAX_RETRIES}, delay ${delay}ms)`)
    state.stats.retrying = validFilenames.length
    state.emit()
    await sleep(delay)
    state.stats.retrying = 0
    state.emit()
    if (ctx.signal?.aborted) return outcome
    mergeOutcome(outcome, await processBatchWithRetry(validFilenames, input, dataSource, ctx, state, retryCount + 1))
    return outcome
  }

  log.warn(`AI batch failed with ${err.type}: ${err.message}`)
  for (const filename of validFilenames) {
    outcome.failed.push({ filename, errorType: err.type, errorKind: err.kind, message: err.message, retryCount })
  }
  return outcome
}

async function processPending413(
  batches: string[][],
  input: AIPhaseInput,
  dataSource: PipelineDataSource,
  ctx: PostProcessingContext,
  state: PhaseState,
  originalBatchSize: number
): Promise<BatchOutcome> {
  const outcome = emptyOutcome()
  const minBatchSize = Math.max(1, originalBatchSize - 2)

  for (const batch of batches) {
    if (ctx.signal?.aborted) break
    const newSize = Math.ceil(batch.length / 2)

    if (newSize < minBatchSize || batch.length === 1) {
      // Process individually.
      for (const file of batch) {
        if (ctx.signal?.aborted) break
        const single = await processBatchWithRetry([file], input, dataSource, ctx, state)
        if (single.pending413.length > 0) {
          outcome.failed.push({ filename: file, errorType: '413', message: 'Payload too large even for single image', retryCount: 0 })
        } else {
          mergeOutcome(outcome, single)
        }
      }
      continue
    }

    log.debug(`Splitting 413 batch of ${batch.length} into batches of ${newSize}`)
    for (let i = 0; i < batch.length; i += newSize) {
      if (ctx.signal?.aborted) break
      const sub = await processBatchWithRetry(batch.slice(i, i + newSize), input, dataSource, ctx, state)
      const nested = sub.pending413
      sub.pending413 = []
      mergeOutcome(outcome, sub)
      if (nested.length > 0) {
        mergeOutcome(outcome, await processPending413(nested, input, dataSource, ctx, state, originalBatchSize))
      }
    }
  }

  return outcome
}

export async function runAIPhase(
  input: AIPhaseInput,
  dataSource: PipelineDataSource,
  ctx: PostProcessingContext,
  reportProgress: (stats: AIPhaseStats) => void
): Promise<AIPhaseResult> {
  const batchSize = Math.max(1, input.config.aiBatchSize)
  const batches: string[][] = []
  for (let i = 0; i < input.files.length; i += batchSize) {
    batches.push(input.files.slice(i, i + batchSize))
  }

  const final: AIPhaseResult = {
    aiNotSlide: [],
    aiMaybeSlideEdit: [],
    autoCroppedKept: [],
    failed: [],
  }
  const stats: AIPhaseStats = {
    processed: 0,
    total: input.files.length,
    batchesCompleted: 0,
    batchesTotal: batches.length,
    aiFiltered: 0,
    aiFilteredEdit: 0,
    failed: 0,
    retrying: 0
  }
  const state: PhaseState = {
    stats,
    emit: () => reportProgress({ ...stats, failed: final.failed.length }),
  }
  const take = (outcome: BatchOutcome) => {
    final.aiNotSlide.push(...outcome.notSlide)
    final.aiMaybeSlideEdit.push(...outcome.maybeSlideEdit)
    final.autoCroppedKept.push(...outcome.autoCroppedKept)
    final.failed.push(...outcome.failed)
  }
  state.emit()

  const pending413: string[][] = []
  for (let i = 0; i < batches.length; i++) {
    if (ctx.signal?.aborted) break
    const outcome = await processBatchWithRetry(batches[i], input, dataSource, ctx, state)
    take(outcome)
    pending413.push(...outcome.pending413)
    stats.batchesCompleted = i + 1
    stats.processed = Math.min((i + 1) * batchSize, input.files.length)
    state.emit()
  }

  if (pending413.length > 0 && !ctx.signal?.aborted) {
    log.debug(`Processing ${pending413.length} pending 413 batches`)
    take(await processPending413(pending413, input, dataSource, ctx, state, batchSize))
    state.emit()
  }

  return final
}
