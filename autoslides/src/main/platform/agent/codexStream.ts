// Reads what `codex exec --json` prints, one JSON object per line, into the
// conversation the AI tab shows. Kinds it does not know are skipped. A command
// its rules forbid is not printed at all, so it has no line here.
import { AgentStream, describeCommand, words } from './agentStream';

interface Line {
  type?: string;
  thread_id?: string;
  message?: unknown;
  error?: { message?: unknown };
  item?: {
    id?: string;
    type?: string;
    text?: string;
    command?: string;
    aggregated_output?: string;
    status?: string;
  };
}

/** The command inside the shell Codex starts it with: `/bin/zsh -c '…'`. */
export function unwrapShell(command: string): string {
  // The program is taken as written: a Windows path is full of backslashes.
  const [, program, args] = /^("[^"]*"|'[^']*'|\S+)\s+(.+)$/s.exec(command) ?? [];
  if (!program || !/(?:^|[\\/"'])(?:sh|bash|zsh|dash|powershell|pwsh)(?:\.exe)?["']?$/i.test(program)) return command;
  const rest = words(args);
  const flag = rest.findIndex((word) => /^-(?:l?c|command)$/i.test(word));
  return (flag >= 0 && rest[flag + 1]) || command;
}

export class CodexStream extends AgentStream {
  private turn = 0;
  private lastError = '';

  protected take(data: Line): boolean {
    switch (data.type) {
      case 'thread.started':
        if (typeof data.thread_id === 'string') this.sessionId = data.thread_id;
        // Printed at the start of every turn, and item ids begin again with it.
        this.turn++;
        this.lastError = '';
        return false;
      case 'turn.completed':
        this.result = { ok: true, error: '' };
        return true;
      // Also printed while it reconnects, so not the end by itself.
      case 'error':
        if (typeof data.message === 'string') this.lastError = data.message;
        return false;
      case 'turn.failed':
        this.result = { ok: false, error: typeof data.error?.message === 'string' ? data.error.message : this.lastError };
        return true;
      case 'item.started':
      case 'item.completed':
        return this.item(data.item ?? {}, data.type === 'item.completed');
      default:
        return false;
    }
  }

  private item({ id, type, text, command, aggregated_output, status }: NonNullable<Line['item']>, completed: boolean): boolean {
    if (type === 'agent_message') return completed && this.say(text);
    if (type !== 'command_execution' || !id || !command) return false;
    const key = `t${this.turn}-${id}`;
    if (!this.items.some((item) => item.id === key)) {
      const inner = unwrapShell(command);
      this.step(key, describeCommand(inner), inner);
    }
    if (!completed) return true;
    if (status === 'completed') this.noteOutput(aggregated_output ?? '');
    this.settle(key, status === 'completed' ? 'done' : status === 'declined' ? 'denied' : 'failed');
    return true;
  }
}
