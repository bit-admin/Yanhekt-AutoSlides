// The environment the user's terminal would have. An app opened from Finder or
// a desktop launcher gets the system's bare one: no PATH entry for the agent,
// and none of the proxy or API settings a shell profile exports, without which
// the agent may not reach its service. So the login shell is asked.
//
// The values can hold secrets: never log them.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type Env = Record<string, string | undefined>;

const PROBE_TIMEOUT_MS = 8000;
const START = '__AS_ENV__';
const END = '__AS_ENV_END__';

/** The variables between the markers. A value may span lines; whatever the profile prints around them is ignored. */
export function parseEnvOutput(stdout: string): Record<string, string> | null {
  const from = stdout.indexOf(START);
  const to = stdout.lastIndexOf(END);
  if (from < 0 || to < from) return null;
  const env: Record<string, string> = {};
  let last = '';
  for (const line of stdout.slice(from + START.length, to).replace(/^\r?\n/, '').replace(/\r?\n$/, '').split('\n')) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(line);
    if (match) {
      last = match[1];
      env[last] = match[2];
    } else if (last) {
      env[last] += `\n${line}`;
    }
  }
  return env;
}

/** Set by an agent for what it starts; passed on, they make the new one think it is nested. */
const NESTED = [
  'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SSE_PORT',
  'CODEX_SANDBOX', 'CODEX_SANDBOX_NETWORK_DISABLED', 'CODEX_THREAD_ID', 'CODEX_CI',
];

export function agentEnv(base: Env, shell: Env | null, binDir: string, platform: NodeJS.Platform): Env {
  const env: Env = { ...base, ...shell };
  for (const name of NESTED) delete env[name];
  // `search --each` can run for minutes and answer with hundreds of courses;
  // Claude Code's defaults stop a command after two and cut its output at 30,000 characters.
  env.BASH_DEFAULT_TIMEOUT_MS = '300000';
  env.BASH_MAX_OUTPUT_LENGTH = '150000';
  // Windows spells it `Path`, and a copied environment is case-sensitive.
  const key = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  env[key] = [binDir, env[key]].filter(Boolean).join(platform === 'win32' ? ';' : ':');
  return env;
}

export function readShellEnv(): Promise<Env | null> {
  const shell = process.env.SHELL;
  if (process.platform === 'win32' || !shell || !/\/(?:zsh|bash|sh|dash|ksh|fish)$/.test(shell)) return Promise.resolve(null);
  return new Promise((resolve) => {
    execFile(
      shell,
      ['-ilc', `echo ${START}; /usr/bin/env; echo ${END}`],
      { timeout: PROBE_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 },
      (_error, stdout) => resolve(parseEnvOutput(String(stdout ?? ''))),
    );
  });
}

/** Where the agents' installers put them, for a PATH that does not name the folder. */
function usualDirs(name: string, env: Env): string[] {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const modules = path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm', 'node_modules');
    if (name !== 'codex') return [path.join(home, '.local', 'bin'), path.join(modules, '@anthropic-ai', 'claude-code', 'bin')];
    const [arch, triple] = process.arch === 'arm64' ? ['arm64', 'aarch64'] : ['x64', 'x86_64'];
    return [
      path.join(env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', 'OpenAI', 'Codex', 'bin'),
      path.join(modules, '@openai', 'codex', 'node_modules', '@openai', `codex-win32-${arch}`, 'vendor', `${triple}-pc-windows-msvc`, 'bin'),
    ];
  }
  const dirs = [path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  if (name !== 'codex') return [path.join(home, '.claude', 'local'), ...dirs];
  // The ChatGPT app carries Codex, and shares its sign-in with it.
  const inChatGpt = 'Applications/ChatGPT.app/Contents/Resources/codex-cli/bin';
  return process.platform === 'darwin' ? [...dirs, `/${inChatGpt}`, path.join(home, inChatGpt)] : dirs;
}

const isProgram = (file: string): boolean => {
  try {
    if (!fs.statSync(file).isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** The full path of a program on the environment's PATH, or in its usual place. Only an `.exe` on Windows: a script there needs a shell. */
export function findProgram(name: string, env: Env): string | null {
  const windows = process.platform === 'win32';
  const pathValue = env.PATH ?? env.Path ?? '';
  const dirs = [...pathValue.split(path.delimiter).filter((dir) => path.isAbsolute(dir)), ...usualDirs(name, env)];
  for (const dir of dirs) {
    const file = path.join(dir, windows ? `${name}.exe` : name);
    if (isProgram(file)) return file;
  }
  return null;
}
