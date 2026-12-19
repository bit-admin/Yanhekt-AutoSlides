import { BrowserWindow, ipcMain, session } from 'electron';
import type { IpcServices } from './types';
import type { DevSsoControl, DevSsoStartRequest } from '@common/devSso';
import { broadcastConfig } from './broadcastConfig';
import { createLogger } from '@main/infra/logger';
import { decryptPassword, encryptPassword } from '@main/platform/passwordCipher';
import {
  SAVED_LOGIN_LIMITS,
  forgetSavedLogin,
  upsertSavedLogin,
} from '@main/platform/savedLogins';
const log = createLogger('AuthIpc');

export function registerAuthIpcHandlers(services: IpcServices): void {
  const { authService, apiClient, apiCredential, configService, devSsoLab } = services;

  // Whether our API blocked the active account (Settings → Authentication).
  // In memory only; pushed when it may have changed.
  const accountBlocked = () => apiCredential.isAccountBlocked(configService.getAuthToken());
  apiCredential.onAccountBlockedChange(() => {
    const blocked = accountBlocked();
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('auth:accountBlockedUpdate', blocked);
    }
  });
  ipcMain.handle('auth:accountBlocked', async () => accountBlocked());

  // Developer → SSO. The lab refuses unless developer mode is on, and pushes
  // its (already redacted) state to every window as the run moves.
  devSsoLab.subscribe((snapshot) => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) w.webContents.send('auth:devSsoUpdate', snapshot);
    }
  });
  ipcMain.handle('auth:devSsoState', async () => devSsoLab.snapshot());
  ipcMain.handle('auth:devSsoStart', async (_event, request: DevSsoStartRequest) => devSsoLab.start(request));
  ipcMain.handle('auth:devSsoControl', async (_event, action: DevSsoControl) => devSsoLab.control(action));
  ipcMain.handle('auth:devSsoSendSms', async (_event, decision: 'send' | 'skip') =>
    devSsoLab.sendSms(decision === 'skip' ? 'skip' : 'send'));
  ipcMain.handle('auth:devSsoSubmitCode', async (_event, code: string) => devSsoLab.submitCode(code));
  ipcMain.handle('auth:devSsoSetReveal', async (_event, on: boolean) => devSsoLab.setReveal(on === true));

  // May resolve with a token, a failure, or an `smsChallenge` the renderer has
  // to answer via auth:submitSmsCode. The CAS flow behind the challenge stays
  // parked in the main process; only its opaque id crosses the bridge.
  // A successful sign-in may also have stored a Yanhe 2.0 session, so push the
  // new `yanhe2SessionExpiry` before the renderer acts on the result.
  ipcMain.handle('auth:login', async (_event, username: string, password: string) => {
    const result = await authService.loginAndGetToken(username, password);
    if (result.success) broadcastConfig(configService);
    return result;
  });

  ipcMain.handle('auth:submitSmsCode', async (_event, challengeId: string, code: string) => {
    const result = await authService.submitSmsCode(challengeId, code);
    if (result.success) broadcastConfig(configService);
    return result;
  });

  ipcMain.handle('auth:cancelSmsChallenge', async (_event, challengeId: string) => {
    authService.cancelSmsChallenge(challengeId);
    return { success: true };
  });

  ipcMain.handle('auth:verifyToken', async (_event, token: string) => {
    return await apiClient.verifyToken(token);
  });

  // Best-effort server revoke; local sign-out never awaits this for success.
  ipcMain.handle('auth:revokeToken', async (_event, token: string) => {
    await apiClient.revokeToken(token);
  });

  // Saved SSO logins. The list is usernames only — a password crosses the
  // bridge solely when the user picks a row or opens it in Settings.
  ipcMain.handle('auth:listSavedLogins', async () => {
    return configService.getSavedLogins()
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ badge, username }) => ({ badge, username }));
  });

  ipcMain.handle('auth:getSavedLogin', async (_event, badge: string) => {
    const key = typeof badge === 'string' ? badge.trim() : '';
    if (!key) return null;
    const row = configService.getSavedLogins().find((candidate) => candidate.badge === key);
    if (!row) return null;
    const decrypted = await decryptPassword(row.passwordEnc);
    if (!decrypted.ok) return null;
    return { username: row.username, password: decrypted.value };
  });

  ipcMain.handle('auth:saveSavedLogin', async (_event, badge: string, username: string, password: string) => {
    const key = typeof badge === 'string' ? badge.trim() : '';
    const user = typeof username === 'string' ? username.trim() : '';
    const secret = typeof password === 'string' ? password : '';
    if (
      !key || !user || !secret
      || key.length > SAVED_LOGIN_LIMITS.badge
      || user.length > SAVED_LOGIN_LIMITS.username
      || secret.length > SAVED_LOGIN_LIMITS.password
    ) {
      return { ok: false as const, error: 'invalid' as const };
    }
    if (!configService.getRememberPassword()) return { ok: false as const, error: 'disabled' as const };
    const encrypted = await encryptPassword(secret);
    if (!encrypted.ok) return { ok: false as const, error: encrypted.error };
    configService.setSavedLogins(upsertSavedLogin(configService.getSavedLogins(), {
      badge: key,
      username: user,
      passwordEnc: encrypted.value,
      updatedAt: Date.now(),
    }));
    return { ok: true as const };
  });

  ipcMain.handle('auth:forgetSavedLogin', async (_event, badge: string) => {
    const key = typeof badge === 'string' ? badge.trim() : '';
    if (!key) return;
    configService.setSavedLogins(forgetSavedLogin(configService.getSavedLogins(), key));
  });

  ipcMain.handle('auth:clearBrowserData', async () => {
    try {
      const ses = session.fromPartition('persist:browserlogin');
      const cookies = await ses.cookies.get({});
      for (const cookie of cookies) {
        const domain = cookie.domain?.startsWith('.') ? cookie.domain.slice(1) : cookie.domain;
        if (domain?.includes('yanhekt.cn') || domain?.includes('bit.edu.cn')) {
          const url = `http${cookie.secure ? 's' : ''}://${domain}${cookie.path || '/'}`;
          await ses.cookies.remove(url, cookie.name);
        }
      }
      await ses.clearStorageData({
        storages: ['localstorage', 'cookies', 'cachestorage']
      });
      return { success: true };
    } catch (error) {
      log.error('Failed to clear browser data:', error);
      return { success: false, error: String(error) };
    }
  });
}
