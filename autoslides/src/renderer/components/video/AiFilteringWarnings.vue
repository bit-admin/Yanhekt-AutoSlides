<template>
  <div v-if="runBlocked || error.type === 'account-blocked'" class="warning-message" lang="en">
    <span class="selectable">{{ ACCOUNT_BLOCKED_AI_TEXT }}</span>
    <button v-if="!runBlocked" @click="emit('dismiss')" class="dismiss-btn" :title="$t('playback.dismiss')">×</button>
  </div>
  <div v-else-if="builtinAiRunPaused || error.type === 'paused'" class="warning-message">
    <BuiltinAiPausedText />
    <button v-if="error.type === 'paused' && !builtinAiRunPaused" @click="emit('dismiss')" class="dismiss-btn" :title="$t('playback.dismiss')">×</button>
  </div>
  <div v-if="errorText" class="warning-message ai-error selectable">
    {{ errorText }}
    <button @click="emit('dismiss')" class="dismiss-btn" :title="$t('playback.dismiss')">×</button>
  </div>
</template>

<script setup lang="ts">
// The AI filtering lines of a player's warning box (Yanhekt and Yanhe 2.0):
// the built-in AI cannot be used (blocked account, paused service), and what
// went wrong in the last run. The parent draws the box and shows it when
// useAiFilteringWarnings().hasAiWarning says there is a line.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AIFilteringError } from '@features/download/usePostProcessing'
import { builtinAiRunPaused } from '@shared/services/builtinAiStatus'
import { ACCOUNT_BLOCKED_AI_TEXT } from '@common/accountBlocked'
import BuiltinAiPausedText from './BuiltinAiPausedText.vue'

const props = defineProps<{
  error: AIFilteringError
  /** Runs would use the built-in AI and the account is blocked. */
  runBlocked: boolean
}>()

const emit = defineEmits<{ dismiss: [] }>()

const { t } = useI18n()

const errorText = computed(() => {
  switch (props.error.type) {
    case '403': return t('playback.aiError403')
    case 'sign-in': return t('playback.aiErrorSignIn')
    case '413': return t('playback.aiError413')
    case '429': return t('playback.aiError429')
    case 'busy': return t('playback.aiErrorBuiltinBusy')
    case 'http': return t('playback.aiErrorHttp', { code: props.error.httpCode })
    case 'unknown': return t('playback.aiErrorUnknown')
    default: return ''
  }
})
</script>

<style scoped>
.warning-message {
  margin: 0;
}

.warning-message.ai-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--danger);
}

.dismiss-btn {
  background: none;
  border: none;
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 16px;
  padding: 0 4px;
  line-height: 1;
  opacity: 0.7;
  transition: opacity 0.2s;
}

.dismiss-btn:hover {
  opacity: 1;
  color: var(--text-primary);
}
</style>
