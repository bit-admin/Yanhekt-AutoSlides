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
/** Refused even when the user's own Claude Code settings allow every command. */
const DENIED = [
  'pins', 'config', 'download', 'downloads', 'extract', 'tasks', 'yanhe2',
];

/** The agent's options for one turn. The prompt goes in on stdin, so no user text is ever an argument. */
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

function systemPrompt(locale: string): string {
  return [
    'You are running inside the AutoSlides app, in a narrow side panel, to help a student build a course playlist.',
    `Use the ${SKILL_NAME} skill and its "Building a playlist" steps, with this difference: the user has already agreed, so create the playlist yourself once you have checked the choice, without asking first.`,
    `Only these commands are allowed, always as "autoslides …" with --json: ${ALLOWED.join(', ')}. Run one command per tool call: no pipes, loops, redirects or scripts. Search all your keywords in both terms with one search --each, not one keyword at a time. Everything else is refused; do not look for a way around a refusal.`,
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
