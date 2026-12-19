import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isDownloaded, isUnfinishedVideo } from './unfinishedVideo';

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(tmpdir(), 'unfinished-video-')); });
afterEach(() => rm(dir, { recursive: true, force: true }));

const put = async (name: string, seconds: number): Promise<string> => {
  const file = path.join(dir, name);
  await writeFile(file, 'x');
  await utimes(file, seconds, seconds);
  return file;
};

describe('unfinished video', () => {
  it('is an mp4 at least as new as the concat list beside it', async () => {
    const video = await put('a.mp4', 2000);
    await put('a.concat', 1000);
    expect(isUnfinishedVideo(video)).toBe(true);
    expect(isDownloaded(video)).toBe(false);
    await put('a.concat', 2000);
    expect(isUnfinishedVideo(video)).toBe(true);
  });

  it('is not an earlier whole video beside the list of a run that stopped before its merge', async () => {
    const video = await put('a.mp4', 1000);
    await put('a.concat', 2000);
    expect(isDownloaded(video)).toBe(true);
  });

  it('is not a video with no list, a missing one, or another kind of file', async () => {
    expect(isDownloaded(await put('a.mp4', 1000))).toBe(true);
    await put('b.concat', 1000);
    expect(isUnfinishedVideo(path.join(dir, 'b.mp4'))).toBe(false);
    expect(isDownloaded(path.join(dir, 'b.mp4'))).toBe(false);
    expect(isDownloaded(await put('b.aac', 2000))).toBe(true);
  });
});
