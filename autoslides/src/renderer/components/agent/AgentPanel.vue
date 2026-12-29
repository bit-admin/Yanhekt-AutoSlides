<template>
  <div class="agent-panel">
    <SignedOutPanel v-if="!isLoggedIn" :title="$t('agent.signedOut')" :hint="$t('agent.signedOutHint')" />
    <AgentConversation v-else-if="agentStore.run.value" :run="agentStore.run.value" />

    <template v-else>
      <div class="mode-toggle" role="group" :aria-label="$t('agent.choose')">
        <button
          v-for="(name, kind) in AGENT_NAMES"
          :key="kind"
          type="button"
          :class="['mode-btn', { active: agent === kind }]"
          :aria-pressed="agent === kind"
          :title="$t(`agent.${kind}Tooltip`)"
          @click="agentStore.pick(kind)"
        >{{ name }}</button>
      </div>

      <div v-if="blocked" class="agent-notice">
        <p class="selectable">{{ blockedText }}</p>
        <div v-if="blocked === 'notInstalled'" class="agent-notice-actions">
          <button type="button" class="btn btn--sm" @click="openInstallPage">{{ $t('agent.installGuide') }}</button>
          <button type="button" class="btn btn--sm" :disabled="agentStore.checking.value" @click="agentStore.check(true)">{{ $t('agent.checkAgain') }}</button>
        </div>
      </div>

      <AgentPlaylistForm v-if="formOpen" :disabled="!ready" @back="formOpen = false" />
      <button v-else type="button" class="agent-card" @click="formOpen = true">
        <PlaylistAddIcon />
        <span>
          <span class="agent-card-title">{{ $t('agent.playlist.title') }}</span>
          <span class="agent-card-text">{{ $t('agent.playlist.description') }}</span>
        </span>
      </button>

      <div v-if="agentStore.agentPath.value" class="agent-footer">
        <button type="button" class="agent-link" :title="$t('agent.terminalTooltip', { agent: AGENT_NAMES[agent] })" @click="openTerminal">{{ $t('agent.terminal') }}</button>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AgentKind } from '@common/agent'
import { agentStore } from '@features/agent/agentStore'
import { useAuth } from '@features/platform/useAuth'
import { configStore } from '@shared/services/configStore'
import { rightPanelStore } from '@shared/services/rightPanelStore'
import SignedOutPanel from '@renderer/components/shell/SignedOutPanel.vue'
import PlaylistAddIcon from '@renderer/components/course/PlaylistAddIcon.vue'
import AgentConversation from './AgentConversation.vue'
import AgentPlaylistForm from './AgentPlaylistForm.vue'

const AGENT_NAMES: Record<AgentKind, string> = { claude: 'Claude Code', codex: 'Codex' }
const INSTALL_URLS: Record<AgentKind, string> = {
  claude: 'https://code.claude.com/docs/en/setup',
  codex: 'https://developers.openai.com/codex/cli',
}

const { t } = useI18n()
const { isLoggedIn } = useAuth()
const formOpen = ref(false)
const agent = agentStore.agent

/** Why nothing can be started, as its message's key. */
const blocked = computed(() => {
  if (agentStore.agentPath.value === null) return 'notInstalled'
  if (configStore.allowCliControl === false) return 'cliOff'
  return null
})
const blockedText = computed(() =>
  blocked.value === 'notInstalled' ? t(`agent.notInstalled.${agent.value}`) : blocked.value ? t(`agent.${blocked.value}`) : '')
const ready = computed(() => !!agentStore.agentPath.value && !blocked.value)

watch(() => rightPanelStore.currentTab === 'ai', (shown) => {
  if (shown) void agentStore.open()
}, { immediate: true })

// Back from a conversation lands on the list, not on the form that began it.
watch(agentStore.run, (run) => {
  if (run) formOpen.value = false
})

const openInstallPage = () => window.electronAPI.shell.openExternal(INSTALL_URLS[agent.value])

const openTerminal = async () => {
  if (await agentStore.openTerminal()) return
  await window.electronAPI.dialog.showMessageBox({ type: 'error', message: t('agent.terminalFailed') })
}
</script>

<style scoped>
.agent-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
  box-sizing: border-box;
  height: 100%;
  padding: 16px;
}

.mode-toggle {
  flex-shrink: 0;
}

.agent-notice {
  padding: 12px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--bg-surface);
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.agent-notice p {
  margin: 0;
  white-space: pre-line;
}

.agent-notice-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}

.agent-card {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--bg-surface);
  color: var(--text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.agent-card:hover {
  border-color: var(--border-strong);
  box-shadow: 0 1px 3px var(--shadow-sm);
}

.agent-card > :first-child {
  flex-shrink: 0;
  margin-top: 1px;
}

.agent-card-title,
.agent-card-text {
  display: block;
}

.agent-card-title {
  font-size: 13px;
  font-weight: 500;
}

.agent-card-text {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-secondary);
}

.agent-footer {
  margin-top: auto;
  text-align: center;
}

.agent-link {
  padding: 4px;
  border: none;
  background: none;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
}

.agent-link:hover {
  color: var(--text-primary);
  text-decoration: underline;
}
</style>
