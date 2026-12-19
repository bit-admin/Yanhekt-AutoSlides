import { invoke } from './invoke';
import type { ClassificationPrompts } from '@common/types';
import type { ElectronAPI } from './electronApi';

export const ai: ElectronAPI['ai'] = {
  classifySingleImage: (base64Image: string, token?: string, modelOverride?: string, prompts?: ClassificationPrompts) =>
    invoke('ai:classifySingleImage', base64Image, token, modelOverride, prompts),
  classifyMultipleImages: (base64Images: string[], token?: string, modelOverride?: string, prompts?: ClassificationPrompts) =>
    invoke('ai:classifyMultipleImages', base64Images, token, modelOverride, prompts),
  getClassificationPrompts: (distinguish: boolean) => invoke('ai:getClassificationPrompts', distinguish),
  getBuiltinModelInfo: () => invoke('ai:getBuiltinModelInfo'),
  isConfigured: (token?: string) => invoke('ai:isConfigured', token),
  getServiceType: () => invoke('ai:getServiceType'),
  getExhaustedModels: () => invoke('ai:getExhaustedModels'),
};

export const copilot: ElectronAPI['copilot'] = {
  requestDeviceCode: () => invoke('copilot:requestDeviceCode'),
  pollForAccessToken: (deviceCode: string, interval: number) =>
    invoke('copilot:pollForAccessToken', deviceCode, interval),
  getUserInfo: (ghoToken: string) => invoke('copilot:getUserInfo', ghoToken),
  validateToken: (ghoToken: string) => invoke('copilot:validateToken', ghoToken),
  exchangeToken: (ghoToken: string) => invoke('copilot:exchangeToken', ghoToken),
  clearCache: () => invoke('copilot:clearCache'),
};
