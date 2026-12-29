import { describe, expect, it } from 'vitest';
import { ClaudeStream } from './claudeStream';

const line = (value: unknown): string => JSON.stringify(value);
const call = (id: string, command: string) =>
  line({ type: 'assistant', session_id: 's1', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
const answer = (id: string, content: unknown, is_error = false) =>
  line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } });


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
