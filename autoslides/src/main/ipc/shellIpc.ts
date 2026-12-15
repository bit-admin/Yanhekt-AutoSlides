import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { CommunityWindow } from '@main/platform/communityWindow';
import { createLogger } from '@main/infra/logger';
import { supportFormUrl, webAppSignInUrl } from '@main/platform/webAppLink';
import type { IpcServices } from './types';
const log = createLogger('ShellIpc');

// Schemes the renderer legitimately opens: web links (release notes, GitHub,
// docs, Yanhekt SSO, Copilot device-flow) and the feedback mailto link.
// Anything else (file:, javascript:, app protocols) is rejected — a renderer
// bug or injected content must not be able to launch arbitrary handlers.
const ALLOWED_EXTERNAL_SCHEMES = new Set(['https:', 'http:', 'mailto:']);

// Fixed pane, opened through its own channel so the scheme allowlist above
// never has to admit `x-apple.systempreferences:`.
const MAC_FILES_AND_FOLDERS_PRIVACY_URL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders';

// URL-like (scheme://…) but not a Windows drive path like C:\.
function isUrlLike(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[a-zA-Z]:[\\/]/.test(value);
}

export function registerShellIpcHandlers({ configService }: Pick<IpcServices, 'configService'>): void {
  const community = new CommunityWindow();
  ipcMain.handle('shell:openCommunity', async (event) => {
    try {
      const parent = BrowserWindow.fromWebContents(event.sender);
      if (!parent) return { success: false, error: 'No parent window' };
      await community.open(parent);
      return { success: true };
    } catch (error) {
      log.error('Failed to open community:', error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  ipcMain.handle('shell:openExternal', async (_, url: string) => {
    try {
      const scheme = new URL(url).protocol;
      if (!ALLOWED_EXTERNAL_SCHEMES.has(scheme)) {
        log.warn('Blocked openExternal for disallowed scheme:', scheme, url);
        return { success: false, error: `Blocked URL scheme: ${scheme}` };
      }
      await shell.openExternal(url);
      return { success: true };
    } catch (error) {
      log.error('Failed to open external URL:', error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  // Built here, not in the renderer: the link may carry the Yanhe 2.0 JWT.
  ipcMain.handle('shell:openAutoSlidesWeb', async () => {
    try {
      await shell.openExternal(webAppSignInUrl(configService));
      return { success: true };
    } catch (error) {
      log.error('Failed to open AutoSlides Web:', error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  // Built here too: the link carries the Yanhekt token, for that page's one message.
  ipcMain.handle('shell:openSupport', async () => {
    try {
      await shell.openExternal(supportFormUrl(configService, {
        version: app.getVersion(),
        os: process.platform,
        arch: process.arch,
        electron: process.versions.electron ?? '',
      }));
      return { success: true };
    } catch (error) {
      log.error('Failed to open Contact Support:', error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  ipcMain.handle('shell:openPath', async (_, filePath: string) => {
    try {
      // openPath is for filesystem paths only — URLs go through openExternal.
      if (isUrlLike(filePath)) {
        log.warn('Blocked openPath for URL-like argument:', filePath);
        return { success: false, error: 'openPath expects a filesystem path' };
      }
      // shell.openPath reports failure via a non-empty result string, not a throw.
      const openError = await shell.openPath(filePath);
      if (openError) {
        log.error('Failed to open path:', openError);
        return { success: false, error: openError };
      }
      return { success: true };
    } catch (error) {
      log.error('Failed to open path:', error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });

  // macOS: System Settings → Privacy & Security → Files & Folders. No-op elsewhere.
  ipcMain.handle('shell:openPrivacySettings', async () => {
    if (process.platform !== 'darwin') return { success: false, error: 'Unsupported platform' };
    try {
      await shell.openExternal(MAC_FILES_AND_FOLDERS_PRIVACY_URL);
      return { success: true };
    } catch (error) {
      log.error('Failed to open privacy settings:', error);
      return { success: false, error: error instanceof Error ? error.message : 'Unknown error' };
    }
  });
}
