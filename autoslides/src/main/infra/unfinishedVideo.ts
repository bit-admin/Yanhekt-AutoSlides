import fs from 'node:fs';

const modifiedAt = (filePath: string): number | null =>
  fs.statSync(filePath, { throwIfNoEntry: false })?.mtimeMs ?? null;

/**
 * Whether an `.mp4` is what a cut-off FFmpeg merge left behind. An HLS download
 * writes its `.concat` list before the merge and deletes it first thing after,
 * so a video newer than a list still beside it was never finished. One older
 * than the list is an earlier download's, still whole: a later run stopped
 * before its merge.
 */
export function isUnfinishedVideo(filePath: string): boolean {
  if (!filePath.endsWith('.mp4')) return false;
  const list = modifiedAt(`${filePath.slice(0, -'.mp4'.length)}.concat`);
  if (list === null) return false;
  const video = modifiedAt(filePath);
  return video !== null && video >= list;
}

/** Whether a download's file is on disk and whole. */
export function isDownloaded(filePath: string): boolean {
  return fs.existsSync(filePath) && !isUnfinishedVideo(filePath);
}
