import { ipcMain } from 'electron';
import { formatSessionLookupProblem } from '@common/sessionLookupProblem';
import { YanhektLookupError } from '@main/platform/apiClient';
import type { DevApiRequest } from '@common/devApi';
import type { IpcServices } from './types';

export function registerApiIpcHandlers(services: IpcServices): void {
  const { apiClient, courseLookup, courseIndex, courseIndexUpdater, devApiConsole } = services;

  // Developer → API. The console refuses unless developer mode is on.
  ipcMain.handle('api:devSend', async (_event, request: DevApiRequest) => devApiConsole.send(request));

  // Course index search in one term (Settings → General → Search picks the source).
  ipcMain.handle('api:searchCourseIndex', async (_event, token: unknown, term: unknown, keyword: unknown, page?: unknown, pageSize?: unknown) => {
    const signedIn = typeof token === 'string' && token ? token : null;
    return courseLookup.search(String(term), String(keyword ?? ''), Number(page) || 1, Math.min(Number(pageSize) || 16, 100), signedIn);
  });

  // Settings: what the course index on this computer holds, and its updates.
  const indexStatus = async () => {
    const [terms, generatedAt, update] = await Promise.all([
      courseIndex.terms(),
      courseIndex.generatedAt(),
      courseIndexUpdater.getState(),
    ]);
    return { hasKey: courseIndex.identity !== null, terms, generatedAt, ...update };
  };
  ipcMain.handle('courseIndex:getStatus', indexStatus);
  ipcMain.handle('courseIndex:update', async () => {
    await courseIndexUpdater.check();
    return indexStatus();
  });

  ipcMain.handle('api:getPersonalLiveList', async (_event, token: string, page?: number, pageSize?: number) => {
    return await apiClient.getPersonalLiveList(token, page, pageSize);
  });

  ipcMain.handle('api:searchLiveList', async (_event, token: string, keyword: string, page?: number, pageSize?: number) => {
    return await apiClient.searchLiveList(token, keyword, page, pageSize);
  });

  ipcMain.handle('api:getCourseList', async (_event, token: string, options: Record<string, unknown>) => {
    return await apiClient.getCourseList(token, options);
  });

  ipcMain.handle('api:getPersonalCourseList', async (_event, token: string, options: Record<string, unknown>) => {
    return await apiClient.getPersonalCourseList(token, options);
  });

  ipcMain.handle('api:getCourseNames', async (_event, courseId: string, token: string) => {
    return await apiClient.getCourseNames(courseId, token);
  });

  ipcMain.handle('api:getLiveDetail', async (_event, liveId: string, token: string) => {
    return await apiClient.getLiveDetail(String(liveId), token);
  });

  ipcMain.handle('api:getCourseDetail', async (_event, courseId: string, token: string) => {
    return await apiClient.getCourseDetailIfAvailable(String(courseId), token);
  });

  ipcMain.handle('api:getCourseInfo', async (_event, courseId: string, token: string) => {
    return await apiClient.getCourseInfo(courseId, token);
  });

  ipcMain.handle('api:getVideoAssets', async (_event, videoId: string, token: string, courseId?: string) => {
    return apiClient.getVideoAssets(videoId, token, typeof courseId === 'string' && courseId ? courseId : undefined);
  });

  ipcMain.handle('api:getSessionDownloadInfo', async (_event, sessionId: string, token: string) => {
    try {
      return await apiClient.getSessionDownloadInfo(sessionId, token);
    } catch (error: unknown) {
      // IPC keeps only the message; the marker carries the kind across.
      if (error instanceof YanhektLookupError) throw new Error(formatSessionLookupProblem(error.kind, error.message));
      throw error;
    }
  });

  ipcMain.handle('api:getSessionProgress', async (_event, sessionId: string, token: string, courseId?: string) => {
    return apiClient.getSessionProgress(sessionId, token, courseId);
  });

  ipcMain.handle('api:reportSessionProgress', async (_event, sessionId: string, seconds: number, token: string) => {
    return apiClient.reportSessionProgress(sessionId, seconds, token);
  });

  ipcMain.handle('api:getAvailableSemesters', async () => {
    return await apiClient.getAvailableSemesters();
  });
}
