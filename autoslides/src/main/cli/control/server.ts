// The running app's end of `autoslides`: a local socket that takes one command
// per connection and runs it here, under the app's settings and sign-in.
//
// Listens only while Settings → Add-ons → Command Line → Allow command-line
// control is on (`allowCliControl`). Only this user can connect: a Unix socket
// in the user data folder with mode 0600, or a named pipe on Windows. The app
// holds the single-instance lock before this starts, so a socket file left
// behind by a crash is safe to replace.
import fs from 'node:fs';
import net from 'node:net';
import type { ApiClient } from '@main/platform/apiClient';
import type { CourseLookup } from '@main/platform/courseIndex/courseLookup';
import type { ConfigService } from '@main/platform/configService';
import type { EnrolledCoursesService } from '@main/platform/enrolled/enrolledCoursesService';
import type { PinSyncService } from '@main/platform/pins/pinSyncService';
import type { PlaylistService } from '@main/platform/playlists/playlistService';
import type { Yanhe2Service } from '@main/platform/yanhe2/yanhe2Service';
import type { Yanhe2DownloadService } from '@main/video/yanhe2DownloadService';
import type { Yanhe2SubtitleService } from '@main/video/yanhe2SubtitleService';
import type { Yanhe2SlideImportService } from '@main/extraction/yanhe2SlideImportService';
import type { LectureOutputs } from '@main/extraction/lectureOutputs';
import { createLogger } from '@main/infra/logger';
import type { AppCommand, AppCommandContext, AppSettingsWriter } from '../app/types';
import { toCliError } from '../classifyError';
import { CliError } from '../errors';
import type { CommandInput } from '../types';
import { checkOptions, checkPositionals } from '../validate';
import { MAX_REQUEST_BYTES, createLineReader, encodeLine, parseRequest, type ControlMessage } from './protocol';
import { rendererFor, type RendererBridge } from './rendererBridge';

const log = createLogger('CliControl');

export interface CliControlServerDeps {
  socketPath: string;
  configService: ConfigService;
  settings: AppSettingsWriter;
  apiClient: ApiClient;
  courseLookup: CourseLookup;
  enrolledCoursesService: EnrolledCoursesService;
  pinSyncService: PinSyncService;
  playlistService: PlaylistService;
  yanhe2Service: Yanhe2Service;
  yanhe2DownloadService: Yanhe2DownloadService;
  yanhe2SubtitleService: Yanhe2SubtitleService;
  yanhe2SlideImportService: Yanhe2SlideImportService;
  lectureOutputs: LectureOutputs;
  renderer: RendererBridge;
  commands: Readonly<Record<string, AppCommand>>;
  /** This app's version; a command sent from another version is refused. */
  version: string;
}

export class CliControlServer {
  private server: net.Server | null = null;
  private connections = new Set<net.Socket>();

  constructor(private readonly deps: CliControlServerDeps) {}

  /** Start or stop listening to match the setting. Call at launch and whenever it changes. */
  applyConfig(): void {
    const wanted = this.deps.configService.getConfig().allowCliControl !== false;
    if (wanted && !this.server) this.start();
    else if (!wanted && this.server) this.stop();
  }

  private start(): void {
    const { socketPath } = this.deps;
    const isPipe = process.platform === 'win32';
    if (!isPipe) fs.rmSync(socketPath, { force: true });

    const server = net.createServer((socket) => this.handle(socket));
    server.on('error', (error) => {
      log.error('Command-line control socket failed:', error);
      if (this.server === server) this.server = null;
    });
    this.server = server;
    // A Unix socket is created by bind, inside listen(), with the umask's
    // mode; a private umask for that one synchronous call means it never
    // exists readable by others. The chmod after is the check: a socket that
    // cannot be made private is closed, not left open with a warning.
    // A Windows named pipe keeps the system's default access rules, which
    // this code neither sets nor checks (audit CLI-15, open).
    const umask = isPipe ? null : process.umask(0o177);
    try {
      server.listen(socketPath, () => {
        if (!isPipe) {
          try {
            fs.chmodSync(socketPath, 0o600);
          } catch (error) {
            log.error('Could not make the command-line control socket private; closing it:', error);
            if (this.server === server) this.stop();
            else server.close();
            return;
          }
        }
        log.info(`Command-line control listening on ${socketPath}`);
      });
    } finally {
      if (umask !== null) process.umask(umask);
    }
  }

  stop(): void {
    const server = this.server;
    if (!server) return;
    this.server = null;
    server.close();
    for (const socket of this.connections) {
      this.send(socket, {
        type: 'result',
        error: new CliError('cli_control_disabled', 'command-line control was turned off in AutoSlides').toJSON(),
      });
      socket.end();
    }
    this.connections.clear();
    if (process.platform !== 'win32') fs.rmSync(this.deps.socketPath, { force: true });
  }

  private send(socket: net.Socket, message: ControlMessage): void {
    if (!socket.destroyed && socket.writable) socket.write(encodeLine(message));
  }

  private handle(socket: net.Socket): void {
    this.connections.add(socket);
    const abort = new AbortController();
    let started = false;

    // One request per connection: the first line. It is refused, not run, when
    // it is over the limit, and whatever follows it is dropped unread.
    const read = createLineReader(
      (line) => {
        if (started) return;
        started = true;
        void this.run(socket, line, abort.signal).finally(() => {
          this.connections.delete(socket);
          socket.end();
        });
      },
      {
        maxLineBytes: MAX_REQUEST_BYTES,
        onOverflow: () => {
          if (started) return;
          started = true;
          this.send(socket, { type: 'result', error: new CliError('usage', 'the request is too large').toJSON() });
          this.connections.delete(socket);
          socket.end();
        },
      },
    );
    socket.on('data', (chunk) => {
      if (!started) read(chunk);
    });
    socket.on('error', (error) => log.debug('Command-line control connection error:', error));
    socket.on('close', () => {
      this.connections.delete(socket);
      abort.abort();
    });
  }

  private async run(socket: net.Socket, line: string, signal: AbortSignal): Promise<void> {
    const request = parseRequest(line);
    if (!request) {
      const error = new CliError('usage', 'AutoSlides did not understand the request', 'The command and the app may be from different versions; reinstall the commands in Settings > Add-ons.');
      this.send(socket, { type: 'result', error: error.toJSON() });
      return;
    }
    if (request.appVersion !== undefined && request.appVersion !== this.deps.version) {
      const error = new CliError(
        'app_version_mismatch',
        `the running AutoSlides is version ${this.deps.version}, but this command is from version ${request.appVersion}`,
        'Quit AutoSlides and open it again (an update finishes on restart), then run the command again.',
      );
      this.send(socket, { type: 'result', error: error.toJSON() });
      return;
    }
    const command = this.deps.commands[request.command];
    if (!command) {
      this.send(socket, { type: 'result', error: new CliError('usage', `unknown command: ${request.command}`).toJSON() });
      return;
    }

    // Checked here as in the terminal: nothing runs on arguments the command does not take.
    try {
      checkOptions(request.options, command.options);
      checkPositionals(request.command, command, request.positionals);
    } catch (error) {
      this.send(socket, { type: 'result', error: toCliError(error).toJSON() });
      return;
    }

    const ctx: AppCommandContext = {
      configService: this.deps.configService,
      settings: this.deps.settings,
      apiClient: this.deps.apiClient,
      courseLookup: this.deps.courseLookup,
      enrolledCoursesService: this.deps.enrolledCoursesService,
      pinSyncService: this.deps.pinSyncService,
      playlistService: this.deps.playlistService,
      yanhe2Service: this.deps.yanhe2Service,
      yanhe2DownloadService: this.deps.yanhe2DownloadService,
      yanhe2SubtitleService: this.deps.yanhe2SubtitleService,
      yanhe2SlideImportService: this.deps.yanhe2SlideImportService,
      lectureOutputs: this.deps.lectureOutputs,
      renderer: rendererFor(this.deps.renderer, signal),
      signal,
      term: {
        info: (text) => this.send(socket, { type: 'info', text }),
        status: (text) => {
          if (request.tty) this.send(socket, { type: 'status', text });
        },
        endStatusLine: () => {
          if (request.tty) this.send(socket, { type: 'end-status' });
        },
        out: (text) => this.send(socket, { type: 'out', text }),
      },
    };
    const input: CommandInput = {
      program: request.program,
      positionals: request.positionals,
      options: request.options,
      json: request.json,
    };

    log.info(`Command-line control: ${request.command}`);
    try {
      const result = await command.serve(input, ctx);
      this.send(socket, {
        type: 'result',
        data: result.data,
        text: result.text,
        hints: result.hints,
        error: result.error?.toJSON(),
      });
    } catch (error) {
      this.send(socket, { type: 'result', error: toCliError(error).toJSON() });
    }
  }
}
