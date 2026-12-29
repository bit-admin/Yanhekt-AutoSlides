import { ipcMain } from 'electron';
import { AGENT_FIELD_MAX, AGENT_MESSAGE_MAX, agentText } from '@common/agent';
import type { IpcServices } from './types';

/** The AI tab. The conversation itself is pushed as `agent:run`. */
export function registerAgentIpcHandlers({ agentService }: IpcServices): void {
  ipcMain.handle('agent:getStatus', (_event, refresh: unknown) => agentService.getStatus(refresh === true));
  ipcMain.handle('agent:getRun', () => agentService.getRun());
  ipcMain.handle('agent:startPlaylist', (_event, request: unknown, locale: unknown) => {
    const r = (request && typeof request === 'object' ? request : {}) as Record<string, unknown>;
    return agentService.startPlaylist({
      subject: agentText(r.subject, AGENT_FIELD_MAX),
      year: agentText(r.year, AGENT_FIELD_MAX),
      notes: agentText(r.notes, AGENT_MESSAGE_MAX),
    }, agentText(locale, 8));
  });
  ipcMain.handle('agent:reply', (_event, text: unknown) => agentService.reply(agentText(text, AGENT_MESSAGE_MAX)));
  ipcMain.handle('agent:stop', () => agentService.stop());
  ipcMain.handle('agent:clear', () => agentService.clear());
  ipcMain.handle('agent:openTerminal', () => agentService.openTerminal());
}
