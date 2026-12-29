import { describe, expect, it } from 'vitest';
import { createdPlaylistId, describeCommand, words } from './agentStream';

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

  it('knows the skill when it is read as a file', () => {
    expect(describeCommand('cat /x/.agents/skills/autoslides-cli/SKILL.md')).toEqual({ action: 'skill', detail: '' });
    expect(describeCommand('cat .agents/skills/autoslides-cli/references/commands.md')).toEqual({ action: 'read', detail: '' });
  });
});

describe('words', () => {
  it('splits as a shell does', () => {
    expect(words(`a "b c" 'd "e"' f\\ g h'i'"j" ''`)).toEqual(['a', 'b c', 'd "e"', 'f g', 'hij', '']);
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
