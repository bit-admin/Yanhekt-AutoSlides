// The AI tab: an AI agent the user installed and signed in to themselves,
// started by main without a terminal (`@main/platform/agent`) and shown by the
// renderer as a conversation. Both sides read these shapes.

/** Claude Code, or Codex. */
export type AgentKind = 'claude' | 'codex';

/** What Build a Playlist asks. Free text; only `subject` is required. */
export interface PlaylistAgentRequest {
  subject: string;
  year: string;
  notes: string;
}

export const AGENT_FIELD_MAX = 200;
export const AGENT_MESSAGE_MAX = 2000;

export type AgentStepAction =
  | 'skill' | 'terms' | 'search' | 'searchEach' | 'course' | 'list' | 'check' | 'create' | 'add' | 'remove' | 'move' | 'rename' | 'delete' | 'read' | 'other';

/** One command the agent ran, by what it did. */
export interface AgentStepText {
  action: AgentStepAction;
  /** The search words, course id or playlist name. */
  detail: string;
  /** For `searchEach`: how many keywords, in how many terms. */
  keywords?: number;
  terms?: number;
}

export type AgentStepState = 'running' | 'done' | 'failed' | 'denied';

export type AgentItem =
  /** `form`: the message was a filled-in form, shown as one. */
  | { id: string; kind: 'user'; text: string; form?: PlaylistAgentRequest }
  | { id: string; kind: 'text'; text: string }
  | ({ id: string; kind: 'step'; command: string; state: AgentStepState } & AgentStepText);

/** `failed` carries `error`: the agent's own words, or empty when it said nothing. */
export type AgentRunStatus = 'running' | 'done' | 'stopped' | 'failed';

export interface AgentRun {
  agent: AgentKind;
  status: AgentRunStatus;
  items: AgentItem[];
  /** The playlist the run created, once it has. */
  playlistId: string | null;
  /** Whether a reply can continue the conversation. */
  canReply: boolean;
  error: string;
}

/** Where each agent's command is on this computer; null when it was not found. */
export type AgentStatus = Record<AgentKind, string | null>;

/** Text from the window, trimmed and cut to `max`. */
export const agentText = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

