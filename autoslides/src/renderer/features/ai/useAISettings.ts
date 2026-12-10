import { DOCS_URL } from '@common/serviceUrls'
import { computed, reactive, ref, toRaw, toRef, watch } from 'vue'
import { coalesce } from '@shared/services/requestCache'
import { useCopilotOAuth, type CopilotOAuthStep } from './useCopilotOAuth'
import { useMlClassifierSettings, type AIClassifierMode, type MlThresholdValues, type MlModelInfo } from './useMlClassifierSettings'
import { useModelChain, type ModelPreset } from './useModelChain'
import { detectCustomProvider, MODELSCOPE_API_BASE_URL, type CustomProviderId } from './providerDetect'
import type { AIRequestSettings, BuiltinCompletionParams } from '@common/aiRequestSettings'
import {
  resolveRendererAICompletionParams,
  resolveRendererAIRequestSettings,
  setRemoteBuiltinModelInfo
} from '@shared/services/builtinRequestSettings'
import { builtinAiStatus, setBuiltinAiStatus } from '@shared/services/builtinAiStatus'
import { missingReplyFormats, type PromptShape, type PromptVariant } from '@common/aiPromptGuard'
import { i18n } from '@shared/i18n'
import { createLogger } from '@shared/utils/logger';
const log = createLogger('AISettings');

export type AIServiceType = 'builtin' | 'custom' | 'copilot'
export type { AIClassifierMode, CustomProviderId, CopilotOAuthStep, MlThresholdValues, MlModelInfo, ModelPreset }
export { MODELSCOPE_API_BASE_URL }

export interface ApiUrlPreset {
  id: CustomProviderId
  label: string
  url: string
}

export interface ImageResizePreset {
  key: string
  label: string
  width: number
  height: number
}

// Every committed/temp value pair, with its initial default. One record per
// side replaces the former 28 individual refs; resetTempPairs() replaces the
// field-by-field copy in resetTempValues. Built-in service locks request
// settings and completion params to GET /model (hardcoded fallback if absent).
const AI_PAIR_DEFAULTS = {
  serviceType: 'builtin' as AIServiceType,
  customApiBaseUrl: '',
  customApiKey: '',
  customModelName: '',
  rateLimit: 10,
  batchSize: 4,
  maxConcurrent: 1,
  minTime: 6000,
  imageResizeWidth: 768,
  imageResizeHeight: 432,
  promptLive: '',
  promptRecorded: '',
  promptLiveDistinguish: '',
  promptRecordedDistinguish: '',
}
type AiPairs = typeof AI_PAIR_DEFAULTS
type PromptField = 'promptLive' | 'promptRecorded' | 'promptLiveDistinguish' | 'promptRecordedDistinguish'
export type PromptKey = `${PromptShape}.${PromptVariant}`

type ThinkingParamKey = 'enable_thinking' | 'thinking'

/** Staging values shown when a completion param's "Send" checkbox is on. */
const REQUEST_BODY_VALUE_DEFAULTS = {
  maxTokens: 100,
  temperature: 0,
  topP: 1,
  stream: false,
  enableThinking: false,
  thinkingKey: 'enable_thinking' as ThinkingParamKey,
}

/** Which completion keys are included in the request JSON (default matches main defaults). */
const REQUEST_BODY_SEND_DEFAULTS = {
  maxTokens: true,
  temperature: true,
  topP: false,
  stream: true,
  enableThinking: true,
}

type RequestBodyValues = typeof REQUEST_BODY_VALUE_DEFAULTS
type RequestBodySend = typeof REQUEST_BODY_SEND_DEFAULTS

function normalizeThinkingKey(key: unknown): ThinkingParamKey {
  return key === 'thinking' ? 'thinking' : 'enable_thinking'
}

function requestBodyToUi(rb: {
  maxTokens?: number | null
  temperature?: number | null
  topP?: number | null
  stream?: boolean | null
  enableThinking?: boolean | null
  thinkingKey?: ThinkingParamKey | null
} | undefined | null): { values: RequestBodyValues; send: RequestBodySend } {
  const src = rb || {}
  return {
    values: {
      maxTokens: src.maxTokens ?? REQUEST_BODY_VALUE_DEFAULTS.maxTokens,
      temperature: src.temperature ?? REQUEST_BODY_VALUE_DEFAULTS.temperature,
      topP: src.topP ?? REQUEST_BODY_VALUE_DEFAULTS.topP,
      stream: src.stream ?? REQUEST_BODY_VALUE_DEFAULTS.stream,
      enableThinking: src.enableThinking ?? REQUEST_BODY_VALUE_DEFAULTS.enableThinking,
      thinkingKey: normalizeThinkingKey(src.thinkingKey ?? REQUEST_BODY_VALUE_DEFAULTS.thinkingKey),
    },
    send: {
      maxTokens: src.maxTokens != null,
      temperature: src.temperature != null,
      topP: src.topP != null,
      stream: src.stream != null,
      enableThinking: src.enableThinking != null,
    },
  }
}

function uiToRequestBody(
  values: RequestBodyValues,
  send: RequestBodySend
): {
  maxTokens: number | null
  temperature: number | null
  topP: number | null
  stream: boolean | null
  enableThinking: boolean | null
  thinkingKey: ThinkingParamKey
} {
  return {
    maxTokens: send.maxTokens
      ? Math.max(1, Math.min(8192, Math.round(Number(values.maxTokens) || 0)))
      : null,
    temperature: send.temperature
      ? Math.max(0, Math.min(2, Number(values.temperature)))
      : null,
    topP: send.topP ? Math.max(0, Math.min(1, Number(values.topP))) : null,
    // Classification has no SSE consumer — always send stream:false; UI is locked.
    stream: false,
    enableThinking: send.enableThinking ? !!values.enableThinking : null,
    // Always persist the key choice so unchecking Send doesn't forget the dialect.
    thinkingKey: normalizeThinkingKey(values.thinkingKey),
  }
}

export function useAISettings() {
  const committed = reactive<AiPairs>({ ...AI_PAIR_DEFAULTS })
  const temp = reactive<AiPairs>({ ...AI_PAIR_DEFAULTS })
  const resetTempPairs = () => Object.assign(temp, toRaw(committed))

  // Last user-owned request settings (custom/copilot). Built-in display uses
  // the server advertisement and must not overwrite these on save.
  const userRequestSettings: AIRequestSettings = {
    rateLimit: AI_PAIR_DEFAULTS.rateLimit,
    batchSize: AI_PAIR_DEFAULTS.batchSize,
    maxConcurrent: AI_PAIR_DEFAULTS.maxConcurrent,
    minTime: AI_PAIR_DEFAULTS.minTime,
  }

  const assignRequestSettings = (target: AiPairs, settings: AIRequestSettings) => {
    target.rateLimit = settings.rateLimit
    target.batchSize = settings.batchSize
    target.maxConcurrent = settings.maxConcurrent
    target.minTime = settings.minTime
  }

  const snapshotUserRequestSettings = (source: AIRequestSettings) => {
    userRequestSettings.rateLimit = source.rateLimit
    userRequestSettings.batchSize = source.batchSize
    userRequestSettings.maxConcurrent = source.maxConcurrent
    userRequestSettings.minTime = source.minTime
  }

  const applyBuiltinRequestSettingsTo = (target: AiPairs) => {
    assignRequestSettings(target, resolveRendererAIRequestSettings('builtin'))
  }

  const userRequestBody: BuiltinCompletionParams = {
    maxTokens: REQUEST_BODY_VALUE_DEFAULTS.maxTokens,
    temperature: REQUEST_BODY_VALUE_DEFAULTS.temperature,
    topP: null,
    stream: false,
    enableThinking: REQUEST_BODY_VALUE_DEFAULTS.enableThinking,
    thinkingKey: REQUEST_BODY_VALUE_DEFAULTS.thinkingKey,
  }

  const snapshotUserRequestBody = (rb: BuiltinCompletionParams) => {
    userRequestBody.maxTokens = rb.maxTokens
    userRequestBody.temperature = rb.temperature
    userRequestBody.topP = rb.topP
    userRequestBody.stream = rb.stream
    userRequestBody.enableThinking = rb.enableThinking
    userRequestBody.thinkingKey = rb.thinkingKey
  }

  const applyCompletionParamsToUi = (
    rb: BuiltinCompletionParams,
    values: RequestBodyValues,
    send: RequestBodySend
  ) => {
    const ui = requestBodyToUi(rb)
    Object.assign(values, ui.values)
    Object.assign(send, ui.send)
  }

  const applyBuiltinCompletionParamsToUi = () => {
    const rb = resolveRendererAICompletionParams('builtin')
    applyCompletionParamsToUi(rb, committedRequestBodyValues, committedRequestBodySend)
    applyCompletionParamsToUi(rb, tempRequestBodyValues, tempRequestBodySend)
  }

  // Completion request-body knobs (Send checkbox + staging value per key).
  const committedRequestBodyValues = reactive<RequestBodyValues>({ ...REQUEST_BODY_VALUE_DEFAULTS })
  const committedRequestBodySend = reactive<RequestBodySend>({ ...REQUEST_BODY_SEND_DEFAULTS })
  const tempRequestBodyValues = reactive<RequestBodyValues>({ ...REQUEST_BODY_VALUE_DEFAULTS })
  const tempRequestBodySend = reactive<RequestBodySend>({ ...REQUEST_BODY_SEND_DEFAULTS })
  const resetTempRequestBody = () => {
    Object.assign(tempRequestBodyValues, toRaw(committedRequestBodyValues))
    Object.assign(tempRequestBodySend, toRaw(committedRequestBodySend))
  }

  // Named refs into the records — the exact public names AISettingsTab
  // destructures and v-models; toRef keeps them writable and reactive.
  const aiServiceType = toRef(committed, 'serviceType')
  const tempAiServiceType = toRef(temp, 'serviceType')
  const aiCustomApiBaseUrl = toRef(committed, 'customApiBaseUrl')
  const tempAiCustomApiBaseUrl = toRef(temp, 'customApiBaseUrl')
  const aiCustomApiKey = toRef(committed, 'customApiKey')
  const tempAiCustomApiKey = toRef(temp, 'customApiKey')
  const aiCustomModelName = toRef(committed, 'customModelName')
  const tempAiCustomModelName = toRef(temp, 'customModelName')
  const showApiKey = ref(false)

  const aiRateLimit = toRef(committed, 'rateLimit')
  const tempAiRateLimit = toRef(temp, 'rateLimit')
  const aiBatchSize = toRef(committed, 'batchSize')
  const tempAiBatchSize = toRef(temp, 'batchSize')
  const aiMaxConcurrent = toRef(committed, 'maxConcurrent')
  const tempAiMaxConcurrent = toRef(temp, 'maxConcurrent')
  const aiMinTime = toRef(committed, 'minTime')
  const tempAiMinTime = toRef(temp, 'minTime')

  const maxAiRateLimit = computed(() => {
    return tempAiServiceType.value === 'builtin' ? 10 : 60
  })

  const aiImageResizeWidth = toRef(committed, 'imageResizeWidth')
  const tempAiImageResizeWidth = toRef(temp, 'imageResizeWidth')
  const aiImageResizeHeight = toRef(committed, 'imageResizeHeight')
  const tempAiImageResizeHeight = toRef(temp, 'imageResizeHeight')
  const selectedImageResizePreset = ref('768x432')

  const imageResizePresets: ImageResizePreset[] = [
    { key: '512x288', label: '512x288', width: 512, height: 288 },
    { key: '768x432', label: '768x432', width: 768, height: 432 },
    { key: '1024x576', label: '1024x576', width: 1024, height: 576 },
    { key: '1920x1080', label: '1920x1080', width: 1920, height: 1080 }
  ]

  // AI prompts — simple variant
  const aiPromptLive = toRef(committed, 'promptLive')
  const tempAiPromptLive = toRef(temp, 'promptLive')
  const aiPromptRecorded = toRef(committed, 'promptRecorded')
  const tempAiPromptRecorded = toRef(temp, 'promptRecorded')

  // AI prompts — distinguish variant
  const aiPromptLiveDistinguish = toRef(committed, 'promptLiveDistinguish')
  const tempAiPromptLiveDistinguish = toRef(temp, 'promptLiveDistinguish')
  const aiPromptRecordedDistinguish = toRef(committed, 'promptRecordedDistinguish')
  const tempAiPromptRecordedDistinguish = toRef(temp, 'promptRecordedDistinguish')

  // Built-in model info

  // Presets. ModelScope is the only named provider; any other base URL is a
  // generic custom endpoint with a free-text model name.
  const apiUrlPresets: ApiUrlPreset[] = [
    { id: 'modelscope', label: 'ModelScope', url: MODELSCOPE_API_BASE_URL }
  ]

  const modelscopeModelPresets: ModelPreset[] = [
    { label: 'Qwen3.5-397B-A17B', name: 'Qwen/Qwen3.5-397B-A17B' },
    { label: 'Qwen3.5-122B-A10B', name: 'Qwen/Qwen3.5-122B-A10B' },
    { label: 'Qwen3.5-35B-A3B', name: 'Qwen/Qwen3.5-35B-A3B' },
    { label: 'Qwen3.5-27B', name: 'Qwen/Qwen3.5-27B' },
    { label: 'Qwen3.8-27B', name: 'Qwen/Qwen3.8-27B' }
  ]

  const selectedApiUrlPreset = ref('')

  // Custom-provider identity derived from the current (temp) URL.
  // The JSON reply examples each prompt must show so its reply can be read
  // back (@common/aiPromptGuard), keyed `<shape>.<variant>`; the missing ones
  // are shown under each textarea, and Save refuses a changed prompt that
  // lacks one.
  const PROMPT_FIELDS: Array<{ key: PromptKey; shape: PromptShape; variant: PromptVariant; field: PromptField }> = [
    { key: 'live.simple', shape: 'live', variant: 'simple', field: 'promptLive' },
    { key: 'recorded.simple', shape: 'recorded', variant: 'simple', field: 'promptRecorded' },
    { key: 'live.distinguish', shape: 'live', variant: 'distinguish', field: 'promptLiveDistinguish' },
    { key: 'recorded.distinguish', shape: 'recorded', variant: 'distinguish', field: 'promptRecordedDistinguish' },
  ]
  const promptMissingFormats = computed(() => {
    const out = {} as Record<PromptKey, string[]>
    for (const { key, shape, variant, field } of PROMPT_FIELDS) out[key] = missingReplyFormats(temp[field], shape, variant)
    return out
  })

  const currentCustomProvider = computed<CustomProviderId>(() =>
    detectCustomProvider(tempAiCustomApiBaseUrl.value)
  )

  // Compose sub-composables
  const copilot = useCopilotOAuth()
  const mlClassifier = useMlClassifierSettings()
  const modelChain = useModelChain({ tempPrimaryModelName: tempAiCustomModelName })

  // When the user switches to 'custom' service type and no URL is configured yet,
  // pre-fill with ModelScope defaults.
  watch(tempAiServiceType, (next, prev) => {
    if (next === 'custom' && prev !== 'custom' && !tempAiCustomApiBaseUrl.value) {
      tempAiCustomApiBaseUrl.value = MODELSCOPE_API_BASE_URL
      modelChain.tempCustomModelChain.value = modelscopeModelPresets.map(p => p.name)
      if (modelChain.tempCustomModelChain.value.length > 0) {
        tempAiCustomModelName.value = modelChain.tempCustomModelChain.value[0]
      }
    }
    if (prev && prev !== 'builtin') {
      snapshotUserRequestSettings(temp)
      snapshotUserRequestBody(uiToRequestBody(tempRequestBodyValues, tempRequestBodySend))
    }
    if (next === 'builtin') {
      applyBuiltinRequestSettingsTo(temp)
      applyCompletionParamsToUi(
        resolveRendererAICompletionParams('builtin'),
        tempRequestBodyValues,
        tempRequestBodySend
      )
    } else if (prev === 'builtin') {
      assignRequestSettings(temp, userRequestSettings)
      applyCompletionParamsToUi(userRequestBody, tempRequestBodyValues, tempRequestBodySend)
    }
  })

  const loadAISettings = async () => {
    try {
      const aiConfig = await window.electronAPI.config.getAIFilteringConfig()
      if (aiConfig) {
        // Per-key falsy fallbacks. Written to BOTH records so committed === temp
        // after a load. Built-in then overlays the locked request settings.
        const loaded: Omit<AiPairs, 'promptLive' | 'promptRecorded' | 'promptLiveDistinguish' | 'promptRecordedDistinguish'> = {
          serviceType: aiConfig.serviceType || 'builtin',
          customApiBaseUrl: aiConfig.customApiBaseUrl || '',
          customApiKey: aiConfig.customApiKey || '',
          customModelName: aiConfig.customModelName || '',
          rateLimit: aiConfig.rateLimit || 10,
          batchSize: aiConfig.batchSize || 4,
          maxConcurrent: aiConfig.maxConcurrent || 1,
          minTime: aiConfig.minTime || 6000,
          imageResizeWidth: aiConfig.imageResizeWidth || 768,
          imageResizeHeight: aiConfig.imageResizeHeight || 432,
        }
        snapshotUserRequestSettings(loaded)
        Object.assign(committed, loaded)
        Object.assign(temp, loaded)
        if (loaded.serviceType === 'builtin') {
          applyBuiltinRequestSettingsTo(committed)
          applyBuiltinRequestSettingsTo(temp)
        }

        modelChain.tempCustomModelChain.value = Array.isArray(aiConfig.customModelChain)
          ? [...aiConfig.customModelChain]
          : []

        const matchingPreset = imageResizePresets.find(
          p => p.width === aiImageResizeWidth.value && p.height === aiImageResizeHeight.value
        )
        selectedImageResizePreset.value = matchingPreset?.key || '768x432'

        const loadedBody: BuiltinCompletionParams = {
          maxTokens: aiConfig.requestBody?.maxTokens ?? null,
          temperature: aiConfig.requestBody?.temperature ?? null,
          topP: aiConfig.requestBody?.topP ?? null,
          stream: aiConfig.requestBody?.stream ?? null,
          enableThinking: aiConfig.requestBody?.enableThinking ?? null,
          thinkingKey: normalizeThinkingKey(aiConfig.requestBody?.thinkingKey),
        }
        snapshotUserRequestBody(loadedBody)
        if (loaded.serviceType === 'builtin') {
          applyBuiltinCompletionParamsToUi()
        } else {
          applyCompletionParamsToUi(loadedBody, committedRequestBodyValues, committedRequestBodySend)
          applyCompletionParamsToUi(loadedBody, tempRequestBodyValues, tempRequestBodySend)
        }

        await copilot.applyLoadedConfig(aiConfig)
        mlClassifier.applyLoadedConfig(aiConfig)
      }

      const [simplePrompts, distinguishPrompts] = await Promise.all([
        window.electronAPI.config.getAIPrompts('simple'),
        window.electronAPI.config.getAIPrompts('distinguish')
      ])
      if (simplePrompts) {
        committed.promptLive = temp.promptLive = simplePrompts.live || ''
        committed.promptRecorded = temp.promptRecorded = simplePrompts.recorded || ''
      }
      if (distinguishPrompts) {
        committed.promptLiveDistinguish = temp.promptLiveDistinguish = distinguishPrompts.live || ''
        committed.promptRecordedDistinguish = temp.promptRecordedDistinguish = distinguishPrompts.recorded || ''
      }
    } catch (error) {
      log.error('Failed to load AI settings:', error)
    }
  }

  const saveAISettings = async () => {
    try {
      // Before anything is written: a changed prompt the app could not read
      // the replies of is not saved (main refuses it too).
      const unusable = PROMPT_FIELDS.filter(({ key, field }) =>
        temp[field] !== committed[field] && promptMissingFormats.value[key].length > 0)
      if (unusable.length > 0) {
        throw new Error(i18n.global.t('advanced.ai.promptsMissingFormat', {
          examples: [...new Set(unusable.flatMap(({ key }) => promptMissingFormats.value[key]))].join('; '),
        }))
      }
      // Built-in request settings are server-owned — persist the last user
      // (custom/copilot) values so switching back doesn't lose them.
      const isBuiltin = tempAiServiceType.value === 'builtin'
      if (!isBuiltin) {
        snapshotUserRequestSettings(temp)
        snapshotUserRequestBody(uiToRequestBody(tempRequestBodyValues, tempRequestBodySend))
      }
      const persistRequest: AIRequestSettings = isBuiltin
        ? { ...userRequestSettings }
        : {
            rateLimit: Math.max(1, Math.min(60, tempAiRateLimit.value)),
            batchSize: Math.max(1, Math.min(10, tempAiBatchSize.value)),
            maxConcurrent: Math.max(1, Math.min(10, tempAiMaxConcurrent.value)),
            minTime: Math.max(0, Math.min(60000, tempAiMinTime.value)),
          }
      const displayRequest = isBuiltin
        ? resolveRendererAIRequestSettings('builtin')
        : persistRequest
      const persistBody: BuiltinCompletionParams = isBuiltin
        ? { ...userRequestBody }
        : uiToRequestBody(tempRequestBodyValues, tempRequestBodySend)
      const displayBody = isBuiltin
        ? resolveRendererAICompletionParams('builtin')
        : persistBody

      // Save ML classifier mode + thresholds (independent IPC calls)
      await mlClassifier.save()

      // Resolve primary model from the chain for ModelScope; others use temp name directly.
      const chainProvider = detectCustomProvider(tempAiCustomApiBaseUrl.value)
      const chainToSave = chainProvider === 'modelscope' ? [...modelChain.tempCustomModelChain.value] : []
      const effectiveModelName = chainProvider === 'modelscope' && chainToSave.length > 0
        ? chainToSave[0]
        : tempAiCustomModelName.value

      await window.electronAPI.config.setAIFilteringConfig({
        serviceType: tempAiServiceType.value,
        customApiBaseUrl: tempAiCustomApiBaseUrl.value,
        customApiKey: tempAiCustomApiKey.value,
        customModelName: effectiveModelName,
        customModelChain: chainToSave,
        customProviderId: chainProvider,
        copilotGhoToken: copilot.copilotGhoToken.value,
        copilotModelName: copilot.tempCopilotModelName.value,
        copilotUsername: copilot.copilotUsername.value,
        copilotAvatarUrl: copilot.copilotAvatarUrl.value,
        rateLimit: persistRequest.rateLimit,
        batchSize: persistRequest.batchSize,
        imageResizeWidth: tempAiImageResizeWidth.value,
        imageResizeHeight: tempAiImageResizeHeight.value,
        maxConcurrent: persistRequest.maxConcurrent,
        minTime: persistRequest.minTime,
        requestBody: persistBody
      })

      tempAiCustomModelName.value = effectiveModelName

      aiServiceType.value = tempAiServiceType.value
      aiCustomApiBaseUrl.value = tempAiCustomApiBaseUrl.value
      aiCustomApiKey.value = tempAiCustomApiKey.value
      aiCustomModelName.value = tempAiCustomModelName.value
      copilot.copilotModelName.value = copilot.tempCopilotModelName.value
      assignRequestSettings(committed, displayRequest)
      assignRequestSettings(temp, displayRequest)
      aiImageResizeWidth.value = tempAiImageResizeWidth.value
      aiImageResizeHeight.value = tempAiImageResizeHeight.value

      applyCompletionParamsToUi(displayBody, committedRequestBodyValues, committedRequestBodySend)
      applyCompletionParamsToUi(displayBody, tempRequestBodyValues, tempRequestBodySend)

      if (tempAiPromptLive.value !== aiPromptLive.value) {
        await window.electronAPI.config.setAIPrompt('live', tempAiPromptLive.value, 'simple')
        aiPromptLive.value = tempAiPromptLive.value
      }
      if (tempAiPromptRecorded.value !== aiPromptRecorded.value) {
        await window.electronAPI.config.setAIPrompt('recorded', tempAiPromptRecorded.value, 'simple')
        aiPromptRecorded.value = tempAiPromptRecorded.value
      }
      if (tempAiPromptLiveDistinguish.value !== aiPromptLiveDistinguish.value) {
        await window.electronAPI.config.setAIPrompt('live', tempAiPromptLiveDistinguish.value, 'distinguish')
        aiPromptLiveDistinguish.value = tempAiPromptLiveDistinguish.value
      }
      if (tempAiPromptRecordedDistinguish.value !== aiPromptRecordedDistinguish.value) {
        await window.electronAPI.config.setAIPrompt('recorded', tempAiPromptRecordedDistinguish.value, 'distinguish')
        aiPromptRecordedDistinguish.value = tempAiPromptRecordedDistinguish.value
      }
    } catch (error) {
      log.error('Failed to save AI settings:', error)
      throw error
    }
  }

  // GET /v1/model needs no sign-in: the status shows signed out too.
  const refreshBuiltinModel = async () => {
    const previous = builtinAiStatus.value
    setBuiltinAiStatus({ ...previous, state: 'checking', blocked: false })

    try {
      // Startup fires this twice (LeftPanel mount + App setup); join the
      // in-flight request instead. Log inside the fetcher so a joined call
      // does not repeat the request's lines.
      let joined = true
      const info = await coalesce('builtinModelInfo', async () => {
        joined = false
        log.debug('[AI] refreshBuiltinModel: Fetching model info...')
        const fetched = await window.electronAPI.ai.getBuiltinModelInfo()
        log.debug('[AI] refreshBuiltinModel: API response:', fetched)
        return fetched
      })
      if (joined) log.debug('[AI] refreshBuiltinModel: joined in-flight request')
      setBuiltinAiStatus({ state: info.status, model: info.model, notice: info.notice, blocked: false })
      if (info.status === 'paused') return
      setRemoteBuiltinModelInfo(info)
      const lockedBody = resolveRendererAICompletionParams('builtin')
      if (tempAiServiceType.value === 'builtin') {
        applyBuiltinRequestSettingsTo(temp)
        applyCompletionParamsToUi(lockedBody, tempRequestBodyValues, tempRequestBodySend)
      }
      if (aiServiceType.value === 'builtin') {
        applyBuiltinRequestSettingsTo(committed)
        applyCompletionParamsToUi(lockedBody, committedRequestBodyValues, committedRequestBodySend)
      }
    } catch (error) {
      log.error('[AI] refreshBuiltinModel: Failed to fetch built-in model info:', error)
      const errorMessage = error instanceof Error ? error.message : String(error)
      setBuiltinAiStatus({ state: 'unreachable', model: '', notice: null, blocked: errorMessage.includes('cloudflareBlocked') })
    }
  }

  // Preset handlers
  const onApiUrlPresetChange = () => {
    if (selectedApiUrlPreset.value) {
      tempAiCustomApiBaseUrl.value = selectedApiUrlPreset.value
    }
  }

  const onImageResizePresetChange = () => {
    const preset = imageResizePresets.find(p => p.key === selectedImageResizePreset.value)
    if (preset) {
      tempAiImageResizeWidth.value = preset.width
      tempAiImageResizeHeight.value = preset.height
    }
  }

  const resetAiPrompt = async (type: 'live' | 'recorded', variant: 'simple' | 'distinguish' = 'simple') => {
    try {
      const defaultPrompt = await window.electronAPI.config.resetAIPrompt(type, variant)
      if (variant === 'distinguish') {
        if (type === 'live') {
          tempAiPromptLiveDistinguish.value = defaultPrompt
          aiPromptLiveDistinguish.value = defaultPrompt
        } else {
          tempAiPromptRecordedDistinguish.value = defaultPrompt
          aiPromptRecordedDistinguish.value = defaultPrompt
        }
      } else {
        if (type === 'live') {
          tempAiPromptLive.value = defaultPrompt
          aiPromptLive.value = defaultPrompt
        } else {
          tempAiPromptRecorded.value = defaultPrompt
          aiPromptRecorded.value = defaultPrompt
        }
      }
    } catch (error) {
      log.error(`Failed to reset AI prompt for ${type} (${variant}):`, error)
    }
  }

  const updateAiBatchSize = () => {
    if (tempAiServiceType.value === 'builtin') {
      applyBuiltinRequestSettingsTo(temp)
      return
    }
    tempAiBatchSize.value = Math.max(1, Math.min(10, Math.round(tempAiBatchSize.value)))
  }

  const openCustomServiceDocs = async () => {
    try {
      await window.electronAPI.shell.openExternal(DOCS_URL)
    } catch (error) {
      log.error('Failed to open custom service docs:', error)
    }
  }

  const resetTempValues = () => {
    resetTempPairs()
    resetTempRequestBody()
    if (temp.serviceType === 'builtin') {
      applyBuiltinRequestSettingsTo(temp)
      applyCompletionParamsToUi(
        resolveRendererAICompletionParams('builtin'),
        tempRequestBodyValues,
        tempRequestBodySend
      )
    } else {
      snapshotUserRequestSettings(committed)
      snapshotUserRequestBody(uiToRequestBody(committedRequestBodyValues, committedRequestBodySend))
    }
    if (modelChain.tempCustomModelChain.value.length === 0 && aiCustomModelName.value) {
      modelChain.tempCustomModelChain.value = [aiCustomModelName.value]
    }
    selectedApiUrlPreset.value = ''
    const matchingPreset = imageResizePresets.find(
      p => p.width === aiImageResizeWidth.value && p.height === aiImageResizeHeight.value
    )
    selectedImageResizePreset.value = matchingPreset?.key || '768x432'
    showApiKey.value = false

    copilot.resetTemp()
    mlClassifier.resetTemp()
  }

  return {
    // Service type
    aiServiceType,
    tempAiServiceType,

    // Custom API settings
    aiCustomApiBaseUrl,
    tempAiCustomApiBaseUrl,
    aiCustomApiKey,
    tempAiCustomApiKey,
    aiCustomModelName,
    tempAiCustomModelName,
    showApiKey,

    // Copilot (delegated)
    copilotGhoToken: copilot.copilotGhoToken,
    tempCopilotGhoToken: copilot.tempCopilotGhoToken,
    copilotModelName: copilot.copilotModelName,
    tempCopilotModelName: copilot.tempCopilotModelName,
    copilotUsername: copilot.copilotUsername,
    copilotAvatarUrl: copilot.copilotAvatarUrl,
    showCopilotToken: copilot.showCopilotToken,
    copilotOAuthStep: copilot.copilotOAuthStep,
    copilotUserCode: copilot.copilotUserCode,
    copilotVerificationUri: copilot.copilotVerificationUri,
    copilotOAuthError: copilot.copilotOAuthError,
    isCopilotLoading: copilot.isCopilotLoading,
    copilotModelPresets: copilot.copilotModelPresets,
    selectedCopilotModelPreset: copilot.selectedCopilotModelPreset,
    onCopilotModelPresetChange: copilot.onCopilotModelPresetChange,
    startCopilotOAuth: copilot.startCopilotOAuth,
    validateCopilotToken: copilot.validateCopilotToken,
    cancelCopilotOAuth: copilot.cancelCopilotOAuth,
    disconnectCopilot: copilot.disconnectCopilot,

    // Rate limit and batch size
    aiRateLimit,
    tempAiRateLimit,
    aiBatchSize,
    tempAiBatchSize,
    maxAiRateLimit,

    // Concurrency control
    aiMaxConcurrent,
    tempAiMaxConcurrent,
    aiMinTime,
    tempAiMinTime,

    // Completion request-body parameters (Send + value)
    tempRequestBodyValues,
    tempRequestBodySend,

    // Image resize settings
    aiImageResizeWidth,
    tempAiImageResizeWidth,
    aiImageResizeHeight,
    tempAiImageResizeHeight,
    selectedImageResizePreset,
    imageResizePresets,

    // AI prompts — simple variant
    aiPromptLive,
    tempAiPromptLive,
    promptMissingFormats,
    aiPromptRecorded,
    tempAiPromptRecorded,

    // AI prompts — distinguish variant
    aiPromptLiveDistinguish,
    tempAiPromptLiveDistinguish,
    aiPromptRecordedDistinguish,
    tempAiPromptRecordedDistinguish,

    // Built-in model info
    builtinStatus: builtinAiStatus,

    // Presets
    apiUrlPresets,
    modelscopeModelPresets,
    selectedApiUrlPreset,

    // Model chain (delegated)
    currentCustomProvider,
    tempCustomModelChain: modelChain.tempCustomModelChain,
    exhaustedModels: modelChain.exhaustedModels,
    refreshExhaustedModels: modelChain.refreshExhaustedModels,
    moveModelUp: modelChain.moveModelUp,
    moveModelDown: modelChain.moveModelDown,
    updateModelAt: modelChain.updateModelAt,
    removeModelAt: modelChain.removeModelAt,
    newModelInput: modelChain.newModelInput,
    selectedAddPreset: modelChain.selectedAddPreset,
    onAddPresetSelect: modelChain.onAddPresetSelect,
    addPendingModel: modelChain.addPendingModel,

    // ML classifier (delegated)
    aiClassifierMode: mlClassifier.aiClassifierMode,
    tempAiClassifierMode: mlClassifier.tempAiClassifierMode,
    mlThresholds: mlClassifier.mlThresholds,
    tempMlThresholds: mlClassifier.tempMlThresholds,
    mlModelInfo: mlClassifier.mlModelInfo,
    watchMlModelInfo: mlClassifier.watchMlModelInfo,
    mlModelActionBusy: mlClassifier.mlModelActionBusy,
    mlModelActionFailed: mlClassifier.mlModelActionFailed,
    importCustomMlModel: mlClassifier.importCustomMlModel,
    deleteCustomMlModel: mlClassifier.deleteCustomMlModel,
    downloadDefaultMlModel: mlClassifier.downloadDefaultMlModel,
    deleteDownloadedMlModel: mlClassifier.deleteDownloadedMlModel,

    // Methods
    loadAISettings,
    saveAISettings,
    refreshBuiltinModel,
    onApiUrlPresetChange,
    onImageResizePresetChange,
    resetAiPrompt,
    updateAiBatchSize,
    openCustomServiceDocs,
    resetTempValues
  }
}

export type UseAISettingsReturn = ReturnType<typeof useAISettings>
