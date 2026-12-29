// Reads what `claude -p --output-format stream-json` prints, one JSON object
// per line, into the conversation the AI tab shows. Kinds it does not know are
// skipped: Claude Code adds new ones.
import type { AgentItem, AgentStepState, AgentStepText, PlaylistAgentRequest } from '@common/agent';

interface Block {
  type?: string;
  id?: string;
  text?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

interface Line {
  type?: string;
  subtype?: string;
  session_id?: string;
  parent_tool_use_id?: string | null;
  tool_use_id?: string;
  message?: { content?: unknown } | string;
  is_error?: boolean;
  result?: unknown;
  errors?: unknown;
}

/** Split a command line into words, keeping quoted ones whole. */
const words = (command: string): string[] =>
  [...command.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);

/** `search --each`: its keywords are the words that are neither options nor their values. */
function describeEach(args: string[]): AgentStepText {
  const keywords: string[] = [];
  let terms = 0;
  for (let i = 0; i < args.length; i++) {
    const [name, inline] = args[i].split('=', 2);
    if (name === '--term' || name === '--limit') {
      const value = inline ?? args[++i] ?? '';
      if (name === '--term') terms += value.split(',').filter(Boolean).length;
    } else if (!name.startsWith('-')) {
      keywords.push(args[i]);
    }
  }
  return { action: 'searchEach', detail: keywords.join(', '), keywords: keywords.length, terms: terms || 1 };
}

/** What a command does, for its one line in the conversation. */
export function describeCommand(command: string): AgentStepText {
  const [program, verb, ...rest] = words(command);
  if (program !== 'autoslides') return { action: 'other', detail: command };
  const named = rest.filter((word) => !word.startsWith('-'));
  switch (verb) {
    case 'terms': return { action: 'terms', detail: '' };
    case 'search':
      return rest.includes('--each') ? describeEach(rest) : { action: 'search', detail: rest[0]?.startsWith('-') ? '' : rest[0] ?? '' };
    case 'course': return { action: 'course', detail: named[0] ?? '' };
    case 'mine': return { action: 'list', detail: '' };
    case 'playlists': {
      const [sub, name = ''] = named;
      if (sub === 'create' || sub === 'add') return { action: rest.includes('--dry-run') ? 'check' : sub, detail: sub === 'create' ? name : '' };
      if (sub === 'remove' || sub === 'move' || sub === 'rename' || sub === 'delete') return { action: sub, detail: '' };
      return { action: 'list', detail: '' };
    }
    default: return { action: 'other', detail: command };
  }
}

const textOf = (content: unknown): string =>
  typeof content === 'string' ? content
  : Array.isArray(content) ? content.map((part: Block) => (typeof part?.text === 'string' ? part.text : '')).join('\n')
  : '';

/** The id of the playlist a `create` answered with. Searched for rather than parsed: a long answer arrives cut short. */
export function createdPlaylistId(output: string): string | null {
  if (!/"action":\s*"create"/.test(output) || !/"dry_run":\s*false/.test(output)) return null;
  return /"playlist":\s*\{\s*"id":\s*"([^"]+)"/.exec(output)?.[1] ?? null;
}

export class ClaudeStream {
  readonly items: AgentItem[] = [];
  sessionId: string | null = null;
  playlistId: string | null = null;
  /** The turn's outcome; null until the agent reports it. */
  result: { ok: boolean; error: string } | null = null;
  private nextId = 1;

  addUser(text: string, form?: PlaylistAgentRequest): void {
    this.result = null;
    this.items.push({ id: this.id(), kind: 'user', text, ...(form ? { form } : {}) });
  }

  /** Take one line; true when the conversation changed. */
  read(line: string): boolean {
    let data: Line;
    try {
      data = JSON.parse(line);
    } catch {
      return false;
    }
    if (!data || typeof data !== 'object') return false;
    if (typeof data.session_id === 'string') this.sessionId = data.session_id;
    // A helper agent's own steps are not part of this conversation.
    if (data.parent_tool_use_id) return false;

    if (data.type === 'system' && data.subtype === 'permission_denied') return this.settle(data.tool_use_id, 'denied');
    if (data.type === 'result') {
      const errors = Array.isArray(data.errors) ? data.errors.filter((e) => typeof e === 'string').join('\n') : '';
      const said = typeof data.result === 'string' ? data.result : errors;
      this.result = data.is_error ? { ok: false, error: said } : { ok: true, error: '' };
      return true;
    }
    if (data.type !== 'assistant' && data.type !== 'user') return false;
    const content = typeof data.message === 'object' ? data.message?.content : null;
    if (!Array.isArray(content)) return false;
    let changed = false;
    for (const block of content as Block[]) {
      changed = (data.type === 'assistant' ? this.said(block) : this.answered(block)) || changed;
    }
    return changed;
  }

  /** Steps still open when the agent has gone. */
  close(): void {
    for (const item of this.items) if (item.kind === 'step' && item.state === 'running') item.state = 'failed';
  }

  private said(block: Block): boolean {
    if (block.type === 'text' && block.text?.trim()) {
      this.items.push({ id: this.id(), kind: 'text', text: block.text.trim() });
      return true;
    }
    if (block.type !== 'tool_use' || !block.id) return false;
    const command = typeof block.input?.command === 'string' ? block.input.command : '';
    const what: AgentStepText =
      block.name === 'Skill' ? { action: 'skill', detail: '' }
      : command ? describeCommand(command)
      : { action: 'read', detail: '' };
    this.items.push({ id: block.id, kind: 'step', ...what, command, state: 'running' });
    return true;
  }

  private answered(block: Block): boolean {
    if (block.type !== 'tool_result') return false;
    if (!block.is_error) this.playlistId = createdPlaylistId(textOf(block.content)) ?? this.playlistId;
    return this.settle(block.tool_use_id, block.is_error ? 'failed' : 'done');
  }

  private settle(id: string | undefined, state: AgentStepState): boolean {
    const step = this.items.find((item) => item.id === id);
    // A refusal is reported first as such, then as a failed result.
    if (step?.kind !== 'step' || step.state !== 'running') return false;
    step.state = state;
    return true;
  }

  private id(): string {
    return `m${this.nextId++}`;
  }
}
