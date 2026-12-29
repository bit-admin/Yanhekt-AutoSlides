// The conversation the AI tab shows, built from what an agent prints. Each
// agent has its own format and so its own reader; what a command does, and
// which playlist it made, is read the same way for all.
import type { AgentItem, AgentStepState, AgentStepText, PlaylistAgentRequest } from '@common/agent';
import { SKILL_NAME } from '../cliInstall/skillBundle';

/** Split a command line into words, as a shell does: quotes may hold spaces, and join what they touch. */
export function words(command: string): string[] {
  const found: string[] = [];
  let word: string | null = null;
  let quote = '';
  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (c === '\\' && quote !== "'" && i + 1 < command.length) word = (word ?? '') + command[++i];
    else if (quote) {
      if (c === quote) quote = '';
      else word += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      word ??= '';
    } else if (/\s/.test(c)) {
      if (word !== null) found.push(word);
      word = null;
    } else word = (word ?? '') + c;
  }
  if (word !== null) found.push(word);
  return found;
}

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
  // Codex reads the skill as a file.
  if (command.includes(`${SKILL_NAME}/`)) return { action: command.includes('SKILL.md') ? 'skill' : 'read', detail: '' };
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

/** The id of the playlist a `create` answered with. Searched for rather than parsed: a long answer arrives cut short. */
export function createdPlaylistId(output: string): string | null {
  if (!/"action":\s*"create"/.test(output) || !/"dry_run":\s*false/.test(output)) return null;
  return /"playlist":\s*\{\s*"id":\s*"([^"]+)"/.exec(output)?.[1] ?? null;
}

export abstract class AgentStream {
  readonly items: AgentItem[] = [];
  sessionId: string | null = null;
  playlistId: string | null = null;
  /** The turn's outcome; null until the agent reports it. */
  result: { ok: boolean; error: string } | null = null;
  private nextId = 1;

  /** Take one line; true when the conversation changed. */
  read(line: string): boolean {
    let data: unknown;
    try {
      data = JSON.parse(line);
    } catch {
      return false;
    }
    return !!data && typeof data === 'object' && this.take(data);
  }

  protected abstract take(data: object): boolean;

  /** What the user sent, which starts a turn. */
  addUser(text: string, form?: PlaylistAgentRequest): void {
    this.result = null;
    this.items.push({ id: this.id(), kind: 'user', text, ...(form ? { form } : {}) });
  }

  /** Steps still open when the agent has gone. */
  close(): void {
    for (const item of this.items) if (item.kind === 'step' && item.state === 'running') item.state = 'failed';
  }

  protected say(text: string | undefined): boolean {
    if (!text?.trim()) return false;
    this.items.push({ id: this.id(), kind: 'text', text: text.trim() });
    return true;
  }

  protected step(id: string, what: AgentStepText, command: string): boolean {
    this.items.push({ id, kind: 'step', ...what, command, state: 'running' });
    return true;
  }

  protected settle(id: string | undefined, state: AgentStepState): boolean {
    const step = this.items.find((item) => item.id === id);
    // Claude Code reports a refusal first as such, then as a failed result.
    if (step?.kind !== 'step' || step.state !== 'running') return false;
    step.state = state;
    return true;
  }

  protected noteOutput(output: string): void {
    this.playlistId = createdPlaylistId(output) ?? this.playlistId;
  }

  private id(): string {
    return `m${this.nextId++}`;
  }
}
