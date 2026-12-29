// The folder the agent works in, `<userData>/agent`. Not userData itself, which
// holds the settings and the sign-in, and not the output folder, which can be
// on an unplugged drive and is the user's. It has:
//   .claude/skills/autoslides-cli  the skill, a copy: agents read it as a file
//   .agents/skills/autoslides-cli  of the project, which a link out of it is not
//                                  (the first is Claude Code's, the second Codex's)
//   .codex/                        what Codex may run here, and its settings
//   bin/                           the `autoslides` command of this very app,
//                                  so it works without the Command Line install
import fs from 'node:fs';
import path from 'node:path';
import { CLI_WRAPPERS } from '@common/cliCommands';
import { SKILL_NAME, syncSkill } from '../cliInstall/skillBundle';
import { buildWrapperScript, wrapperFileName } from '../cliInstall/wrapperScript';
import { CODEX_CONFIG, codexRules } from './playlistTask';

export interface WorkspaceSource {
  /** What a wrapper starts: this app, and in a dev build the folder Electron runs. */
  exePath: string;
  leadingArgs: string[];
  /** Where this build carries the skill. */
  skillDir: string;
}

const writeText = (file: string, text: string): void => {
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text);
};

const writeProgram = (file: string, text: string): void => {
  writeText(file, text);
  if (process.platform !== 'win32') fs.chmodSync(file, 0o755);
};

export const workspaceBinDir = (dir: string): string => path.join(dir, 'bin');

/** Make the folder, or bring it up to date with this build. */
export function prepareWorkspace(dir: string, source: WorkspaceSource): void {
  const binDir = workspaceBinDir(dir);
  fs.mkdirSync(binDir, { recursive: true });
  const wrapper = CLI_WRAPPERS.find((w) => w.drivesApp);
  if (!wrapper) throw new Error('no command drives the app');
  // On Windows the agent may use Git Bash, which does not find a `.cmd` by its bare name.
  for (const platform of process.platform === 'win32' ? (['win32', 'posix'] as const) : (['posix'] as const)) {
    writeProgram(
      path.join(binDir, wrapperFileName(wrapper, platform)),
      buildWrapperScript(wrapper, source.exePath, platform, source.leadingArgs),
    );
  }
  for (const agentDir of ['.claude', '.agents']) {
    if (syncSkill(source.skillDir, path.join(dir, agentDir, 'skills', SKILL_NAME)) === 'missing') {
      throw new Error(`this build carries no agent skill: ${source.skillDir}`);
    }
  }
  const rulesDir = path.join(dir, '.codex', 'rules');
  fs.mkdirSync(rulesDir, { recursive: true });
  writeText(path.join(rulesDir, 'autoslides.rules'), codexRules());
  writeText(path.join(dir, '.codex', 'config.toml'), CODEX_CONFIG);
}

/** A script that opens the agent in the folder, for the system's terminal to run. */
export function writeTerminalScript(dir: string, agentPath: string): string {
  const windows = process.platform === 'win32';
  const file = path.join(dir, windows ? 'open-agent.cmd' : 'open-agent.command');
  const quote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`;
  const percent = (value: string): string => value.replace(/%/g, '%%');
  writeProgram(file, windows
    ? ['@echo off', `cd /d "${percent(dir)}"`, `set "PATH=${percent(workspaceBinDir(dir))};%PATH%"`, `"${percent(agentPath)}"`, ''].join('\r\n')
    : ['#!/bin/sh', `cd ${quote(dir)} || exit 1`, `PATH=${quote(workspaceBinDir(dir))}:"$PATH"`, 'export PATH', `exec ${quote(agentPath)}`, ''].join('\n'));
  return file;
}
