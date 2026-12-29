import { ipcMain } from 'electron';
import { playlistCloudCourse } from '@common/coursePlaylists';
import { encodeCourseTitle } from '@common/courseCloud';
import type { PinnedCourse } from '@common/types';
import type { IpcServices } from './types';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The renderer's course snapshots; null when one has no usable id. */
function coursesOf(value: unknown): PinnedCourse[] | null {
  if (!Array.isArray(value)) return null;
  const ok = value.every((c) =>
    c && typeof c === 'object' && typeof c.id === 'string' && typeof c.title === 'string' &&
    encodeCourseTitle(playlistCloudCourse({ ...c, position: 0 })) !== null);
  return ok ? (value as PinnedCourse[]) : null;
}

// Course playlists. Main writes the list and broadcasts config itself
// (`PlaylistService`), so these return as soon as the local change is made;
// sending it to the account's notes follows in the background. The sync at
// launch, sign-in and account switch runs with the pins' (`pins:sync`).
export function registerPlaylistsIpcHandlers({ playlistService }: IpcServices): void {
  ipcMain.handle('playlists:create', (_event, owner: unknown, name: unknown, courses: unknown) => {
    const list = coursesOf(courses);
    return list ? playlistService.create(text(owner), text(name), list) : { ok: false, reason: 'invalid_course' };
  });

  ipcMain.handle('playlists:rename', (_event, owner: unknown, id: unknown, name: unknown) =>
    playlistService.rename(text(owner), text(id), text(name)));

  ipcMain.handle('playlists:addCourse', (_event, owner: unknown, id: unknown, course: unknown) => {
    const list = coursesOf([course]);
    return list ? playlistService.addCourses(text(owner), text(id), list) : { ok: false, reason: 'invalid_course' };
  });

  ipcMain.handle('playlists:removeCourse', (_event, owner: unknown, id: unknown, key: unknown) =>
    playlistService.removeCourses(text(owner), text(id), [text(key)]));

  ipcMain.handle('playlists:moveCourse', (_event, owner: unknown, id: unknown, key: unknown, index: unknown) =>
    playlistService.moveCourse(text(owner), text(id), text(key), Number(index)));

  ipcMain.handle('playlists:remove', (_event, owner: unknown, id: unknown) =>
    playlistService.remove(text(owner), text(id)));

  ipcMain.handle('playlists:fillDetails', (_event, owner: unknown, id: unknown) =>
    playlistService.fillDetails(text(owner), text(id)));
}
