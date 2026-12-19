<template>
  <p v-if="blocked" class="ai-status-line ai-status-line--blocked selectable" role="status" lang="en">
    {{ ACCOUNT_BLOCKED_AI_TEXT }}
  </p>
  <p v-else-if="builtinAiRunPaused" class="ai-status-line" role="status">
    <BuiltinAiPausedText />
  </p>
  <p v-else-if="busyJob" class="ai-status-line ai-status-line--busy" role="status">
    <span class="selectable">{{ $t('playback.aiErrorBuiltinBusy') }}</span>
    <button class="dismiss-btn" :title="$t('playback.dismiss')" :aria-label="$t('playback.dismiss')" @click="dismissBusy">×</button>
  </p>
</template>

<script setup lang="ts">
// The line above the Task and Download lists about the built-in AI: the
// account is blocked, the service is paused, or it was busy in the list's
// latest finished run. Busy goes like the player's banner: when dismissed, or
// when the next run finishes without it. The parent shows this only when its
// list has items that run AI filtering.
import { computed } from 'vue'
import BuiltinAiPausedText from '@renderer/components/video/BuiltinAiPausedText.vue'
import { builtinAiInUse, builtinAiRunPaused } from '@shared/services/builtinAiStatus'
import { useAccountBlocked } from '@shared/services/accountBlocked'
import { latestBusyJob, type PostProcessJob } from '@shared/services/postProcessingService'
import { ACCOUNT_BLOCKED_AI_TEXT } from '@common/accountBlocked'

const props = defineProps<{
  /** The post-processing jobs of the list's items. */
  jobs: PostProcessJob[]
}>()

const accountBlocked = useAccountBlocked()
const blocked = computed(() => accountBlocked.value && builtinAiInUse.value)
const busyJob = computed(() => latestBusyJob(props.jobs))

const dismissBusy = () => {
  if (busyJob.value) busyJob.value.builtinAiBusy = false
}
</script>

<style scoped>
.ai-status-line {
  margin: 0 0 8px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--text-secondary);
}

.ai-status-line--blocked {
  font-size: 11px;
  color: var(--danger);
}

.ai-status-line--busy {
  font-size: 11px;
  color: var(--warning);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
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
