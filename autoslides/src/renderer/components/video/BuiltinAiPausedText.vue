<template>
  <span class="selectable">{{ $t('advanced.ai.builtinPausedRun') }}<template v-if="notice"> {{ notice }}</template></span>
</template>

<script setup lang="ts">
// One line for where a built-in AI run starts: the built-in AI is paused,
// plus the service's notice in the UI language. The parent decides when to show it
// (builtinAiRunPaused, or a run that was refused with ai_paused).
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { builtinNoticeText } from '@common/aiRequestSettings'
import { builtinAiStatus } from '@shared/services/builtinAiStatus'

const { locale } = useI18n()
const notice = computed(() => builtinNoticeText(builtinAiStatus.value.notice, String(locale.value)))
</script>
