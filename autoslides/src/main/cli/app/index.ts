// The commands `autoslides` sends to the running app. `schema` is not here: it
// describes the commands and answers in the terminal.
import type { CliAppCommandId } from '@common/cliCommands';
import { appConfigCommand } from './config';
import { appDownloadCommand } from './download';
import { appDownloadsCommand } from './downloads';
import { appExtractCommand } from './extract';
import { appCourseCommand, appMineCommand, appSessionCommand, appTermsCommand, appWhoamiCommand } from './lookups';
import { appPinsCommand } from './pins';
import { appPlaylistsCommand } from './playlists';
import { appSearchCommand } from './search';
import { appTasksCommand } from './tasks';
import type { AppCommand } from './types';
import { appYanhe2Command } from './yanhe2';

export const APP_COMMANDS: Record<Exclude<CliAppCommandId, 'schema'>, AppCommand> = {
  search: appSearchCommand,
  mine: appMineCommand,
  course: appCourseCommand,
  session: appSessionCommand,
  download: appDownloadCommand,
  downloads: appDownloadsCommand,
  extract: appExtractCommand,
  tasks: appTasksCommand,
  pins: appPinsCommand,
  playlists: appPlaylistsCommand,
  terms: appTermsCommand,
  whoami: appWhoamiCommand,
  config: appConfigCommand,
  yanhe2: appYanhe2Command,
};

export type { AppCommand, AppCommandContext } from './types';
