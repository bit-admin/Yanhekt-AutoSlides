import { computed, type Ref } from 'vue'
import { useAccountBlocked } from '@shared/services/accountBlocked'
import { builtinAiInUse, builtinAiRunPaused } from '@shared/services/builtinAiStatus'
import type { AIFilteringError } from './usePostProcessing'

/** Whether a player's warning box has an AI filtering line (AiFilteringWarnings.vue draws it). */
export function useAiFilteringWarnings(error: Ref<AIFilteringError>) {
  const accountBlocked = useAccountBlocked()
  const runBlocked = computed(() => accountBlocked.value && builtinAiInUse.value)
  const hasAiWarning = computed(() => error.value.type !== 'none' || builtinAiRunPaused.value || runBlocked.value)
  return { runBlocked, hasAiWarning }
}
