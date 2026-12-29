// Exit codes and error codes every command shares. Part of the interface
// scripts and agents rely on (`schema` prints both tables): add, never renumber.

export const EXIT = {
  ok: 0,
  failed: 1,
  usage: 2,
  notFound: 3,
  auth: 4,
  network: 5,
  appUnavailable: 6,
  interrupted: 130,
} as const;

export const CLI_ERROR_CODES = {
  usage: { exit: EXIT.usage, meaning: 'The command line was wrong; nothing was requested' },
  not_found: { exit: EXIT.notFound, meaning: 'Yanhekt has no course or session with that id, or the app\'s download list has nothing for it' },
  no_recording: { exit: EXIT.notFound, meaning: 'The session exists but has no recording (yet), or not the stream asked for' },
  no_server_slides: { exit: EXIT.notFound, meaning: 'With yanhe2 extract --server-only: the Yanhe 2.0 session has no server slides (without the option it is extracted from the recording instead)' },
  no_transcript: { exit: EXIT.notFound, meaning: 'The Yanhe 2.0 session has no transcript, so there are no subtitles to download' },
  caption_timing_unknown: { exit: EXIT.failed, meaning: 'The Yanhe 2.0 transcript\'s delay against the recording could not be measured, so no subtitles were written (the player shows no captions for it either)' },
  expired: { exit: EXIT.notFound, meaning: 'The session is from an earlier term\'s course, which Yanhekt no longer serves by id, and neither the course index on this computer nor the course\'s session list could stand in' },
  auth_required: { exit: EXIT.auth, meaning: 'A personal list (a course\'s sessions, your enrolled courses) or the AutoSlides Index online needs a Yanhekt token and none was found' },
  sign_in_required: { exit: EXIT.auth, meaning: 'AutoSlides is not signed in to Yanhekt; every app command that talks to Yanhekt needs it' },
  yanhe2_sign_in_required: { exit: EXIT.auth, meaning: 'The account signed in to AutoSlides has no live Yanhe 2.0 session; sign in to Yanhe 2.0 in the AutoSlides window' },
  network: { exit: EXIT.network, meaning: 'Yanhekt, Yanhe 2.0 or the AutoSlides Index could not be reached' },
  rate_limited: { exit: EXIT.network, meaning: 'The AutoSlides Index asked this account to slow down; wait the time the hint gives (usually a minute), then run the command again' },
  cli_control_disabled: { exit: EXIT.appUnavailable, meaning: 'Command-line control is turned off in AutoSlides (Settings > Add-ons > Command Line)' },
  app_not_running: { exit: EXIT.appUnavailable, meaning: 'AutoSlides is not running and could not be started, or did not answer' },
  app_version_mismatch: { exit: EXIT.appUnavailable, meaning: 'The running AutoSlides is another version than the command (usually an update waiting for a restart); quit and reopen it' },
  term_unavailable: { exit: EXIT.notFound, meaning: 'The course index searched (on this computer, or the AutoSlides Index) does not hold that term; see Settings > General > Search' },
  already_exists: { exit: EXIT.failed, meaning: 'A playlist with that name exists already; nothing was changed' },
  output_folder_busy: { exit: EXIT.failed, meaning: 'The output folder was not changed: downloads, extractions, tasks or post-processing in AutoSlides are still writing into the current one' },
  extraction_failed: { exit: EXIT.failed, meaning: 'With --wait-extraction: the downloads completed, but a slide extraction or its post-processing after one failed or was cancelled; each item\'s extraction says how it ended' },
  failed: { exit: EXIT.failed, meaning: 'Anything else; the message says what' },
  interrupted: { exit: EXIT.interrupted, meaning: 'Stopped by Ctrl-C. In the terminal, run the same command again to resume a download; in the app, queued downloads keep going' },
} as const;

export type CliErrorCode = keyof typeof CLI_ERROR_CODES;

/** A failure a command reports on purpose, with an optional next step. */
export class CliError extends Error {
  constructor(readonly code: CliErrorCode, message: string, readonly hint?: string) {
    super(message);
    this.name = 'CliError';
  }

  get exit(): number {
    return CLI_ERROR_CODES[this.code].exit;
  }

  toJSON(): { code: CliErrorCode; message: string; hint?: string } {
    return this.hint ? { code: this.code, message: this.message, hint: this.hint } : { code: this.code, message: this.message };
  }
}
