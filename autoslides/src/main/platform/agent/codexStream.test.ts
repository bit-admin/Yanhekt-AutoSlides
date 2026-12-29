import { describe, expect, it } from 'vitest';
import { CodexStream, unwrapShell } from './codexStream';

const line = (value: unknown): string => JSON.stringify(value);
const started = line({ type: 'thread.started', thread_id: 't1' });
const run = (id: string, command: string, status = 'in_progress', aggregated_output = '') =>
  line({ type: status === 'in_progress' ? 'item.started' : 'item.completed', item: { id, type: 'command_execution', command, status, aggregated_output } });

describe('unwrapShell', () => {
  it('takes the command out of the shell that runs it', () => {
    expect(unwrapShell("/bin/zsh -c 'autoslides terms --json'")).toBe('autoslides terms --json');
    expect(unwrapShell(`/bin/bash -lc "autoslides search '线性 代数' --json"`)).toBe("autoslides search '线性 代数' --json");
    expect(unwrapShell(String.raw`"C:\Program Files\PowerShell\7\pwsh.exe" -NoProfile -Command 'autoslides terms --json'`)).toBe('autoslides terms --json');
  });

  it('leaves anything else alone', () => {
    expect(unwrapShell('autoslides terms --json')).toBe('autoslides terms --json');
    expect(unwrapShell('/bin/zsh script.sh')).toBe('/bin/zsh script.sh');
  });
});

describe('CodexStream', () => {
  it('shows messages and commands, and finds the playlist', () => {
    const stream = new CodexStream();
    stream.addUser('数学');
    stream.read(started);
    expect(stream.sessionId).toBe('t1');
    for (const hidden of [
      line({ type: 'item.completed', item: { id: 'item_0', type: 'error', message: 'a warning' } }),
      line({ type: 'item.completed', item: { id: 'item_1', type: 'reasoning', text: 'hm' } }),
      'not json',
    ]) expect(stream.read(hidden)).toBe(false);
    stream.read(line({ type: 'item.completed', item: { id: 'item_2', type: 'agent_message', text: 'Searching' } }));
    stream.read(run('item_3', "/bin/zsh -c 'autoslides search 代数 --json'"));
    expect(stream.items.at(-1)).toMatchObject({ kind: 'step', action: 'search', detail: '代数', state: 'running', command: 'autoslides search 代数 --json' });
    stream.read(run('item_3', "/bin/zsh -c 'autoslides search 代数 --json'", 'completed'));
    expect(stream.items.at(-1)).toMatchObject({ state: 'done' });
    stream.read(run('item_4', "/bin/zsh -c 'autoslides playlists create 数学 70101 --json'", 'completed',
      '{"ok": true, "data": {"action": "create", "dry_run": false, "playlist": {"id": "ab12"}}}'));
    expect(stream.playlistId).toBe('ab12');
    stream.read(run('item_5', "/bin/zsh -c 'touch x'", 'failed'));
    expect(stream.items.at(-1)).toMatchObject({ action: 'other', detail: 'touch x', state: 'failed' });
    expect(stream.result).toBeNull();
    stream.read(line({ type: 'turn.completed', usage: {} }));
    expect(stream.result).toEqual({ ok: true, error: '' });
  });

  it('keeps the turns apart, whose item ids begin again', () => {
    const stream = new CodexStream();
    for (const state of ['completed', 'failed']) {
      stream.addUser('go');
      stream.read(started);
      stream.read(run('item_1', "/bin/zsh -c 'autoslides terms --json'"));
      stream.read(run('item_1', "/bin/zsh -c 'autoslides terms --json'", state));
    }
    const steps = stream.items.filter((item) => item.kind === 'step');
    expect(steps.map((step) => step.state)).toEqual(['done', 'failed']);
    expect(new Set(stream.items.map((item) => item.id)).size).toBe(4);
  });

  it('gives the reason a turn failed, not a reconnection on the way', () => {
    const stream = new CodexStream();
    stream.read(started);
    stream.read(line({ type: 'error', message: 'Reconnecting... 1/5' }));
    expect(stream.result).toBeNull();
    stream.read(line({ type: 'turn.failed', error: { message: 'no sign-in' } }));
    expect(stream.result).toEqual({ ok: false, error: 'no sign-in' });
  });
});
