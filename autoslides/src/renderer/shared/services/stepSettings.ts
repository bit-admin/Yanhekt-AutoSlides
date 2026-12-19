// The settings one step of work runs with.
//
// Work is made of steps: playing a task, a download, an extraction, a
// post-processing run. A step takes its settings from here once, when it
// starts, and keeps them to its end, so one run never mixes old and new
// values. Starting a paused task again is a new start. Code inside a step
// never reads configStore for how to work; it is handed these.
//
// Not frozen, on purpose: the connection to the AI service (service, key,
// model, rate limits), read per request in main, so that correcting a wrong key
// rescues a run already going.
//
// When each setting applies is listed in features/settings/settingTiming.ts.

import type { ClassificationPrompts, MlClassifierThresholds, SlideExtractionConfig } from '@common/types'
import type { ClassifierSettings, PostProcessingConfig } from '@shared/postProcessing/types'
import { duplicateSSIMCheckFrom, filterEnabledExclusionItems } from '@shared/postProcessing/types'
import type { ExtractionSettings } from '@shared/processing/types'
import type { DetectConfig } from '@shared/workers/autoCrop.worker'
import { resolveRendererAIRequestSettings } from './builtinRequestSettings'
import { configStore } from './configStore'
import { readExtractionSsimThreshold } from './slideMetadataClient'
import { SSIM_PRESET_VALUES, ssimThresholdService } from './ssimThresholdService'

/** A plain copy: later saves cannot change it, and it can cross IPC and workers. */
const copyOf = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)) as T)

const DEFAULT_ML_THRESHOLDS: MlClassifierThresholds = { trustLow: 0.75, trustHigh: 0.9, slideCheckLow: 0.25 }

/**
 * The SSIM threshold an extraction in these classrooms uses. Adaptive is worked
 * out from the classrooms given and never stored, so lectures in different
 * rooms can be extracted side by side. No classrooms: the Normal value.
 */
export function ssimThresholdFor(
  slideConfig: Pick<SlideExtractionConfig, 'ssimPresetMode' | 'ssimThreshold'> | undefined,
  classrooms: { name: string }[] | null,
): number {
  const preset = slideConfig?.ssimPresetMode ?? 'adaptive'
  if (preset === 'custom') return slideConfig?.ssimThreshold ?? SSIM_PRESET_VALUES.normal
  return ssimThresholdService.getThresholdValue(preset, classrooms ?? [])
}

/** For an extraction that starts now. */
export function readExtractionSettings(classrooms: { name: string }[] | null): ExtractionSettings {
  const slide = configStore.slideExtraction
  return {
    checkInterval: slide?.checkInterval ?? 2000,
    enableDoubleVerification: slide?.enableDoubleVerification !== false,
    verificationCount: slide?.verificationCount ?? 2,
    ssimThreshold: ssimThresholdFor(slide, classrooms),
    enableDownsampling: slide?.enableDownsampling !== false,
    downsampleWidth: slide?.downsampleWidth || 480,
    downsampleHeight: slide?.downsampleHeight || 270,
    reducePngColors: slide?.enablePngColorReduction !== false,
  }
}

export interface PostProcessingSettings {
  config: PostProcessingConfig
  classifier: ClassifierSettings
  /** Detector parameters, or null when this run crops nothing. */
  autoCrop: Partial<DetectConfig> | null
  /** The run classifies with the built-in AI. */
  builtinAi: boolean
}

export interface PostProcessingVariant {
  /** Only classify: the pHash phases already ran on these slides. */
  aiOnly?: boolean
  /** One image per AI request, so each new slide of a watched lecture gets a quick answer. */
  oneByOne?: boolean
}

/** For a post-processing run of `outputPath` that starts now. */
export async function readPostProcessingSettings(
  outputPath: string,
  variant: PostProcessingVariant = {},
): Promise<PostProcessingSettings> {
  // Everything the store holds is copied before the first await.
  const slide = copyOf(configStore.slideExtraction)
  const ai = copyOf(configStore.aiFiltering)
  const enableAIFiltering = configStore.enableAIFiltering !== false
  const distinguishMaybeSlide = configStore.distinguishMaybeSlide !== false
  const enableAutoCropAIFilteredEdit = configStore.enableAutoCropAIFilteredEdit !== false
  const enableDedupAfterAutoCropAIFilteredEdit = configStore.enableDedupAfterAutoCropAIFilteredEdit !== false
  const mode = ai?.classifierMode === 'ml' ? 'ml' : 'llm'

  const [prompts, extractedWith] = await Promise.all([
    enableAIFiltering && mode === 'llm'
      ? window.electronAPI.ai.getClassificationPrompts(distinguishMaybeSlide)
      : Promise.resolve<ClassificationPrompts | undefined>(undefined),
    variant.aiOnly ? Promise.resolve(null) : readExtractionSsimThreshold(outputPath),
  ])

  return {
    config: {
      pHashThreshold: slide?.pHashThreshold || 10,
      // A folder without metadata says nothing about its rooms: the preset's own value.
      duplicateSSIMCheck: variant.aiOnly
        ? undefined
        : duplicateSSIMCheckFrom(slide, extractedWith ?? ssimThresholdFor(slide, null)),
      enableDuplicateRemoval: !variant.aiOnly && slide?.enableDuplicateRemoval !== false,
      enableExclusionList: !variant.aiOnly && slide?.enableExclusionList !== false,
      enableAIFiltering,
      distinguishMaybeSlide,
      enableAutoCropAIFilteredEdit,
      enableDedupAfterAutoCropAIFilteredEdit,
      exclusionList: filterEnabledExclusionItems(slide?.pHashExclusionList ?? []),
      aiBatchSize: variant.oneByOne ? 1 : resolveRendererAIRequestSettings(ai?.serviceType, ai).batchSize,
      aiImageResizeWidth: ai?.imageResizeWidth || 768,
      aiImageResizeHeight: ai?.imageResizeHeight || 432,
    },
    classifier: {
      mode,
      thresholds: { ...DEFAULT_ML_THRESHOLDS, ...ai?.mlThresholds },
      distinguishMaybeSlide,
      prompts,
    },
    autoCrop: enableAIFiltering && distinguishMaybeSlide && enableAutoCropAIFilteredEdit
      ? { mode: slide?.autoCropDetectorMode ?? 'canny_then_yolo', canny: slide?.autoCrop, yolo: slide?.autoCropYolo }
      : null,
    builtinAi: enableAIFiltering && mode === 'llm' && (ai?.serviceType ?? 'builtin') === 'builtin',
  }
}

/** For a task that starts (or starts again) now. */
export const readTaskSpeed = (): number => configStore.taskSpeed || 16
