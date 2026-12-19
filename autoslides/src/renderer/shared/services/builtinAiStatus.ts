// The built-in AI's status as the app last saw it, shared by Settings → AI,
// the places a run starts, and the post-processing pipeline. GET /v1/model
// sets it (useAISettings.refreshBuiltinModel, from app start, signed in or
// not); an `ai_paused` answer to a run marks it paused at once, and a run the
// built-in AI answers while it shows paused marks it available again.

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

/**
 * A run classified images while the status said paused: the service is back
 * (switched on since the last fetch), so the paused notice goes. Only when
 * runs use the built-in AI; a custom service answering says nothing about it.
 */
export function markBuiltinAiAnswered(): void {
  if (status.value.state !== 'paused' || !builtinAiInUse.value) return
  status.value = { ...status.value, state: 'available', notice: null }
}

/** Runs would use the built-in AI: AI filtering on, LLM classifier, built-in service. */
export const builtinAiInUse = computed(() => {
  if (configStore.enableAIFiltering === false) return false
  const ai = configStore.aiFiltering
  return (ai?.classifierMode ?? 'llm') === 'llm' && (ai?.serviceType ?? 'builtin') === 'builtin'
})

/** Runs would use the built-in AI and it is paused. */
export const builtinAiRunPaused = computed(() => status.value.state === 'paused' && builtinAiInUse.value)
