// Build a Playlist: what the agent is told, and what it may run.
import type { PlaylistAgentRequest } from '@common/agent';
import { SKILL_NAME } from '../cliInstall/skillBundle';

const LANGUAGES: Record<string, string> = { en: 'English', zh: 'Simplified Chinese', ja: 'Japanese', ko: 'Korean' };

/** Read the courses, and change playlists; the prompt has it ask before it takes anything away. Nothing that downloads or changes a setting. */
const ALLOWED = [
  'terms', 'search', 'course', 'mine',
  'playlists list', 'playlists show', 'playlists create', 'playlists add',
  'playlists remove', 'playlists move', 'playlists rename', 'playlists delete',
];
/** Refused even when the user's own agent settings allow every command. */
const DENIED = [
  'pins', 'config', 'download', 'downloads', 'extract', 'tasks', 'yanhe2',
];

/** Claude Code's options for one turn. The prompt goes in on stdin, so no user text is ever an argument. */
export function claudeArgs(sessionId: string | null, locale: string, platform: NodeJS.Platform): string[] {
  // Without Git Bash, Claude Code on Windows runs commands in PowerShell.
  const shells = platform === 'win32' ? ['Bash', 'PowerShell'] : ['Bash'];
  const rules = (commands: string[]): string[] =>
    shells.flatMap((shell) => commands.map((command) => `${shell}(autoslides ${command} *)`));
  return [
    '-p',
    '--output-format', 'stream-json',
    '--verbose',
    // Nobody can answer a permission question here: what is not allowed is refused.
    '--permission-mode', 'dontAsk',
    '--strict-mcp-config',
    '--tools', [...shells, 'Read', 'Glob', 'Grep', 'Skill'].join(','),
    '--allowedTools', `Skill(${SKILL_NAME})`, ...rules(ALLOWED), ...shells.map((shell) => `${shell}(autoslides playlists --json)`),
    '--disallowedTools', ...rules(DENIED),
    '--append-system-prompt', systemPrompt(locale),
    ...(sessionId ? ['--resume', sessionId] : []),
  ];
}

/** A TOML string; JSON's escapes are among TOML's. */
const toml = (value: string): string => JSON.stringify(value);

/** Trust in the agent's folder, for one run: without it Codex skips the folder's own rules and settings. The user's file is not changed. */
const codexTrust = (dir: string): string[] => ['-c', `projects={${toml(dir)}={trust_level="trusted"}}`];

/** Lists the MCP servers the user has set up, which `codexArgs` then turns off. */
export const codexMcpListArgs = (dir: string): string[] => [...codexTrust(dir), 'mcp', 'list', '--json'];

/**
 * Codex's options for one turn; the prompt goes in on stdin. Codex runs a
 * command its rules allow (`codexRules`) outside its sandbox, and any other
 * inside, where it can neither write nor reach the app's socket. It exits on a
 * `-c` key it does not know, so only long-standing ones are here; the rest are
 * in `CODEX_CONFIG`, where an unknown one is ignored.
 */
export function codexArgs(sessionId: string | null, locale: string, dir: string, mcpServers: string[]): string[] {
  return [
    'exec',
    ...(sessionId ? ['resume'] : []),
    '--json',
    '--skip-git-repo-check',
    ...codexTrust(dir),
    '-c', 'sandbox_mode="read-only"',
    // Nobody can answer an approval question here.
    '-c', 'approval_policy="never"',
    '-c', `developer_instructions=${toml(systemPrompt(locale, CODEX_FIRST))}`,
    ...(mcpServers.length ? ['-c', `mcp_servers={${mcpServers.map((name) => `${toml(name)}={enabled=false}`).join(',')}}`] : []),
    ...(sessionId ? [sessionId] : []),
    '-',
  ];
}

/** `.codex/config.toml` of the agent's folder: nothing beyond running commands, and the app's own `autoslides` first on the PATH, which a login shell would reorder. */
export const CODEX_CONFIG = `web_search = "disabled"
allow_login_shell = false
tool_output_token_limit = 60000

[agents]
enabled = false

[features]
apps = false
plugins = false
image_generation = false
browser_use = false
computer_use = false
`;

/** `.codex/rules/autoslides.rules`: the same two lists as for Claude Code. */
export function codexRules(): string {
  const rule = (command: string, decision: string): string =>
    `prefix_rule(pattern=${JSON.stringify(['autoslides', ...command.split(' ')])}, decision="${decision}")`;
  return [
    ...[...ALLOWED, 'playlists --json'].map((command) => rule(command, 'allow')),
    ...DENIED.map((command) => rule(command, 'forbidden')),
    '',
  ].join('\n');
}

/** Codex opens a skill with a shell command, which "only these commands" would otherwise rule out, and cuts an answer at 10,000 tokens unless the call asks for more. */
const CODEX_FIRST = `Before anything else, read .agents/skills/${SKILL_NAME}/SKILL.md and .agents/skills/${SKILL_NAME}/references/commands.md in full with cat; that is allowed. Take every command's syntax from there and do not guess at options. Set max_output_tokens to 60000 when you read them and when you search, or the answer is cut short.`;

function systemPrompt(locale: string, first?: string): string {
  return [
    'You are running inside the AutoSlides app, in a narrow side panel, to help a student build a course playlist.',
    `Use the ${SKILL_NAME} skill and its "Building a playlist" steps, with this difference: the user has already agreed, so create the playlist yourself once you have checked the choice, without asking first.`,
    ...(first ? [first] : []),
    `Only these ${first ? 'other ' : ''}commands are allowed, always as "autoslides …" with --json: ${ALLOWED.join(', ')}. Run one command per tool call: no pipes, loops, redirects or scripts. Search all your keywords in both terms with one search --each, not one keyword at a time. Everything else is refused; do not look for a way around a refusal.`,
    'Ask first before you take a course out of a playlist or delete a playlist, even when the user requested it: say exactly which courses or which playlist, end your turn with the question, and run the command only after the user says yes in their next message. A yes covers only what you named. Deleting a playlist deletes it on all the user\'s devices and cannot be undone; say so when you ask.',
    'Never change a playlist you did not create in this conversation, unless the user names it. If the name is taken, choose a slightly different one.',
    `Write every message to the user in ${LANGUAGES[locale] ?? LANGUAGES.en}, the short ones between commands too, in plain text without Markdown: no asterisks, headings, tables or code. Before a group of commands, say what you are about to do in one short sentence.`,
    ...(locale === 'zh' ? ['In Chinese a playlist is called 课程清单, never 歌单 or 播放列表.'] : []),
    'When you finish, say in a few short lines what is in the playlist, in what order, and which choices you were unsure of. Leave out course ids and commands. Say that the order is general knowledge, not the school\'s official plan.',
  ].join('\n');
}

export function playlistPrompt({ subject, year, notes }: PlaylistAgentRequest): string {
  return [
    'Build me a course playlist from the courses on Yanhekt.',
    `Major or topic: ${subject}`,
    ...(year ? [`Year of study: ${year}`] : []),
    ...(notes ? [`Also: ${notes}`] : []),
    'Give it a short Chinese name that says what it is for.',
  ].join('\n');
}
