// Runs the user's own Claude Code or Codex for the AI tab, one conversation at a time.
//
// Each turn is one `claude -p` or `codex exec` process: the prompt on stdin,
// events on stdout (`claudeStream.ts`, `codexStream.ts`). A reply starts
// another that resumes the session. The
// program is the user's, unmodified, with their own sign-in and settings; the
// app never sees a credential. The conversation is kept here, so it survives a
// window reload, and is gone when the app quits.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import readline from 'node:readline';
import { shell } from 'electron';
import type { AgentKind, AgentRun, AgentRunStatus, AgentStatus, PlaylistAgentRequest } from '@common/agent';
import { createLogger } from '@main/infra/logger';
import { prepareWorkspace, workspaceBinDir, writeTerminalScript, type WorkspaceSource } from './agentWorkspace';
import type { AgentStream } from './agentStream';
import { ClaudeStream } from './claudeStream';
import { CodexStream } from './codexStream';
import { claudeArgs, codexArgs, codexMcpListArgs, playlistPrompt } from './playlistTask';
import { agentEnv, findProgram, readShellEnv, type Env } from './shellEnv';

const log = createLogger('Agent');

/** After asking the agent to stop, how long until it is made to. */
const STOP_GRACE_MS = 3000;
const STDERR_KEPT = 2000;
const MCP_LIST_TIMEOUT_MS = 10_000;

interface Conversation {
  agent: AgentKind;
  stream: AgentStream;
  status: AgentRunStatus;
  error: string;
  locale: string;
  child: ChildProcess | null;
}

export interface AgentServiceDeps {
  /** The agent's folder. */
  dir: string;
  source: () => WorkspaceSource;
  /** Every command an action needs asks for the app's sign-in, so without one nothing starts. */
  signedIn: () => boolean;
  /** Called with the conversation after each change. */
  onRun: (run: AgentRun | null) => void;
}

export class AgentService {
  private env: Promise<Env> | null = null;
  private conversation: Conversation | null = null;

  constructor(private readonly deps: AgentServiceDeps) {}

  /** `refresh` asks the shell again, after an install. */
  async getStatus(refresh = false): Promise<AgentStatus> {
    if (refresh) this.env = null;
    const env = await this.getEnv();
    return { claude: findProgram('claude', env), codex: findProgram('codex', env) };
  }

  getRun(): AgentRun | null {
    const c = this.conversation;
    if (!c) return null;
    return {
      agent: c.agent,
      status: c.status,
      items: c.stream.items,
      playlistId: c.stream.playlistId,
      canReply: c.status !== 'running' && c.stream.sessionId !== null,
      error: c.error,
    };
  }

  /** Start building a playlist. Ignored while a conversation is running. */
  async startPlaylist(agent: AgentKind, request: PlaylistAgentRequest, locale: string): Promise<void> {
    if (this.conversation?.status === 'running' || !request.subject || !this.deps.signedIn()) return;
    const stream = agent === 'codex' ? new CodexStream() : new ClaudeStream();
    stream.addUser([request.subject, request.year, request.notes].filter(Boolean).join('\n'), request);
    this.conversation = { agent, stream, status: 'running', error: '', locale, child: null };
    await this.turn(this.conversation, playlistPrompt(request));
  }

  async reply(text: string): Promise<void> {
    const c = this.conversation;
    if (!c || c.status === 'running' || !c.stream.sessionId || !text || !this.deps.signedIn()) return;
    c.stream.addUser(text);
    c.status = 'running';
    c.error = '';
    await this.turn(c, text);
  }

  stop(): void {
    const c = this.conversation;
    if (c?.status !== 'running') return;
    const { child } = c;
    this.finish(c, 'stopped');
    if (child) this.end(child);
  }

  /** Forget the conversation, stopping it first. */
  clear(): void {
    this.stop();
    this.conversation = null;
    this.deps.onRun(null);
  }

  /** The app is quitting: nothing may outlive it. */
  dispose(): void {
    this.conversation?.child?.kill('SIGTERM');
  }

  /** Open the agent in the system's terminal, in its folder. */
  async openTerminal(kind: AgentKind): Promise<boolean> {
    try {
      const env = await this.getEnv();
      const agent = findProgram(kind, env);
      if (!agent) return false;
      prepareWorkspace(this.deps.dir, this.deps.source());
      const script = writeTerminalScript(this.deps.dir, agent);
      if (process.platform !== 'linux') return (await shell.openPath(script)) === '';
      // Linux has no one way to open a terminal: take the first one installed.
      for (const [name, flag] of [['x-terminal-emulator', '-e'], ['gnome-terminal', '--'], ['konsole', '-e'], ['xterm', '-e']]) {
        const terminal = findProgram(name, env);
        if (!terminal) continue;
        const child = spawn(terminal, [flag, script], { detached: true, stdio: 'ignore', env: env as NodeJS.ProcessEnv });
        child.on('error', (error) => log.warn('Failed to open a terminal:', error.message));
        child.unref();
        return true;
      }
      return false;
    } catch (error) {
      log.error('Failed to open the agent in a terminal:', error);
      return false;
    }
  }

  private getEnv(): Promise<Env> {
    this.env ??= readShellEnv().then((shellEnv) => {
      if (!shellEnv && process.platform !== 'win32') log.warn('The login shell gave no environment');
      return agentEnv(process.env, shellEnv, workspaceBinDir(this.deps.dir), process.platform);
    });
    return this.env;
  }

  private async turn(c: Conversation, prompt: string): Promise<void> {
    this.changed(c);
    try {
      const env = await this.getEnv();
      const agent = findProgram(c.agent, env);
      // Stopped while the shell was being asked.
      if (c.status !== 'running') return;
      if (!agent) return this.finish(c, 'failed');
      prepareWorkspace(this.deps.dir, this.deps.source());
      const args = c.agent === 'codex'
        ? await this.codexTurn(c, agent, env)
        : claudeArgs(c.stream.sessionId, c.locale, process.platform);
      if (c.status !== 'running') return;
      this.launch(c, agent, args, env, prompt);
    } catch (error) {
      log.error('Failed to start the agent:', error);
      this.finish(c, 'failed', error instanceof Error ? error.message : String(error));
    }
  }

  /** Codex's arguments. Its MCP servers can only be turned off by name, so it is asked for them first. */
  private async codexTurn(c: Conversation, agent: string, env: Env): Promise<string[]> {
    // Codex knows the folder by its real path.
    const dir = fs.realpathSync(this.deps.dir);
    const servers = await new Promise<string[]>((resolve, reject) => {
      const options = { cwd: dir, env: env as NodeJS.ProcessEnv, timeout: MCP_LIST_TIMEOUT_MS, windowsHide: true };
      execFile(agent, codexMcpListArgs(dir), options, (error, stdout, stderr) => {
        try {
          if (error) throw new Error(stderr.trim().slice(-STDERR_KEPT) || error.message);
          const list = JSON.parse(stdout) as { name: string; enabled?: boolean }[];
          resolve(list.filter((server) => server.enabled !== false).map((server) => server.name));
        } catch (reason) {
          reject(reason);
        }
      });
    });
    return codexArgs(c.stream.sessionId, c.locale, dir, servers);
  }

  private launch(c: Conversation, agent: string, args: string[], env: Env, prompt: string): void {
    const child = spawn(agent, args, {
      cwd: this.deps.dir,
      env: env as NodeJS.ProcessEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    c.child = child;
    // One process per turn: a late event from an earlier one must not touch this one.
    const current = (): boolean => c.child === child && c.status === 'running';

    let stderr = '';
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-STDERR_KEPT);
    });
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      if (current() && c.stream.read(line)) this.changed(c);
    });
    child.on('error', (error) => {
      if (current()) this.finish(c, 'failed', error.message);
    });
    child.on('close', (code) => {
      if (!current()) return;
      const { result } = c.stream;
      if (result?.ok) this.finish(c, 'done');
      else this.finish(c, 'failed', result?.error || stderr.trim() || (code ? `${c.agent}: exit ${code}` : ''));
    });
    // It may exit before reading the prompt; `close` says why.
    child.stdin.on('error', () => undefined);
    child.stdin.end(prompt);
  }

  private finish(c: Conversation, status: AgentRunStatus, error = ''): void {
    c.status = status;
    c.error = error;
    c.child = null;
    c.stream.close();
    this.changed(c);
  }

  /** Ask it to end the turn, so the session can be continued, then insist. */
  private end(child: ChildProcess): void {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
      return;
    }
    child.kill('SIGINT');
    const timer = setTimeout(() => child.kill('SIGTERM'), STOP_GRACE_MS);
    timer.unref();
    child.once('close', () => clearTimeout(timer));
  }

  private changed(c: Conversation): void {
    if (this.conversation === c) this.deps.onRun(this.getRun());
  }
}
