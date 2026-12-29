// Runs the user's own Claude Code for the AI tab, one conversation at a time.
//
// Each turn is one `claude -p` process: the prompt on stdin, events on stdout
// (`claudeStream.ts`). A reply starts another that resumes the session. The
// program is the user's, unmodified, with their own sign-in and settings; the
// app never sees a credential. The conversation is kept here, so it survives a
// window reload, and is gone when the app quits.
import { spawn, type ChildProcess } from 'node:child_process';
import readline from 'node:readline';
import { shell } from 'electron';
import type { AgentRun, AgentRunStatus, AgentStatus, PlaylistAgentRequest } from '@common/agent';
import { createLogger } from '@main/infra/logger';
import { prepareWorkspace, workspaceBinDir, writeTerminalScript, type WorkspaceSource } from './agentWorkspace';
import { ClaudeStream } from './claudeStream';
import { claudeArgs, playlistPrompt } from './playlistTask';
import { agentEnv, findProgram, readShellEnv, type Env } from './shellEnv';

const log = createLogger('Agent');

const PROGRAM = 'claude';
/** After asking the agent to stop, how long until it is made to. */
const STOP_GRACE_MS = 3000;
const STDERR_KEPT = 2000;

interface Conversation {
  stream: ClaudeStream;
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
    return { path: findProgram(PROGRAM, await this.getEnv()) };
  }

  getRun(): AgentRun | null {
    const c = this.conversation;
    if (!c) return null;
    return {
      status: c.status,
      items: c.stream.items,
      playlistId: c.stream.playlistId,
      canReply: c.status !== 'running' && c.stream.sessionId !== null,
      error: c.error,
    };
  }

  /** Start building a playlist. Ignored while a conversation is running. */
  async startPlaylist(request: PlaylistAgentRequest, locale: string): Promise<void> {
    if (this.conversation?.status === 'running' || !request.subject || !this.deps.signedIn()) return;
    const stream = new ClaudeStream();
    stream.addUser([request.subject, request.year, request.notes].filter(Boolean).join('\n'), request);
    this.conversation = { stream, status: 'running', error: '', locale, child: null };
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
  async openTerminal(): Promise<boolean> {
    try {
      const env = await this.getEnv();
      const agent = findProgram(PROGRAM, env);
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
      const agent = findProgram(PROGRAM, env);
      // Stopped while the shell was being asked.
      if (c.status !== 'running') return;
      if (!agent) return this.finish(c, 'failed');
      prepareWorkspace(this.deps.dir, this.deps.source());
      this.launch(c, agent, env, prompt);
    } catch (error) {
      log.error('Failed to start the agent:', error);
      this.finish(c, 'failed', error instanceof Error ? error.message : String(error));
    }
  }

  private launch(c: Conversation, agent: string, env: Env, prompt: string): void {
    const child = spawn(agent, claudeArgs(c.stream.sessionId, c.locale, process.platform), {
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
      else this.finish(c, 'failed', result?.error || stderr.trim() || (code ? `claude: exit ${code}` : ''));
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
