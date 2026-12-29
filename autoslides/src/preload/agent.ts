import { ipcRenderer, type IpcRendererEvent } from 'electron';
import { invoke } from './invoke';
import type { AgentRun } from '../shared/agent';
import type { ElectronAPI } from './electronApi';

export const agent: ElectronAPI['agent'] = {
  getStatus: (refresh) => invoke('agent:getStatus', refresh),
  getRun: () => invoke('agent:getRun'),
  startPlaylist: (request, locale) => invoke('agent:startPlaylist', request, locale),
  reply: (text) => invoke('agent:reply', text),
  stop: () => invoke('agent:stop'),
  clear: () => invoke('agent:clear'),
  openTerminal: () => invoke('agent:openTerminal'),
  onRun: (callback) => {
    const listener = (_event: IpcRendererEvent, run: AgentRun | null) => callback(run);
    ipcRenderer.on('agent:run', listener);
    return () => {
      ipcRenderer.removeListener('agent:run', listener);
    };
  },
};
