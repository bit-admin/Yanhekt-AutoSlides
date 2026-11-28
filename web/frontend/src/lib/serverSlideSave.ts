/**
 * Saving Yanhe 2.0 server slides as the lecture's slide folder, so they are
 * post-processed, reviewed and exported like an extraction of that lecture.
 * Web counterpart of the desktop's `yanhe2SlideImportService.save`.
 *
 * - The folder is the one extraction of this lecture writes (same name). One
 *   that already holds slides is replaced only when the user says so; nothing
 *   is mixed into it.
 * - Every image is fetched and converted before anything is written, so a
 *   failed download leaves the old folder as it was (all or nothing).
 * - Each JPEG becomes an indexed PNG (128 colors, the extraction's writer;
 *   full-color PNG if quantizing fails), named `Slide_<ms + index>.png` so
 *   they sort in slide order like a recorded extraction's.
 *
 * The steps that touch storage, the network or the page are injected, so the
 * order is tested without IndexedDB.
 */

export interface ServerSlideSaveDeps {
  /** The PNG bytes of one server slide, or null when it could not be had. */
  fetchAsPng(url: string): Promise<Blob | null>;
  /** How many active slides the folder holds now. */
  countActive(folder: string): Promise<number>;
  /** Whether the folder has any record at all (metadata, slides or trash). */
  folderExists(folder: string): Promise<boolean>;
  /** Ask before replacing `count` slides. True = replace. */
  confirmReplace(count: number): Promise<boolean>;
  /** Delete the folder with its slides, trash and metadata. */
  removeFolder(folder: string): Promise<void>;
  /** Write the folder's metadata (creates the folder). */
  recordMetadata(folder: string): Promise<void>;
  saveBlob(folder: string, filename: string, blob: Blob): Promise<boolean>;
  now(): number;
}

export type ServerSlideSaveResult = 'saved' | 'cancelled' | 'failed';

/** Images fetched at once. */
const CONCURRENCY = 4;
const ATTEMPTS = 3;

/** Run `task` over `items`, `limit` at a time, keeping the order of the results. */
async function mapLimited<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function fetchWithRetry(deps: ServerSlideSaveDeps, url: string): Promise<Blob | null> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const blob = await deps.fetchAsPng(url).catch(() => null);
    if (blob) return blob;
  }
  return null;
}

/**
 * `signal` stops a save until the first write (the user left the page); the
 * writes themselves are quick and always run to the end, so a folder is never
 * left half replaced.
 */
export async function saveServerSlides(
  folder: string,
  urls: string[],
  deps: ServerSlideSaveDeps,
  signal?: AbortSignal,
): Promise<ServerSlideSaveResult> {
  if (urls.length === 0) return 'failed';

  const existing = await deps.countActive(folder);
  if (existing > 0 && !(await deps.confirmReplace(existing))) return 'cancelled';
  if (signal?.aborted) return 'cancelled';

  const blobs = await mapLimited(urls, CONCURRENCY, (url) =>
    signal?.aborted ? Promise.resolve(null) : fetchWithRetry(deps, url),
  );
  if (signal?.aborted) return 'cancelled';
  if (blobs.some((blob) => !blob)) return 'failed';

  // A folder left with only trash or metadata is cleared too: nothing old may
  // come back through Restore.
  if (existing > 0 || (await deps.folderExists(folder))) await deps.removeFolder(folder);
  await deps.recordMetadata(folder);
  const base = deps.now();
  for (let index = 0; index < blobs.length; index++) {
    const written = await deps.saveBlob(folder, `Slide_${base + index}.png`, blobs[index] as Blob);
    if (!written) {
      await deps.removeFolder(folder);
      return 'failed';
    }
  }
  return 'saved';
}
