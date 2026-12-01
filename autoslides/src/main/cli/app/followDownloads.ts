// Wait for items in the app's Download panel to end, showing their progress on
// the client's status line. Shared by `download` and `yanhe2 download` (what
// they just queued) and `downloads wait` (what is already there). With
// `untilExtracted` an item is waited for until the slide extraction after its
// download settles too.
import { isExtractionActive, isFinalDownloadState, type CliDownloadUpdate } from '@common/cliControl';
import { extractionRow, extractionStatusLine } from './extraction';
import type { AppCommandContext } from './types';

export interface Followed {
  itemId: string;
  /** What the status line calls it when it is the only one: `screen`, `camera`… */
  label: string;
}

export interface FollowHandlers<F extends Followed> {
  /** One item's download ended (completed, failed, removed). Called once per item. */
  onEnd: (followed: F, update: CliDownloadUpdate) => void;
  /**
   * With `untilExtracted`: the extraction after an item's completed download
   * settled (completed, failed, cancelled). Called once, only for an item that
   * had an extraction.
   */
  onExtracted?: (followed: F, update: CliDownloadUpdate) => void;
  /** The renderer went away with items still running; `reason` says why. */
  onReset: (reason: string) => void;
}

export interface FollowOptions {
  /** Wait for each item's extraction too, not only its download. */
  untilExtracted?: boolean;
}

/**
 * Resolves when every item has ended, the client leaves (Ctrl-C) or the
 * renderer goes away. Items should already be seeded on the bridge
 * (`RendererBridge.seedDownload`) and followed by the renderer.
 */
export function followDownloads<F extends Followed>(
  following: readonly F[],
  ctx: AppCommandContext,
  handlers: FollowHandlers<F>,
  options: FollowOptions = {},
): Promise<void> {
  const untilExtracted = options.untilExtracted === true;
  return new Promise((resolve) => {
    const progress = new Map<string, CliDownloadUpdate>();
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

    const downloadLine = (update: CliDownloadUpdate, label: string): string =>
      update.state === 'queued' ? `Waiting in the download list (${label})…`
      : update.state === 'processing' ? `Merging ${label}…`
      : `Downloading ${label}  ${update.progress}%`;

    const render = (): void => {
      const states = following.map((f) => progress.get(f.itemId)).filter((u): u is CliDownloadUpdate => !!u);
      if (following.length === 1) {
        const [only] = states;
        if (!only) return;
        const { label } = following[0];
        ctx.term.status(
          isFinalDownloadState(only.state) ? extractionStatusLine(extractionRow(only.extraction), label) : downloadLine(only, label)
        );
        return;
      }
      const downloading = states.filter((u) => !isFinalDownloadState(u.state));
      const done = following.length - left;
      if (downloading.length > 0 || states.length < following.length) {
        const percent = Math.floor(states.reduce((sum, u) => sum + u.progress, 0) / following.length);
        ctx.term.status(`Downloading  ${done}/${following.length} finished  ${percent}%`);
        return;
      }
      // Every download is over: what is left is extraction.
      const running = states.find((u) => isExtractionActive(u) && u.extraction?.state !== 'pending') ?? states.find(isExtractionActive);
      const label = following.find((f) => f.itemId === running?.itemId)?.label ?? 'screen';
      const line = running ? extractionStatusLine(extractionRow(running.extraction), label) : 'Extracting slides…';
      ctx.term.status(`${done}/${following.length} finished  ${line}`);
    };

    for (const f of following) {
      let downloadEnded = false;
      let settled = false;
      stops.push(
        ctx.renderer.watchDownload(f.itemId, (update) => {
          if (settled || closed) return;
          progress.set(f.itemId, update);
          if (!downloadEnded) {
            if (!isFinalDownloadState(update.state)) {
              render();
              return;
            }
            downloadEnded = true;
            ctx.term.endStatusLine();
            handlers.onEnd(f, update);
          }
          if (untilExtracted && isExtractionActive(update)) {
            render();
            return;
          }
          settled = true;
          left -= 1;
          if (untilExtracted && update.state === 'completed' && update.extraction) {
            ctx.term.endStatusLine();
            handlers.onExtracted?.(f, update);
          }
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
    // Already gone before the listener was added (or while the watchers were
    // being registered): an abort event will not come again.
    if (ctx.signal.aborted || left === 0) queueMicrotask(close);
  });
}
