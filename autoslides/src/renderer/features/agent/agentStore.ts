// The AI tab's state. The conversation lives in main (`AgentService`), which
// sends it whole after each change, so a window reload shows it again.
import { computed, ref } from 'vue'
import type { AgentKind, AgentRun, AgentStatus, PlaylistAgentRequest } from '@common/agent'
import { createLogger } from '@shared/utils/logger'

const log = createLogger('agent')

const run = ref<AgentRun | null>(null)
const paths = ref<AgentStatus | null>(null)
const picked = ref<AgentKind | null>(null)
/** The user's choice, for this window; before one, Claude Code unless only Codex is installed. */
const agent = computed<AgentKind>(() => picked.value ?? (paths.value && !paths.value.claude && paths.value.codex ? 'codex' : 'claude'))
/** Where the chosen agent is; undefined until looked for, null when it is not installed. */
const agentPath = computed(() => paths.value?.[agent.value])
const checking = ref(false)
let listening = false

const attempt = async <T>(call: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await call()
  } catch (error) {
    log.warn('AI agent call failed:', error)
    return undefined
  }
}

/** Look for the agents; `refresh` looks again after an install. */
const check = async (refresh = false): Promise<void> => {
  if (checking.value) return
  checking.value = true
  paths.value = (await attempt(() => window.electronAPI.agent.getStatus(refresh))) ?? { claude: null, codex: null }
  checking.value = false
}

/** The first time the tab is opened, not at launch: it starts the login shell. */
const open = async (): Promise<void> => {
  if (listening) return
  listening = true
  window.electronAPI.agent.onRun((next) => { run.value = next })
  const [current] = await Promise.all([attempt(() => window.electronAPI.agent.getRun()), check()])
  if (current && !run.value) run.value = current
}

export const agentStore = {
  run,
  agent,
  pick: (kind: AgentKind) => { picked.value = kind },
  agentPath,
  checking,
  open,
  check,
  startPlaylist: (request: PlaylistAgentRequest, locale: string) =>
    attempt(() => window.electronAPI.agent.startPlaylist(agent.value, { ...request }, locale)),
  reply: (text: string) => attempt(() => window.electronAPI.agent.reply(text)),
  stop: () => attempt(() => window.electronAPI.agent.stop()),
  clear: () => attempt(() => window.electronAPI.agent.clear()),
  openTerminal: async () => (await attempt(() => window.electronAPI.agent.openTerminal(agent.value))) === true,
}
