// The built-in AI's status as the app last saw it, shared by Settings → AI,
// the places a run starts, and the post-processing pipeline. GET /v1/model
// sets it (useAISettings.refreshBuiltinModel, from app start, signed in or
// not); an `ai_paused` answer to a run marks it paused at once.

import { computed, ref } from 'vue'
import type { BuiltinNotice } from '@common/aiRequestSettings'
import { configStore } from './configStore'

export type BuiltinAiState = 'checking' | 'available' | 'paused' | 'unreachable'

export interface BuiltinAiStatus {
  state: BuiltinAiState
  /** Display model name, when available. */
  model: string
  /** The service's own words, with paused. */
  notice: BuiltinNotice | null
  /** Unreachable because a block or challenge page answered. */
  blocked: boolean
}

const status = ref<BuiltinAiStatus>({ state: 'checking', model: '', notice: null, blocked: false })

export const builtinAiStatus = computed<BuiltinAiStatus>(() => status.value)

export function setBuiltinAiStatus(next: BuiltinAiStatus): void {
  status.value = { ...next, notice: next.notice ? { ...next.notice } : null }
}

/** A run was refused with `ai_paused`. The notice stays until the next fetch brings one. */
export function markBuiltinAiPaused(): void {
  if (status.value.state !== 'paused') status.value = { ...status.value, state: 'paused' }
}

/** Runs would use the built-in AI (AI filtering on, LLM classifier, built-in service) and it is paused. */
export const builtinAiRunPaused = computed(() => {
  if (status.value.state !== 'paused') return false
  if (configStore.enableAIFiltering === false) return false
  const ai = configStore.aiFiltering
  return (ai?.classifierMode ?? 'llm') === 'llm' && (ai?.serviceType ?? 'builtin') === 'builtin'
})
