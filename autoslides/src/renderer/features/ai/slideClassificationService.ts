import type { ClassifyResult } from '@shared/workers/slideClassifier.worker'
import {
  applyMlDecision,
  classifyImage as runMlClassify,
  ensureMlClassifierReady,
  type MlThresholdValues,
} from '@shared/mlClassifier'
import { decodeBase64ToImageData } from '@shared/utils/imageDecode'
import type {
  ClassificationValue,
  ClassifierFactory,
  UnifiedClassificationResult,
  UnifiedSingleClassificationResult,
} from '@shared/postProcessing/types'

export type { ClassificationValue, UnifiedClassificationResult, UnifiedSingleClassificationResult }
export { applyMlDecision, type MlThresholdValues }

async function classifyOneWithMl(
  base64: string,
  thresholds: MlThresholdValues,
  distinguishMaybeSlide: boolean
): Promise<ClassificationValue> {
  const imageData = await decodeBase64ToImageData(base64)
  const result: ClassifyResult = await runMlClassify(imageData)
  return applyMlDecision(
    result.probabilities,
    result.predictedClass,
    result.confidence,
    thresholds,
    distinguishMaybeSlide
  )
}

/**
 * The classifier of one post-processing run. Every image of the run is judged
 * by the same model kind, prompts, thresholds and class set; which AI service
 * answers is read per request in main.
 */
export const createClassifier: ClassifierFactory = (settings) => {
  const { mode, thresholds, distinguishMaybeSlide, prompts } = settings

  return {
    /** Batch answers: `{ image_0: 'slide' | …, image_1: … }`. */
    async classifyMultipleImages(base64Images, token) {
      if (mode === 'llm') {
        const result = await window.electronAPI.ai.classifyMultipleImages(base64Images, token, undefined, prompts)
        return result as UnifiedClassificationResult
      }
      try {
        await ensureMlClassifierReady()
        const out: Record<string, ClassificationValue> = {}
        // Process sequentially to keep the single WASM-threaded worker saturated
        // without queueing dozens of outstanding messages.
        for (let i = 0; i < base64Images.length; i++) {
          out[`image_${i}`] = await classifyOneWithMl(base64Images[i], thresholds, distinguishMaybeSlide)
        }
        return { success: true, result: out }
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : String(err) }
      }
    },

    /** One answer: `{ classification: … }`. */
    async classifySingleImage(base64Image, token) {
      if (mode === 'llm') {
        const result = await window.electronAPI.ai.classifySingleImage(base64Image, token, undefined, prompts)
        return result as UnifiedSingleClassificationResult
      }
      try {
        await ensureMlClassifierReady()
        const classification = await classifyOneWithMl(base64Image, thresholds, distinguishMaybeSlide)
        return { success: true, result: { classification } }
      } catch (err) {
        return { success: false, error: err instanceof Error ? err.message : String(err) }
      }
    },
  }
}
