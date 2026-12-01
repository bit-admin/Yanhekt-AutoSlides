import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CliControlMethods, CliDownloadUpdate, CliQueueItem } from '@common/cliControl';
import { CliError } from '../errors';
import type { CommandInput } from '../types';
import { appDownloadsCommand } from './downloads';
import type { AppCommandContext } from './types';
import { expectMatchesSchema } from '../dataSchemas.testkit';

const OUT = path.join(path.sep, 'out');

const row = (over: Partial<CliQueueItem> & Pick<CliQueueItem, 'itemId' | 'state'>): CliQueueItem => ({
  progress: 0,
  kind: 'screen',
  source: 'yanhekt',
  yanhe2: null,
  name: 'screen_课程-第1讲',
  sessionId: '850101',
  courseId: '70101',
  courseTitle: '课程',
  sessionTitle: '第1讲',
  addedAt: 0,
  completedAt: null,
  extraction: null,
  ...over,
});

/** A Download panel the command talks to, with the bridge calls it makes. */
function fakeApp(items: CliQueueItem[], signedIn = true) {
  const listeners = new Map<string, (update: CliDownloadUpdate) => void>();
  const latest = new Map<string, CliDownloadUpdate>();
  const calls: Array<{ method: string; params: unknown }> = [];
  const output = { out: [] as string[], info: [] as string[] };
  const abort = new AbortController();

  const answer = <M extends keyof CliControlMethods>(method: M, params: CliControlMethods[M]['params']): unknown => {
    calls.push({ method, params });
    switch (method) {
      case 'signInState':
        return { signedIn };
      case 'listDownloads':
        return { items };
      case 'followDownloads':
        return (params as { itemIds: string[] }).itemIds.map((id) => {
          const item = items.find((i) => i.itemId === id)!;
          return { itemId: id, state: item.state, progress: item.progress, extraction: item.extraction };
        });
      case 'changeDownloads': {
        const { action, itemIds } = params as CliControlMethods['changeDownloads']['params'];
        return itemIds.map((id) => {
          const item = items.find((i) => i.itemId === id)!;
          if (action === 'cancel' && item.state === 'queued') return { itemId: id, changed: true, state: 'removed' };
          if (action === 'cancel' && item.state === 'downloading') return { itemId: id, changed: true, state: 'error' };
          if (action === 'retry' && item.state === 'error') return { itemId: id, changed: true, state: 'queued' };
          return { itemId: id, changed: false, state: item.state };
        });
      }
      case 'changeExtractions': {
        const { action, itemIds } = params as CliControlMethods['changeExtractions']['params'];
        return itemIds.map((id) => {
          const item = items.find((i) => i.itemId === id)!;
          const e = item.extraction;
          if (action === 'cancel' && e && (e.state === 'pending' || e.state === 'extracting')) {
            return { itemId: id, changed: true, extraction: { ...e, state: 'cancelled' } };
          }
          if (action === 'cancel_ai' && e?.postProcessing?.aiCancellable) {
            return { itemId: id, changed: true, extraction: { ...e, postProcessing: { ...e.postProcessing, aiCancellable: false, aiCancelRequested: true } } };
          }
          return { itemId: id, changed: false, extraction: e };
        });
      }
      case 'clearDownloads':
        return { removed: items.filter((i) => i.state === 'completed' || i.state === 'error').length };
      default:
        throw new Error(method);
    }
  };

  const ctx = {
    configService: {
      getConfig: () => ({ outputDirectory: OUT, accounts: [] }),
      getAuthToken: () => (signedIn ? 'token' : ''),
    },
    apiClient: {},
    renderer: {
      request: async (method: keyof CliControlMethods, params: never) => answer(method, params),
      seedDownload: (update: CliDownloadUpdate) => latest.set(update.itemId, update),
      watchDownload: (itemId: string, onUpdate: (update: CliDownloadUpdate) => void) => {
        listeners.set(itemId, onUpdate);
        const current = latest.get(itemId);
        if (current) onUpdate(current);
        return () => listeners.delete(itemId);
      },
      onReset: () => () => {},
    },
    term: {
      info: (text: string) => output.info.push(text),
      status: () => {},
      endStatusLine: () => {},
      out: (text: string) => output.out.push(text),
    },
    signal: abort.signal,
  } as unknown as AppCommandContext;

  const emit = (update: CliDownloadUpdate): void => listeners.get(update.itemId)?.(update);
  return { ctx, calls, output, emit, abort, listeners };
}

const input = (positionals: string[], options: Record<string, string | true> = {}, json = true): CommandInput => ({
  program: 'autoslides',
  positionals,
  options,
  json,
});

const serve = (positionals: string[], app: ReturnType<typeof fakeApp>, options: Record<string, string | true> = {}, json = true) =>
  appDownloadsCommand.serve(input(positionals, options, json), app.ctx);

describe('autoslides downloads', () => {
  it('never takes a number for a Yanhe 2.0 id', async () => {
    const items = [row({ itemId: 'y', state: 'queued', sessionId: '', source: 'yanhe2', yanhe2: { courseId: '9001', sessionId: '850199' } })];
    await expect(appDownloadsCommand.serve({ program: 'autoslides', positionals: ['list', '850199'], options: {}, json: true }, fakeApp(items).ctx)).rejects.toMatchObject({ code: 'not_found' });
  });

  const queue = (): CliQueueItem[] => [
    row({ itemId: 'a', state: 'completed', progress: 100, completedAt: Date.UTC(2026, 9, 1), filePath: path.join(path.sep, 'then', 'screen_课程-第1讲__c70101s850101.mp4') }),
    row({ itemId: 'b', state: 'downloading', progress: 40, kind: 'camera', name: 'camera_课程-第1讲' }),
    row({ itemId: 'c', state: 'error', error: 'Cancelled by user', sessionId: '850102', sessionTitle: '第2讲' }),
    row({ itemId: 'd', state: 'error', error: 'HTTP 403', sessionId: '850103', kind: 'audio', name: 'audio_课程-第3讲' }),
  ];

  it('lists the panel with the files written and the app\'s words for each state', async () => {
    const app = fakeApp(queue());
    const { data } = await serve([], app);
    expectMatchesSchema(appDownloadsCommand.dataSchema, data);
    const items = (data as { items: Array<Record<string, unknown>> }).items;
    expect(items.map((i) => [i.item_id, i.status])).toEqual([
      ['a', 'completed'],
      ['b', 'downloading'],
      ['c', 'cancelled'],
      ['d', 'failed'],
    ]);
    // The folder the download used, not today's setting; nothing until a file exists.
    expect(items[0].path).toBe(path.join(path.sep, 'then', 'screen_课程-第1讲__c70101s850101.mp4'));
    expect(items[0].completed_at).toBe('2026-10-01T00:00:00.000Z');
    expect(items[1].path).toBeNull();
    expect(items[3].path).toBeNull();
    expect(items[2].error).toBeUndefined();
    expect(items[3].error).toBe('HTTP 403');
  });

  it('lists one session when given its id or link', async () => {
    const app = fakeApp(queue());
    const { data } = await serve(['https://www.yanhekt.cn/session/850101'], app);
    expect((data as { items: Array<{ item_id: string }> }).items.map((i) => i.item_id)).toEqual(['a', 'b']);
    await expect(serve(['999'], app)).rejects.toMatchObject({ code: 'not_found' });
    await expect(serve(['stauts'], app)).rejects.toMatchObject({ code: 'usage' });
  });

  it('works while signed out, except retry, which downloads again', async () => {
    const app = fakeApp(queue(), false);
    expect(((await serve([], app)).data as { items: unknown[] }).items).toHaveLength(4);
    await expect(serve(['cancel', 'b'], app)).resolves.toBeDefined();
    await expect(serve(['retry', 'c'], app)).rejects.toBeInstanceOf(CliError);
    await expect(serve(['retry', 'c'], app)).rejects.toMatchObject({ code: 'sign_in_required' });
  });

  it('keeps stdout for the one JSON answer when waiting with --json', async () => {
    const app = fakeApp(queue());
    const pending = serve(['wait'], app);
    for (let i = 0; i < 20 && !app.listeners.has('b'); i++) await Promise.resolve();
    app.emit({ itemId: 'b', state: 'completed', progress: 100, filePath: path.join(OUT, 'camera_课程-第1讲__c70101s850101.mp4'), extraction: null });
    const result = await pending;
    expect(app.output.out).toEqual([]);
    expect((result.data as { items: Array<{ status: string; path: string }> }).items).toMatchObject([
      { status: 'completed', path: path.join(OUT, 'camera_课程-第1讲__c70101s850101.mp4') },
    ]);
  });

  it('waits for what is unfinished and prints the finished file', async () => {
    const app = fakeApp(queue());
    const pending = serve(['wait'], app, {}, false);
    for (let i = 0; i < 20 && !app.listeners.has('b'); i++) await Promise.resolve();
    app.emit({ itemId: 'b', state: 'downloading', progress: 80, extraction: null });
    app.emit({ itemId: 'b', state: 'completed', progress: 100, filePath: path.join(OUT, 'camera_课程-第1讲__c70101s850101.mp4'), extraction: null });
    const result = await pending;
    expect(app.calls.find((c) => c.method === 'followDownloads')?.params).toEqual({ itemIds: ['b'] });
    expect(result.error).toBeUndefined();
    expect((result.data as { items: Array<{ status: string }> }).items.map((i) => i.status)).toEqual(['completed']);
    expect(app.output.out).toEqual([path.join(OUT, 'camera_课程-第1讲__c70101s850101.mp4')]);
  });

  it('fails the wait when a row it waited for fails', async () => {
    const app = fakeApp(queue());
    const pending = serve(['wait', 'b'], app);
    for (let i = 0; i < 20 && !app.listeners.has('b'); i++) await Promise.resolve();
    app.emit({ itemId: 'b', state: 'error', progress: 0, error: 'HTTP 500', extraction: null });
    const result = await pending;
    expect(result.error?.code).toBe('failed');
    expect(result.error?.message).toContain('HTTP 500');
  });

  it('answers at once when nothing is downloading', async () => {
    const app = fakeApp([row({ itemId: 'a', state: 'completed', progress: 100 })]);
    const result = await serve(['wait'], app);
    expect(result.text).toBe('Nothing is downloading.');
    expect(app.calls.some((c) => c.method === 'followDownloads')).toBe(false);
  });

  it('cancels named rows and says which had already finished', async () => {
    const app = fakeApp(queue());
    const result = await serve(['cancel', '850101'], app);
    expectMatchesSchema(appDownloadsCommand.dataSchema, result.data);
    expect(app.calls.find((c) => c.method === 'changeDownloads')?.params).toEqual({ action: 'cancel', itemIds: ['a', 'b'] });
    const items = (result.data as { items: Array<{ item_id: string; status: string; changed: boolean }> }).items;
    expect(items.map((i) => [i.item_id, i.status, i.changed])).toEqual([
      ['a', 'completed', false],
      ['b', 'cancelled', true],
    ]);
    expect(result.text).toBe('Cancelled: 1 (1 had already finished).');
  });

  it('retries every failed or cancelled row with --all', async () => {
    const app = fakeApp(queue());
    const result = await serve(['retry'], app, { all: true });
    expect(app.calls.find((c) => c.method === 'changeDownloads')?.params).toEqual({ action: 'retry', itemIds: ['c', 'd'] });
    expect(result.text).toBe('Queued again: 2.');
  });

  it('refuses a cancel or retry that names nothing, and --all where it does not apply', async () => {
    const app = fakeApp(queue());
    await expect(serve(['cancel'], app)).rejects.toMatchObject({ code: 'usage' });
    await expect(serve(['retry', 'c'], app, { all: true })).rejects.toMatchObject({ code: 'usage' });
    await expect(serve(['wait'], app, { all: true })).rejects.toMatchObject({ code: 'usage' });
    await expect(serve(['clear', 'a'], app)).rejects.toMatchObject({ code: 'usage' });
    expect(app.calls).toEqual([]);
  });

  it('clears finished and failed rows', async () => {
    const result = await serve(['clear'], fakeApp(queue()));
    expectMatchesSchema(appDownloadsCommand.dataSchema, result.data);
    expect(result.data).toEqual({ removed: 3 });
  });
});

describe('autoslides downloads and slide extraction', () => {
  const SLIDES = path.join(OUT, 'slides_课程_第1讲');
  const pp = { state: 'running' as const, phase: 'ai' as const, done: 12, total: 80, removed: { duplicates: 3, excluded: 1, ai: 4 }, failed: 0, aiCancellable: true, aiCancelRequested: false };
  const queue = (): CliQueueItem[] => [
    row({ itemId: 'a', state: 'completed', progress: 100, extraction: { state: 'extracting', progress: 42, slidesDir: SLIDES, postProcessing: null } }),
    row({ itemId: 'b', state: 'completed', progress: 100, sessionId: '850102', extraction: { state: 'post_processing', progress: 100, slidesDir: SLIDES, postProcessing: pp } }),
    row({ itemId: 'c', state: 'completed', progress: 100, sessionId: '850103', extraction: { state: 'completed', progress: 100, slidesDir: SLIDES, postProcessing: null } }),
    row({ itemId: 'd', state: 'downloading', progress: 10, kind: 'camera', sessionId: '850104' }),
  ];

  it('lists each row\'s extraction and post-processing', async () => {
    const result = await serve([], fakeApp(queue()), {}, false);
    expectMatchesSchema(appDownloadsCommand.dataSchema, result.data);
    const items = (result.data as { items: Array<{ extraction: unknown }> }).items;
    expect(items[1].extraction).toEqual({
      state: 'post_processing',
      progress: 100,
      slides_dir: SLIDES,
      post_processing: { state: 'running', phase: 'ai', done: 12, total: 80, removed: { duplicates: 3, excluded: 1, ai: 4 }, failed: 0, ai_cancellable: true, ai_cancel_requested: false },
    });
    expect(result.text).toContain('extracting 42%');
    expect(result.text).toContain('AI filtering 12/80');
  });

  it('waits for extractions too with --wait-extraction, printing the slides folder', async () => {
    const app = fakeApp(queue());
    const pending = serve(['wait'], app, { 'wait-extraction': true }, false);
    for (let i = 0; i < 20 && !app.listeners.has('d'); i++) await Promise.resolve();
    expect(app.calls.find((c) => c.method === 'followDownloads')?.params).toEqual({ itemIds: ['a', 'b', 'd'] });
    app.emit({ itemId: 'a', state: 'completed', progress: 100, extraction: { state: 'completed', progress: 100, slidesDir: SLIDES, postProcessing: null } });
    app.emit({ itemId: 'b', state: 'completed', progress: 100, extraction: { state: 'completed', progress: 100, slidesDir: SLIDES, postProcessing: { ...pp, state: 'completed', phase: null, aiCancellable: false } } });
    app.emit({ itemId: 'd', state: 'completed', progress: 100, filePath: path.join(OUT, 'camera.mp4'), extraction: null });
    const result = await pending;
    expect(result.error).toBeUndefined();
    // The two already downloaded print only their slides; the camera row its file.
    expect(app.output.out).toEqual([SLIDES, SLIDES, path.join(OUT, 'camera.mp4')]);
  });

  it('fails a wait with extraction_failed when an extraction it waited for fails', async () => {
    const app = fakeApp(queue());
    const pending = serve(['wait', 'a'], app, { 'wait-extraction': true });
    for (let i = 0; i < 20 && !app.listeners.has('a'); i++) await Promise.resolve();
    app.emit({ itemId: 'a', state: 'completed', progress: 100, extraction: { state: 'error', progress: 42, error: 'extractor crashed', slidesDir: null, postProcessing: null } });
    const result = await pending;
    expect(result.error?.code).toBe('extraction_failed');
    expect(result.error?.message).toContain('extractor crashed');
  });

  it('cancels an extraction as the extraction strip\'s Cancel does', async () => {
    const app = fakeApp(queue());
    const result = await serve(['cancel', 'a', 'c'], app, { extraction: true }, false);
    expectMatchesSchema(appDownloadsCommand.dataSchema, result.data);
    expect(app.calls.find((c) => c.method === 'changeExtractions')?.params).toEqual({ action: 'cancel', itemIds: ['a', 'c'] });
    expect(app.calls.some((c) => c.method === 'changeDownloads')).toBe(false);
    const data = result.data as { target: string; items: Array<{ changed: boolean; extraction: { state: string } }> };
    expect(data.target).toBe('extraction');
    expect(data.items.map((i) => [i.changed, i.extraction.state])).toEqual([[true, 'cancelled'], [false, 'completed']]);
    expect(result.text).toBe('Cancelled extraction: 1 (1 had no extraction waiting or running).');
  });

  it('cancels AI filtering on every row that offers it with --ai-filter --all', async () => {
    const app = fakeApp(queue());
    const result = await serve(['cancel'], app, { 'ai-filter': true, all: true }, false);
    expect(app.calls.find((c) => c.method === 'changeExtractions')?.params).toEqual({ action: 'cancel_ai', itemIds: ['b'] });
    expect(result.text).toBe('Cancelled AI filtering: 1.');
  });

  it('refuses the extraction options where they do not apply', async () => {
    const app = fakeApp(queue());
    await expect(serve(['list'], app, { 'wait-extraction': true })).rejects.toMatchObject({ code: 'usage' });
    await expect(serve(['retry', 'a'], app, { extraction: true })).rejects.toMatchObject({ code: 'usage' });
    await expect(serve(['cancel', 'a'], app, { extraction: true, 'ai-filter': true })).rejects.toMatchObject({ code: 'usage' });
    expect(app.calls).toEqual([]);
  });
});
