import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CliControlMethods, CliTaskItem, CliTaskUpdate } from '@common/cliControl';
import type { CommandInput } from '../types';
import { expectMatchesSchema } from '../dataSchemas.testkit';
import { appTasksCommand } from './tasks';
import type { AppCommandContext } from './types';

const SLIDES = path.join(path.sep, 'out', 'slides_课程_第1讲');
const pp = { state: 'running' as const, phase: 'ai' as const, done: 4, total: 20, removed: { duplicates: 1, excluded: 0, ai: 2 }, failed: 0, aiCancellable: true, aiCancelRequested: false };

const task = (over: Partial<CliTaskItem> & Pick<CliTaskItem, 'taskId' | 'state'>): CliTaskItem => ({
  progress: 0,
  slidesDir: null,
  postProcessing: null,
  kind: 'playback',
  source: 'yanhekt',
  yanhe2: null,
  sessionId: '850101',
  courseId: '70101',
  courseTitle: '课程',
  sessionTitle: '第1讲',
  addedAt: 0,
  completedAt: null,
  ...over,
});

function fakeApp(items: CliTaskItem[], running = false) {
  const listeners = new Map<string, (update: CliTaskUpdate) => void>();
  const latest = new Map<string, CliTaskUpdate>();
  const calls: Array<{ method: string; params: unknown }> = [];
  const output = { out: [] as string[], info: [] as string[] };
  const ctx = {
    configService: { getConfig: () => ({ outputDirectory: '/out', accounts: [] }), getAuthToken: () => 'token' },
    renderer: {
      request: async (method: keyof CliControlMethods, params: unknown) => {
        calls.push({ method, params });
        switch (method) {
          case 'signInState':
            return { signedIn: true };
          case 'listTasks':
            return { items, running };
          case 'runTasks':
            return { running: (params as { action: string }).action === 'start' };
          case 'followTasks':
            return (params as { taskIds: string[] }).taskIds.map((id) => items.find((i) => i.taskId === id)!);
          case 'changeTasks': {
            const { action, taskIds } = params as CliControlMethods['changeTasks']['params'];
            return taskIds.map((id) => {
              const t = items.find((i) => i.taskId === id)!;
              if (action === 'remove' && t.state !== 'in_progress') return { taskId: id, changed: true, task: { ...t, state: 'removed' } };
              if (action === 'cancel_ai' && t.postProcessing?.aiCancellable) {
                return { taskId: id, changed: true, task: { ...t, postProcessing: { ...t.postProcessing, aiCancellable: false, aiCancelRequested: true } } };
              }
              return { taskId: id, changed: false, task: t };
            });
          }
          case 'clearTasks':
            return { removed: 1 };
          default:
            throw new Error(method);
        }
      },
      seedTask: (update: CliTaskUpdate) => latest.set(update.taskId, update),
      watchTask: (taskId: string, onUpdate: (update: CliTaskUpdate) => void) => {
        listeners.set(taskId, onUpdate);
        const current = latest.get(taskId);
        if (current) onUpdate(current);
        return () => listeners.delete(taskId);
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
  const emit = (update: CliTaskUpdate): void => listeners.get(update.taskId)?.(update);
  return { ctx, calls, output, emit, listeners };
}

const serve = (positionals: string[], app: ReturnType<typeof fakeApp>, options: Record<string, string | true> = {}, json = true) =>
  appTasksCommand.serve({ program: 'autoslides', positionals, options, json } as CommandInput, app.ctx);

const queue = (): CliTaskItem[] => [
  task({ taskId: 'a', state: 'completed', progress: 100, slidesDir: SLIDES, postProcessing: pp }),
  task({ taskId: 'b', state: 'in_progress', progress: 30, sessionId: '850102' }),
  task({ taskId: 'c', state: 'queued', sessionId: '', source: 'yanhe2', yanhe2: { courseId: '9001', sessionId: '9101' }, kind: 'server_slides' }),
  task({ taskId: 'd', state: 'error', error: 'no video', sessionId: '850104' }),
];

describe('autoslides tasks', () => {
  it('lists the panel, with each task\'s slides and post-processing', async () => {
    const result = await serve([], fakeApp(queue()), {}, false);
    expectMatchesSchema(appTasksCommand.dataSchema, result.data);
    const data = result.data as { running: boolean; items: Array<Record<string, unknown>> };
    expect(data.items.map((i) => [i.task_id, i.status])).toEqual([['a', 'completed'], ['b', 'in_progress'], ['c', 'queued'], ['d', 'failed']]);
    expect(data.items[0]).toMatchObject({ slides_dir: SLIDES, post_processing: { phase: 'ai', done: 4, total: 20, ai_cancellable: true } });
    expect(result.text).toContain('AI filtering 4/20');
    expect(result.text).toContain('extracting 30%');
    // Only a server-slides save waits, which needs no Start.
    expect(result.text).not.toContain('The queue is paused.');
  });

  it('starts and pauses the queue', async () => {
    const app = fakeApp(queue());
    expect((await serve(['start'], app)).data).toEqual({ action: 'start', running: true });
    expect((await serve(['pause'], app)).data).toEqual({ action: 'pause', running: false });
    expect(app.calls.filter((c) => c.method === 'runTasks').map((c) => c.params)).toEqual([{ action: 'start' }, { action: 'pause' }]);
  });

  it('waits for what is unsettled, post-processing included, and prints each slides folder', async () => {
    const app = fakeApp(queue(), true);
    const pending = serve(['wait'], app, {}, false);
    for (let i = 0; i < 20 && !app.listeners.has('c'); i++) await Promise.resolve();
    expect(app.calls.find((c) => c.method === 'followTasks')?.params).toEqual({ taskIds: ['a', 'b', 'c'] });
    app.emit({ taskId: 'a', state: 'completed', progress: 100, slidesDir: SLIDES, postProcessing: { ...pp, state: 'completed', phase: null, aiCancellable: false } });
    app.emit({ taskId: 'b', state: 'completed', progress: 100, slidesDir: '/out/b', postProcessing: null });
    app.emit({ taskId: 'c', state: 'error', progress: 0, error: 'Yanhe 2.0 did not answer', slidesDir: null, postProcessing: null });
    const result = await pending;
    expect(app.output.out).toEqual([SLIDES, '/out/b']);
    expect(result.error?.code).toBe('extraction_failed');
  });

  it('removes what the panel lets it remove, never a running task', async () => {
    const app = fakeApp(queue());
    const result = await serve(['remove', 'b', 'd'], app, {}, false);
    expectMatchesSchema(appTasksCommand.dataSchema, result.data);
    expect((result.data as { items: Array<{ changed: boolean }> }).items.map((i) => i.changed)).toEqual([false, true]);
    expect(result.text).toBe('Removed: 1 (1 running; pause first).');
  });

  it('cancels AI filtering on every task that offers it', async () => {
    const app = fakeApp(queue());
    const result = await serve(['cancel'], app, { 'ai-filter': true, all: true }, false);
    expect(app.calls.find((c) => c.method === 'changeTasks')?.params).toEqual({ action: 'cancel_ai', taskIds: ['a'] });
    expect(result.text).toBe('Cancelled AI filtering: 1.');
  });

  it('refuses what the panel has no button for', async () => {
    const app = fakeApp(queue());
    await expect(serve(['cancel', 'b'], app)).rejects.toMatchObject({ code: 'usage' });
    await expect(serve(['start', 'b'], app)).rejects.toMatchObject({ code: 'usage' });
    await expect(serve(['list'], app, { 'ai-filter': true })).rejects.toMatchObject({ code: 'usage' });
    await expect(serve(['remove'], app)).rejects.toMatchObject({ code: 'usage' });
    expect(app.calls).toEqual([]);
  });
});
