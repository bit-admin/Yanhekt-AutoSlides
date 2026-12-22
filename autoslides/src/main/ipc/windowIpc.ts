import { ipcMain, BrowserWindow } from 'electron';
import type { IpcServices } from './types';

export function registerWindowIpcHandlers(services: IpcServices): void {
  const { windowManager } = services;

  // The renderer pushes whether tasks/downloads/post-processing are active so
  // the main process can warn before the window is closed or the app quits.
  ipcMain.handle('window:setBusyState', async (_event, busy: boolean) => {
    windowManager.setAppBusy(Boolean(busy));
    return { success: true };
  });

  ipcMain.handle('window:minimize', async () => {
    const focusedWindow = BrowserWindow.getFocusedWindow();
    if (focusedWindow) {
      focusedWindow.minimize();
      return { success: true };
    }
    return { success: false, error: 'No focused window' };
  });

  ipcMain.handle('window:maximize', async () => {
    const focusedWindow = BrowserWindow.getFocusedWindow();
    if (focusedWindow) {
      if (focusedWindow.isMaximized()) {
        focusedWindow.unmaximize();
      } else {
        focusedWindow.maximize();
      }
      return { success: true, isMaximized: focusedWindow.isMaximized() };
    }
    return { success: false, error: 'No focused window' };
  });

  ipcMain.handle('window:close', async () => {
    const focusedWindow = BrowserWindow.getFocusedWindow();
    if (focusedWindow) {
      focusedWindow.close();
      return { success: true };
    }
    return { success: false, error: 'No focused window' };
  });

  // Asked while the page loads, when the window may not have focus yet.
  ipcMain.handle('window:isMaximized', (event): boolean =>
    BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false);
}
