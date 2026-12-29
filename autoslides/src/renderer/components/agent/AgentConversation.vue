<template>
  <div class="conversation">
    <div class="section-header conversation-header">
      <h3>{{ $t('agent.playlist.title') }}</h3>
      <button v-if="running" type="button" class="btn btn--sm" @click="agentStore.stop()">{{ $t('agent.stop') }}</button>
      <button v-else type="button" class="btn btn--sm" @click="agentStore.clear()">{{ $t('agent.close') }}</button>
    </div>

    <div ref="listRef" class="conversation-items custom-scrollbar" @scroll="noteScroll">
      <template v-for="item in run.items" :key="item.id">
        <dl v-if="item.kind === 'user' && item.form" class="message sent-form selectable">
          <div v-for="field in formFields(item.form)" :key="field.label">
            <dt>{{ field.label }}</dt>
            <dd>{{ field.value }}</dd>
          </div>
        </dl>
        <p v-else-if="item.kind === 'user'" class="message message--user selectable">{{ item.text }}</p>
        <p v-else-if="item.kind === 'text'" class="message selectable">{{ item.text }}</p>
        <div v-else class="step" :title="item.command || undefined">
          <span class="step-state">
            <span v-if="item.state === 'running'" class="spinner spinner--sm step-spinner"></span>
            <svg v-else width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <polyline v-if="item.state === 'done'" points="20,6 9,17 4,12"/>
              <path v-else d="M18 6 6 18M6 6l12 12"/>
            </svg>
          </span>
          <span class="step-text">{{ stepText(item) }}</span>
          <span v-if="item.state === 'denied' || item.state === 'failed'" class="step-problem">{{ $t(`agent.${item.state}`) }}</span>
        </div>
      </template>
      <p v-if="running" class="conversation-status" role="status">{{ $t('agent.working') }}</p>
      <p v-else-if="run.status === 'stopped'" class="conversation-status">{{ $t('agent.stopped') }}</p>
      <p v-else-if="run.status === 'failed'" class="conversation-error selectable" role="alert">{{ run.error || $t('agent.runFailed') }}</p>
    </div>

    <button v-if="playlist" type="button" class="btn conversation-open" @click="navigationStore.openPlaylist(playlist.id)">
      {{ $t('agent.openPlaylist', { name: playlist.name }) }}
    </button>

    <form v-if="run.canReply" class="conversation-reply" @submit.prevent="send">
      <textarea
        v-model="message"
        class="reply-text custom-scrollbar"
        rows="2"
        :maxlength="AGENT_MESSAGE_MAX"
        :placeholder="$t('agent.replyPlaceholder')"
        :aria-label="$t('agent.replyPlaceholder')"
        @keydown.enter="sendOnEnter"
      />
      <button type="submit" class="reply-send" :disabled="!message.trim()" :title="$t('agent.send')" :aria-label="$t('agent.send')">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 19V5M5 12l7-7 7 7"/>
        </svg>
      </button>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AGENT_MESSAGE_MAX, type AgentItem, type AgentRun, type PlaylistAgentRequest } from '@common/agent'
import { agentStore } from '@features/agent/agentStore'
import { navigationStore } from '@features/course/navigationStore'
import { playlists } from '@features/course/playlists'

const props = defineProps<{ run: AgentRun }>()
const { t } = useI18n()

const running = computed(() => props.run.status === 'running')
// From the stored list, so a playlist deleted or renamed since is not offered as it was.
const playlist = computed(() => playlists.value.find((p) => p.id === props.run.playlistId) ?? null)

const stepText = (item: Extract<AgentItem, { kind: 'step' }>): string =>
  item.action === 'other' ? item.detail
  : item.action === 'searchEach' ? t('agent.step.searchEach', { keywords: item.keywords ?? 0, terms: item.terms ?? 1 }, item.terms ?? 1)
  : t(`agent.step.${item.action}`, { detail: item.detail })

/** What was filled in, under the form's own labels. */
const formFields = (form: PlaylistAgentRequest) => [
  { label: t('agent.playlist.subject'), value: form.subject },
  { label: t('agent.playlist.yearSent'), value: form.year },
  { label: t('agent.playlist.notesSent'), value: form.notes },
].filter((field) => field.value)

const message = ref('')
const send = () => {
  const text = message.value.trim()
  if (!text) return
  message.value = ''
  void agentStore.reply(text)
}

// Enter sends and Shift+Enter starts a line; the Enter that picks a word in a
// Chinese input method does neither.
const sendOnEnter = (event: KeyboardEvent) => {
  if (event.shiftKey || event.isComposing) return
  event.preventDefault()
  send()
}

// Follow the newest line, unless the user has scrolled up to read.
const listRef = ref<HTMLElement | null>(null)
let following = true
const noteScroll = () => {
  const el = listRef.value
  if (el) following = el.scrollHeight - el.scrollTop - el.clientHeight < 40
}
const follow = () => nextTick(() => {
  const el = listRef.value
  if (el && following) el.scrollTop = el.scrollHeight
})
watch(() => props.run, follow)
onMounted(follow)
</script>

<style scoped>
.conversation {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  height: 100%;
}

.conversation-header {
  flex-shrink: 0;
  margin-bottom: 0;
}

.conversation-items {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.message {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-primary);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.message--user {
  align-self: flex-end;
  max-width: 85%;
  padding: 8px 12px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--bg-surface);
}

.sent-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--bg-surface);
}

.sent-form dt {
  font-size: 11px;
  color: var(--text-muted);
}

.sent-form dd {
  margin: 2px 0 0;
}

.step {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-secondary);
}

.step-state {
  display: inline-flex;
  flex-shrink: 0;
  justify-content: center;
  width: 12px;
}

.step-spinner {
  box-sizing: border-box;
  width: 12px;
  height: 12px;
}

.step-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.step-problem {
  flex-shrink: 0;
  color: var(--text-muted);
}

.conversation-status,
.conversation-error {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-muted);
}

.conversation-error {
  color: var(--danger);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.conversation-open {
  flex-shrink: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The form is the box; the text area inside has no frame of its own. */
.conversation-reply {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  gap: 4px;
  padding: 8px;
  border: 1px solid var(--border-input);
  border-radius: 8px;
  background: var(--bg-input);
  transition: border-color 0.2s;
}

.conversation-reply:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--focus-ring);
}

/* Two lines, growing with the text to about nine, then scrolling. */
.reply-text {
  field-sizing: content;
  box-sizing: border-box;
  width: 100%;
  min-height: 40px;
  max-height: 180px;
  padding: 0 4px;
  border: none;
  outline: none;
  background: none;
  color: var(--text-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
  resize: none;
}

.reply-send {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  align-self: flex-end;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 5px;
  background: var(--accent);
  color: var(--text-on-accent);
  cursor: pointer;
  transition: opacity 0.2s;
}

.reply-send:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.reply-send:disabled {
  opacity: 0.35;
  cursor: default;
}
</style>
