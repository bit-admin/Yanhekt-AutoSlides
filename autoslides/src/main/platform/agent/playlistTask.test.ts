import { describe, expect, it } from 'vitest';
import { claudeArgs, playlistPrompt } from './playlistTask';

const after = (args: string[], flag: string): string[] => {
  const rest = args.slice(args.indexOf(flag) + 1);
  const end = rest.findIndex((arg) => arg.startsWith('--'));
  return end < 0 ? rest : rest.slice(0, end);
};

describe('claudeArgs', () => {
  const args = claudeArgs(null, 'zh', 'darwin');

  it('answers no permission question, and lets nothing download, unpin or change a setting', () => {
    expect(after(args, '--permission-mode')).toEqual(['dontAsk']);
    const allowed = after(args, '--allowedTools');
    expect(allowed).toContain('Bash(autoslides playlists create *)');
    expect(allowed.filter((rule) => /pins|config|download|extract|tasks|yanhe2/.test(rule))).toEqual([]);
    // No rule wide enough to cover a command that is not listed.
    expect(allowed.filter((rule) => /^\w+(\(\*\))?$|autoslides \*|playlists \*/.test(rule))).toEqual([]);
    expect(after(args, '--disallowedTools')).toContain('Bash(autoslides config *)');
  });

  it('may take courses out and delete a playlist, but is told to ask first', () => {
    expect(after(args, '--allowedTools')).toEqual(expect.arrayContaining(['Bash(autoslides playlists remove *)', 'Bash(autoslides playlists delete *)']));
    expect(after(args, '--append-system-prompt')[0]).toMatch(/Ask first before you take a course out of a playlist or delete a playlist/);
  });

  it('writes in the app’s language, and continues a session when there is one', () => {
    expect(after(args, '--append-system-prompt')[0]).toContain('Simplified Chinese');
    expect(args).not.toContain('--resume');
    expect(after(claudeArgs('s1', 'en', 'darwin'), '--resume')).toEqual(['s1']);
  });

  it('covers PowerShell on Windows', () => {
    const windows = claudeArgs(null, 'en', 'win32');
    expect(after(windows, '--allowedTools')).toContain('PowerShell(autoslides search *)');
    expect(after(windows, '--disallowedTools')).toContain('PowerShell(autoslides config *)');
  });
});

describe('playlistPrompt', () => {
  it('leaves out what was not filled in', () => {
    const prompt = playlistPrompt({ subject: '数学', year: '', notes: '' });
    expect(prompt).toContain('Major or topic: 数学');
    expect(prompt).not.toMatch(/Year|Also/);
  });
});
