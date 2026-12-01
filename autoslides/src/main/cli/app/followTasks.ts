// Wait for tasks in the app's Task panel to settle (the task, then the
// post-processing after it), showing their progress on the client's status
// line. Shared by `extract`, `yanhe2 extract` and `tasks wait`.
import { isTaskSettled, type CliTaskItem, type CliTaskUpdate } from '@common/cliControl';
import { taskFields, taskStatusLine } from './taskRows';
import type { AppCommandContext } from './types';

export interface FollowedTask {
  taskId: string;
  kind: CliTaskItem['kind'];
  /** What the status line calls it when it is the only one. */
  label: string;
}

export interface TaskFollowHandlers<F extends FollowedTask> {
  /** One task settled (completed and post-processed, failed, removed). Called once per task. */
  onSettled: (followed: F, update: CliTaskUpdate) => void;
  /** The renderer went away with tasks unsettled; `reason` says why. */
  onReset: (reason: string) => void;
}

/**
 * Resolves when every task has settled, the client leaves (Ctrl-C) or the
 * renderer goes away. Tasks should already be seeded on the bridge
 * (`RendererBridge.seedTask`) and followed by the renderer.
 */
export function followTasks<F extends FollowedTask>(
  following: readonly F[],
  ctx: AppCommandContext,
  handlers: TaskFollowHandlers<F>,
): Promise<void> {
  return new Promise((resolve) => {
    const progress = new Map<string, CliTaskUpdate>();
    const stops: Array<() => void> = [];
    let left = following.length;
    let closed = false;

    const close = (): void => {
      if (closed) return;
      closed = true;
      stops.forEach((stop) => stop());
      ctx.signal.removeEventListener('abort', close);
      ctx.term.endStatusLine();
      resolve();
    };

    const render = (): void => {
      const unsettled = following.filter((f) => {
        const update = progress.get(f.taskId);
        return update && !isTaskSettled(update);
      });
      // The one doing something speaks for the rest; else the first still waiting.
      const shown =
        unsettled.find((f) => progress.get(f.taskId)?.state !== 'queued') ?? unsettled[0];
      if (!shown) return;
      const line = taskStatusLine(taskFields(progress.get(shown.taskId)!), shown.kind, shown.label);
      if (following.length === 1) ctx.term.status(line);
      else ctx.term.status(`${following.length - left}/${following.length} finished  ${line}`);
    };

    for (const f of following) {
      let settled = false;
      stops.push(
        ctx.renderer.watchTask(f.taskId, (update) => {
          if (settled || closed) return;
          progress.set(f.taskId, update);
          if (!isTaskSettled(update)) {
            render();
            return;
          }
          settled = true;
          left -= 1;
          ctx.term.endStatusLine();
          handlers.onSettled(f, update);
          // After the loop, so every watcher is registered before any stops.
          if (left === 0) queueMicrotask(close);
          else render();
        })
      );
    }

    stops.push(
      ctx.renderer.onReset((reason) => {
        handlers.onReset(reason);
        close();
      })
    );
    ctx.signal.addEventListener('abort', close);
    if (ctx.signal.aborted || left === 0) queueMicrotask(close);
  });
}
