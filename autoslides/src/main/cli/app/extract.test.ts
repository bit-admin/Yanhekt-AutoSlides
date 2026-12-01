import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CliControlMethods, CliTaskUpdate } from '@common/cliControl';
import type { LectureOutputState } from '@common/lectureOutputs';
import type { CommandInput } from '../types';
import { expectMatchesSchema } from '../dataSchemas.testkit';
import { appExtractCommand } from './extract';
import type { AppCommandContext } from './types';

vi.mock('@main/infra/logger', () => ({
  createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }),
  setLoggerConsoleMode: () => {},
}));

let outputDir: string;
beforeEach(() => {
  outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'as-cli-extract-'));
});
afterEach(() => {
  fs.rmSync(outputDir, { recursive: true, force: true });
});

const update = (state: CliTaskUpdate['state'], over: Partial<CliTaskUpdate> = {}): CliTaskUpdate => ({
  taskId: 't1',
  state,
  progress: state === 'completed' ? 100 : 0,
  slidesDir: null,
  postProcessing: null,
  ...over,
});

/** The app as `extract` uses it: one resolvable session, a lecture state, and a Task panel that plays `updates`. */
function fakeApp(options: {
  queued?: CliControlMethods['queueTask']['result'];
  updates?: CliTaskUpdate[];
  state?: Partial<LectureOutputState>;
  screen?: boolean;
} = {}) {
  const calls: Array<{ method: string; params: unknown }> = [];
  const output = { out: [] as string[], info: [] as string[] };
  const ctx = {
    configService: { getConfig: () => ({ outputDirectory: outputDir, accounts: [] }), getAuthToken: () => 'token' },
    apiClient: {
      getSessionDownloadInfo: async (sessionId: string) => ({
        session: { id: '1', session_id: sessionId, video_id: '1', title: '第1讲', vga_url: options.screen === false ? '' : 'https://example.invalid/screen.m3u8' },
        course: { id: '70101', title: '课程' },
      }),
    },
    lectureOutputs: {
      probe: async (_dir: string, queries: Array<{ key: string }>) =>
        queries.map((q) => ({ key: q.key, videoExists: false, slides: null, ...options.state })),
    },
    renderer: {
      request: async (method: keyof CliControlMethods, params: unknown) => {
        calls.push({ method, params });
        if (method === 'signInState') return { signedIn: true };
        if (method === 'queueTask') return options.queued ?? { ...update('queued'), added: true, kind: 'playback' };
        if (method === 'runTasks') return { running: true };
        throw new Error(method);
      },
      seedTask: () => {},
      watchTask: (_taskId: string, onUpdate: (u: CliTaskUpdate) => void) => {
        (options.updates ?? []).forEach(onUpdate);
        return () => {};
      },
      onReset: () => () => {},
    },
    term: {
      info: (text: string) => output.info.push(text),
      status: () => {},
      endStatusLine: () => {},
      out: (text: string) => output.out.push(text),
    },
    signal: new AbortController().signal,
  } as unknown as AppCommandContext;
  return { ctx, calls, output };
}

const input = (options: Record<string, string | true> = {}, json = false): CommandInput => ({
  program: 'autoslides',
  positionals: ['850101'],
  options,
  json,
});

type Data = { started: boolean; waited: boolean; items: Array<Record<string, unknown>> };

describe('autoslides extract', () => {
  const slides = path.join(path.sep, 'out', 'slides_课程_第1讲__c70101s850101');
  const pp = { state: 'completed' as const, phase: null, done: 0, total: 0, removed: { duplicates: 2, excluded: 1, ai: 3 }, failed: 0, aiCancellable: false, aiCancelRequested: false };

  it('adds the lecture to the Task panel, presses Start and follows it through post-processing', async () => {
    const app = fakeApp({
      updates: [update('in_progress', { progress: 40 }), update('completed', { slidesDir: slides, postProcessing: { ...pp, state: 'running', phase: 'ai', done: 3, total: 9 } }), update('completed', { slidesDir: slides, postProcessing: pp })],
    });
    const result = await appExtractCommand.serve(input(), app.ctx);
    expectMatchesSchema(appExtractCommand.dataSchema, result.data);
    expect(app.calls.map((c) => c.method)).toEqual(['signInState', 'queueTask', 'runTasks']);
    expect(app.calls[2].params).toEqual({ action: 'start' });
    expect(app.output.out).toEqual([slides]);
    expect((result.data as Data).items).toMatchObject([
      { task_id: 't1', method: 'playback', status: 'extracted', slides_dir: slides, post_processing: { state: 'completed', removed: { duplicates: 2, excluded: 1, ai: 3 } } },
    ]);
    expect(result.error).toBeUndefined();
  });

  it('skips a lecture already extracted and prints its folder, queuing nothing', async () => {
    const app = fakeApp({
      state: { slides: { folders: ['slides_x'], folderPath: slides, slideCount: 42, extracted: true, cropped: false, reviewed: false, edited: false, uploaded: 0, shares: 0, slideVideo: false } },
    });
    const result = await appExtractCommand.serve(input({}, true), app.ctx);
    expect(app.calls.map((c) => c.method)).toEqual(['signInState']);
    expect((result.data as Data).items).toMatchObject([{ status: 'skipped', slides_dir: slides, slide_count: 42 }]);
    expect(result.error).toBeUndefined();
  });

  it('fails a session with no screen recording, which a task plays', async () => {
    const app = fakeApp({ screen: false });
    const result = await appExtractCommand.serve(input({}, true), app.ctx);
    expect(app.calls.map((c) => c.method)).toEqual(['signInState']);
    expect(result.error?.code).toBe('no_recording');
  });

  it('fails with extraction_failed when the task fails, or its post-processing does', async () => {
    const failed = await appExtractCommand.serve(input({}, true), fakeApp({ updates: [update('error', { error: 'the recording would not play' })] }).ctx);
    expect((failed.data as Data).items).toMatchObject([{ status: 'failed', error: { code: 'extraction_failed' } }]);
    expect(failed.error?.code).toBe('extraction_failed');
    expect(failed.error?.message).toContain('the recording would not play');

    const unprocessed = await appExtractCommand.serve(
      input({}, true),
      fakeApp({ updates: [update('completed', { slidesDir: slides, postProcessing: { ...pp, state: 'failed', error: 'model missing' } })] }).ctx,
    );
    expect((unprocessed.data as Data).items).toMatchObject([{ status: 'extracted', slides_dir: slides }]);
    expect(unprocessed.error?.code).toBe('extraction_failed');
  });

  it('queues only with --no-start, and says how to start', async () => {
    const app = fakeApp();
    const result = await appExtractCommand.serve(input({ 'no-start': true }, true), app.ctx);
    expect(app.calls.map((c) => c.method)).toEqual(['signInState', 'queueTask']);
    expect(result.data).toMatchObject({ started: false, waited: false, items: [{ status: 'queued' }] });
    expect(result.hints?.join(' ')).toContain('tasks start');
  });

  it('plans without queuing on --dry-run', async () => {
    const app = fakeApp();
    const result = await appExtractCommand.serve(input({ 'dry-run': true }, true), app.ctx);
    expect(app.calls.map((c) => c.method)).toEqual(['signInState']);
    expect((result.data as Data).items).toMatchObject([{ status: 'planned', method: 'playback' }]);
  });

  it('reports a task the panel already finished without waiting', async () => {
    const app = fakeApp({ queued: { ...update('completed', { slidesDir: slides }), added: false, kind: 'playback' } });
    const result = await appExtractCommand.serve(input(), app.ctx);
    expect(app.output.info).toContain('Already in the task list in AutoSlides; following that one.');
    expect(app.output.out).toEqual([slides]);
    expect((result.data as Data).items).toMatchObject([{ status: 'extracted' }]);
  });
});
