import { describe, expect, it } from 'vitest';
import { ClaudeStream, createdPlaylistId, describeCommand } from './claudeStream';

const line = (value: unknown): string => JSON.stringify(value);
const call = (id: string, command: string) =>
  line({ type: 'assistant', session_id: 's1', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
const answer = (id: string, content: unknown, is_error = false) =>
  line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } });

describe('describeCommand', () => {
  it('says what each allowed command does', () => {
    expect(describeCommand('autoslides terms --json')).toEqual({ action: 'terms', detail: '' });
    expect(describeCommand('autoslides search "线性 代数" --term 2026-2027-1 --json')).toEqual({ action: 'search', detail: '线性 代数' });
    expect(describeCommand('autoslides search --each 代数 "线性 代数" --term 2026-2027-1 --term=2025-2026-2 --limit 60 --json'))
      .toEqual({ action: 'searchEach', detail: '代数, 线性 代数', keywords: 2, terms: 2 });
    expect(describeCommand('autoslides search 代数 几何 --each --json')).toMatchObject({ keywords: 2, terms: 1 });
    expect(describeCommand('autoslides course 70101 --json')).toEqual({ action: 'course', detail: '70101' });
    expect(describeCommand('autoslides playlists --json')).toEqual({ action: 'list', detail: '' });
    expect(describeCommand("autoslides playlists create '数学专业' 70101 --dry-run --json")).toEqual({ action: 'check', detail: '数学专业' });
    expect(describeCommand('autoslides playlists create 数学专业 70101 --json')).toEqual({ action: 'create', detail: '数学专业' });
    expect(describeCommand('autoslides playlists add ab12 70101 --json')).toEqual({ action: 'add', detail: '' });
    for (const action of ['remove', 'move', 'rename', 'delete']) {
      expect(describeCommand(`autoslides playlists ${action} ab12 --json`)).toEqual({ action, detail: '' });
    }
  });

  it('shows anything else as it was written', () => {
    expect(describeCommand('ls -la')).toEqual({ action: 'other', detail: 'ls -la' });
    expect(describeCommand('autoslides config --json')).toEqual({ action: 'other', detail: 'autoslides config --json' });
  });
});

describe('createdPlaylistId', () => {
  const output = (dry: boolean, id: string | null) =>
    JSON.stringify({ ok: true, data: { action: 'create', dry_run: dry, playlist: { id, name: 'X', courses: [] } } });

  it('reads a created playlist, also from an answer cut short', () => {
    expect(createdPlaylistId(output(false, 'ab12'))).toBe('ab12');
    expect(createdPlaylistId(`${output(false, 'ab12').slice(0, -12)}`)).toBe('ab12');
  });

  it('ignores a dry run and other commands', () => {
    expect(createdPlaylistId(output(true, null))).toBeNull();
    expect(createdPlaylistId(output(false, 'ab12').replace('"create"', '"add"'))).toBeNull();
  });
});

describe('ClaudeStream', () => {
  it('builds the conversation, and settles each step by its answer', () => {
    const stream = new ClaudeStream();
    stream.addUser('Mathematics');
    expect(stream.read(line({ type: 'assistant', session_id: 's1', message: { content: [{ type: 'thinking', thinking: '…' }] } }))).toBe(false);
    stream.read(line({ type: 'assistant', session_id: 's1', message: { content: [{ type: 'text', text: 'Searching.\n' }] } }));
    stream.read(call('t1', 'autoslides search 代数 --json'));
    expect(stream.items.at(-1)).toMatchObject({ kind: 'step', action: 'search', state: 'running' });
    stream.read(answer('t1', '{"ok":true}'));
    stream.read(call('t2', 'autoslides playlists create 数学 70101 --json'));
    stream.read(answer('t2', [{ type: 'text', text: '{"ok":true,"data":{"action":"create","dry_run":false,"playlist":{"id":"ab12"}}}' }]));
    stream.read(line({ type: 'result', is_error: false, result: 'Done.' }));

    expect(stream.items.map((item) => (item.kind === 'step' ? item.state : item.text))).toEqual(['Mathematics', 'Searching.', 'done', 'done']);
    expect(stream).toMatchObject({ sessionId: 's1', playlistId: 'ab12', result: { ok: true, error: '' } });
  });

  it('tells a refused command from a failed one', () => {
    const stream = new ClaudeStream();
    stream.read(call('t1', 'autoslides config --json'));
    stream.read(line({ type: 'system', subtype: 'permission_denied', tool_use_id: 't1' }));
    stream.read(answer('t1', 'Permission denied', true));
    stream.read(call('t2', 'autoslides search x --json'));
    stream.read(answer('t2', '{"ok":false}', true));
    expect(stream.items.map((item) => item.kind === 'step' && item.state)).toEqual(['denied', 'failed']);
  });

  it('keeps the words of a run that ended in an error, and skips what it does not know', () => {
    const stream = new ClaudeStream();
    for (const junk of ['not json', 'null', '{}', line({ type: 'new_kind' }), line({ type: 'assistant', message: 'x' })]) {
      expect(stream.read(junk)).toBe(false);
    }
    expect(stream.read(line({ type: 'assistant', parent_tool_use_id: 'a', message: { content: [{ type: 'text', text: 'helper' }] } }))).toBe(false);
    stream.read(line({ type: 'result', subtype: 'success', is_error: true, result: 'Please run /login' }));
    expect(stream.items).toEqual([]);
    expect(stream.result).toEqual({ ok: false, error: 'Please run /login' });
  });
});
