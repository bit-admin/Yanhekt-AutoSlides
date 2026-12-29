import { describe, expect, it } from 'vitest';
import { claudeArgs, codexArgs, codexRules, playlistPrompt } from './playlistTask';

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

describe('codexArgs', () => {
  it('trusts only the agent’s folder, sandboxes, asks nothing, and turns the user’s MCP servers off', () => {
    const args = codexArgs(null, 'zh', '/Users/a b/agent', ['context7', 'my.server']);
    expect(args.slice(0, 2)).toEqual(['exec', '--json']);
    expect(args).toEqual(expect.arrayContaining([
      'projects={"/Users/a b/agent"={trust_level="trusted"}}',
      'sandbox_mode="read-only"',
      'approval_policy="never"',
      'mcp_servers={"context7"={enabled=false},"my.server"={enabled=false}}',
    ]));
    expect(args.find((arg) => arg.startsWith('developer_instructions='))).toMatch(/Simplified Chinese.*Ask first|Ask first.*Simplified Chinese/);
    expect(args.at(-1)).toBe('-');
  });

  it('is told to read the skill, which takes a command there and none in Claude Code', () => {
    expect(codexArgs(null, 'en', '/agent', []).join(' ')).toContain('.agents/skills/autoslides-cli/SKILL.md');
    expect(claudeArgs(null, 'en', 'darwin').join(' ')).not.toContain('.agents/');
  });

  it('continues a session under the same limits', () => {
    const args = codexArgs('t1', 'en', '/agent', []);
    expect(args.slice(0, 2)).toEqual(['exec', 'resume']);
    expect(args.slice(-2)).toEqual(['t1', '-']);
    expect(args).toContain('sandbox_mode="read-only"');
    expect(args.some((arg) => arg.startsWith('mcp_servers'))).toBe(false);
  });
});

describe('codexRules', () => {
  it('allows and forbids the same commands as for Claude Code', () => {
    const rules = codexRules().trim().split('\n');
    expect(rules).toContain('prefix_rule(pattern=["autoslides","playlists","create"], decision="allow")');
    expect(rules).toContain('prefix_rule(pattern=["autoslides","config"], decision="forbidden")');
    // No rule wide enough to cover a command that is not listed.
    expect(rules.filter((rule) => /\["autoslides"(,"playlists")?\]/.test(rule))).toEqual([]);
    expect(rules.filter((rule) => rule.includes('"allow"') && /pins|config|download|extract|tasks|yanhe2/.test(rule))).toEqual([]);
  });
});

describe('playlistPrompt', () => {
  it('leaves out what was not filled in', () => {
    const prompt = playlistPrompt({ subject: '数学', year: '', notes: '' });
    expect(prompt).toContain('Major or topic: 数学');
    expect(prompt).not.toMatch(/Year|Also/);
  });
});
