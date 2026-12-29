// Reads what `claude -p --output-format stream-json` prints, one JSON object
// per line, into the conversation the AI tab shows. Kinds it does not know are
// skipped: Claude Code adds new ones.
import type { AgentStepText } from '@common/agent';
import { AgentStream, describeCommand } from './agentStream';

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

const textOf = (content: unknown): string =>
  typeof content === 'string' ? content
  : Array.isArray(content) ? content.map((part: Block) => (typeof part?.text === 'string' ? part.text : '')).join('\n')
  : '';

export class ClaudeStream extends AgentStream {
  protected take(data: Line): boolean {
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

  private said(block: Block): boolean {
    if (block.type === 'text') return this.say(block.text);
    if (block.type !== 'tool_use' || !block.id) return false;
    const command = typeof block.input?.command === 'string' ? block.input.command : '';
    const what: AgentStepText =
      block.name === 'Skill' ? { action: 'skill', detail: '' }
      : command ? describeCommand(command)
      : { action: 'read', detail: '' };
    return this.step(block.id, what, command);
  }

  private answered(block: Block): boolean {
    if (block.type !== 'tool_result') return false;
    if (!block.is_error) this.noteOutput(textOf(block.content));
    return this.settle(block.tool_use_id, block.is_error ? 'failed' : 'done');
  }
}
