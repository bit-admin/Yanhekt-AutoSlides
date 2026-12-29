<template>
  <form class="playlist-form" @submit.prevent="start">
    <div class="playlist-form-header">
      <button type="button" class="btn--icon" :title="$t('agent.back')" :aria-label="$t('agent.back')" @click="emit('back')">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="15,18 9,12 15,6"/>
        </svg>
      </button>
      <h3>{{ $t('agent.playlist.title') }}</h3>
    </div>

    <label class="playlist-field">
      <span class="field-label">{{ $t('agent.playlist.subject') }}</span>
      <input v-model="subject" class="text-input" type="text" :maxlength="AGENT_FIELD_MAX" :placeholder="$t('agent.playlist.subjectPlaceholder')" />
    </label>
    <label class="playlist-field">
      <span class="field-label">{{ $t('agent.playlist.year') }}</span>
      <input v-model="year" class="text-input" type="text" :maxlength="AGENT_FIELD_MAX" :placeholder="$t('agent.playlist.yearPlaceholder')" />
    </label>
    <label class="playlist-field">
      <span class="field-label">{{ $t('agent.playlist.notes') }}</span>
      <textarea v-model="notes" class="text-input" rows="3" :maxlength="AGENT_MESSAGE_MAX" :placeholder="$t('agent.playlist.notesPlaceholder')" />
    </label>

    <button type="submit" class="btn btn--primary" :disabled="disabled || starting || !subject.trim()">{{ $t('agent.playlist.start') }}</button>
    <p class="playlist-form-hint">{{ $t(`agent.playlist.hint.${agentStore.agent.value}`) }}</p>
  </form>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { AGENT_FIELD_MAX, AGENT_MESSAGE_MAX } from '@common/agent'
import { agentStore } from '@features/agent/agentStore'

defineProps<{ disabled: boolean }>()
const emit = defineEmits<{ back: [] }>()

const { locale } = useI18n()
const subject = ref('')
const year = ref('')
const notes = ref('')
const starting = ref(false)

const start = async () => {
  if (starting.value || !subject.value.trim()) return
  starting.value = true
  await agentStore.startPlaylist({ subject: subject.value, year: year.value, notes: notes.value }, locale.value)
  starting.value = false
}
</script>

<style scoped>
.playlist-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.playlist-form-header {
  display: flex;
  align-items: center;
  gap: 6px;
}

.playlist-form-header h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.playlist-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.playlist-field textarea {
  font-family: inherit;
  line-height: 1.45;
  resize: vertical;
}

.playlist-form-hint {
  margin: 0;
  font-size: 11px;
  line-height: 1.45;
  color: var(--text-muted);
}
</style>
