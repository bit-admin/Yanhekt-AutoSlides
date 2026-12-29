// The service against a stand-in `claude`: a script that notes its arguments
// and prints events as Claude Code does.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentRun } from '@common/agent';

vi.mock('electron', () => ({ shell: { openPath: vi.fn(async () => '') } }));
vi.mock('@main/infra/logger', () => ({
  createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { AgentService } from './agentService';

const FAKE = `#!/bin/sh
here=$(dirname "$0")
cat > "$here/prompt.txt"
printf '%s\\n' "$@" > "$here/args.txt"
pwd > "$here/cwd.txt"
echo '{"type":"system","subtype":"init","session_id":"s1"}'
if [ -f "$here/hang" ]; then exec sleep 30; fi
if [ -f "$here/fail" ]; then echo 'no network' >&2; exit 1; fi
echo '{"type":"assistant","session_id":"s1","message":{"content":[{"type":"text","text":"Hello"}]}}'
echo '{"type":"result","is_error":false,"result":"Hello","session_id":"s1"}'
`;

const FAKE_CODEX = `#!/bin/sh
here=$(dirname "$0")
case "$*" in *'mcp list --json') echo '[{"name":"docs","enabled":true},{"name":"off","enabled":false}]'; exit;; esac
cat > "$here/prompt.txt"
printf '%s\\n' "$@" > "$here/args.txt"
echo 'a warning' >&2
echo '{"type":"thread.started","thread_id":"t1"}'
if [ -f "$here/fail" ]; then echo '{"type":"turn.failed","error":{"message":"signed out"}}'; exit 1; fi
echo '{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"Hello"}}'
echo '{"type":"turn.completed"}'
`;

describe.skipIf(process.platform === 'win32')('AgentService', () => {
  let root: string;
  let runs: (AgentRun | null)[];
  let service: AgentService;
  let signedIn: boolean;
  const file = (name: string): string => path.join(root, 'bin', name);
  const read = (name: string): string => fs.readFileSync(file(name), 'utf8');
  const until = (status: AgentRun['status']) => vi.waitFor(() => expect(service.getRun()?.status).toBe(status), { timeout: 8000 });
  const request = { subject: '数学 "; rm -rf x', year: '', notes: '' };

  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-test-')));
    fs.mkdirSync(path.join(root, 'bin'));
    fs.mkdirSync(path.join(root, 'skill'));
    fs.writeFileSync(path.join(root, 'skill', 'SKILL.md'), 'skill');
    fs.writeFileSync(file('claude'), FAKE, { mode: 0o755 });
    fs.writeFileSync(file('codex'), FAKE_CODEX, { mode: 0o755 });
    vi.stubEnv('SHELL', '');
    vi.stubEnv('PATH', `${path.join(root, 'bin')}:/usr/bin:/bin`);
    runs = [];
    signedIn = true;
    service = new AgentService({
      dir: path.join(root, 'agent dir'),
      source: () => ({ exePath: '/Apps/AutoSlides', leadingArgs: ['/dev app'], skillDir: path.join(root, 'skill') }),
      signedIn: () => signedIn,
      onRun: (run) => runs.push(run && JSON.parse(JSON.stringify(run))),
    });
  });

  afterEach(() => {
    service.dispose();
    vi.unstubAllEnvs();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('runs a turn in its own folder, with the prompt on stdin, and continues it on a reply', async () => {
    await service.startPlaylist('claude', request, 'en');
    await until('done');
    expect(service.getRun()).toMatchObject({ canReply: true, error: '', items: [{ kind: 'user', form: request }, { kind: 'text', text: 'Hello' }] });
    expect(read('prompt.txt')).toContain(request.subject);
    expect(read('args.txt')).not.toContain('rm -rf');
    expect(read('cwd.txt').trim()).toBe(path.join(root, 'agent dir'));
    expect(fs.readFileSync(path.join(root, 'agent dir/.claude/skills/autoslides-cli/SKILL.md'), 'utf8')).toBe('skill');
    expect(fs.readFileSync(path.join(root, 'agent dir/bin/autoslides'), 'utf8')).toContain(`exec "$APP" '/dev app' --cli=autoslides -- "$@"`);

    await service.reply('shorter');
    await until('done');
    expect(read('prompt.txt')).toBe('shorter');
    expect(read('args.txt')).toMatch(/--resume\ns1/);
    expect(service.getRun()?.items).toHaveLength(4);
  });

  it('runs Codex with the user’s MCP servers off, and continues with it on a reply', async () => {
    await service.startPlaylist('codex', request, 'en');
    await until('done');
    expect(service.getRun()).toMatchObject({ agent: 'codex', canReply: true, items: [{ kind: 'user' }, { kind: 'text', text: 'Hello' }] });
    expect(read('prompt.txt')).toContain(request.subject);
    expect(read('args.txt')).not.toContain('rm -rf');
    expect(read('args.txt')).toContain('mcp_servers={"docs"={enabled=false}}');
    const folder = path.join(root, 'agent dir');
    expect(fs.readFileSync(path.join(folder, '.agents/skills/autoslides-cli/SKILL.md'), 'utf8')).toBe('skill');
    expect(fs.readFileSync(path.join(folder, '.codex/rules/autoslides.rules'), 'utf8')).toContain('"forbidden"');
    expect(fs.existsSync(path.join(folder, '.codex/config.toml'))).toBe(true);

    fs.writeFileSync(file('fail'), '');
    await service.reply('shorter');
    await until('failed');
    expect(read('args.txt')).toMatch(/^exec\nresume\n[^]*\nt1\n-\n$/);
    expect(service.getRun()?.error).toBe('signed out');
  });

  it('starts nothing while signed out, neither a run nor a reply', async () => {
    signedIn = false;
    await service.startPlaylist('claude', request, 'en');
    expect(service.getRun()).toBeNull();
    signedIn = true;
    await service.startPlaylist('claude', request, 'en');
    await until('done');
    signedIn = false;
    await service.reply('more');
    expect(service.getRun()?.items).toHaveLength(2);
  });

  it('says what the agent said when it fails', async () => {
    fs.writeFileSync(file('fail'), '');
    await service.startPlaylist('claude', request, 'en');
    await until('failed');
    expect(service.getRun()?.error).toBe('no network');
  });

  it('stops, ignores what comes after, and forgets the conversation on clear', async () => {
    fs.writeFileSync(file('hang'), '');
    await service.startPlaylist('claude', request, 'en');
    await vi.waitFor(() => expect(fs.existsSync(file('cwd.txt'))).toBe(true));
    // One conversation at a time.
    await service.startPlaylist('claude', { ...request, subject: 'other' }, 'en');
    expect(service.getRun()?.items).toHaveLength(1);
    service.stop();
    expect(service.getRun()).toMatchObject({ status: 'stopped', error: '' });
    service.clear();
    expect(service.getRun()).toBeNull();
    expect(runs.at(-1)).toBeNull();
  });
});
