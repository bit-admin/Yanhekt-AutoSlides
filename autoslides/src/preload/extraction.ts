import { ipcRenderer } from 'electron';
import { invoke } from './invoke';
import type { ElectronAPI } from './electronApi';
import type {
  SlideMetadata,
  SlideMetadataKind,
  SlideMetadataSource,
  SlideExtractionMeta,
  SlidePostProcessingMeta,
} from '@common/slideMetadataTypes';

export const slideExtraction: ElectronAPI['slideExtraction'] = {
  saveSlide: (outputPath: string, filename: string, imageBuffer: Uint8Array, reduceColors: boolean) =>
    invoke('slideExtraction:saveSlide', outputPath, filename, imageBuffer, reduceColors),
  ensureDirectory: (path: string) => invoke('slideExtraction:ensureDirectory', path),
  deleteSlide: (outputPath: string, filename: string) =>
    invoke('slideExtraction:deleteSlide', outputPath, filename),
  moveToInAppTrash: (
    outputPath: string,
    filename: string,
    metadata: {
      reason: 'duplicate' | 'exclusion' | 'ai_filtered' | 'ai_filtered_edit' | 'manual';
      reasonDetails?: string;
      /** Structured target when reason === 'duplicate' (filename of first-kept slide). */
      duplicateOf?: string;
    }
  ) => invoke('slideExtraction:moveToInAppTrash', outputPath, filename, metadata),
  readSlideAsBase64: (outputPath: string, filename: string) =>
    invoke('slideExtraction:readSlideAsBase64', outputPath, filename),
  readSlideForAI: (outputPath: string, filename: string, targetWidth: number, targetHeight: number) =>
    invoke('slideExtraction:readSlideForAI', outputPath, filename, targetWidth, targetHeight),
  listSlides: (outputPath: string) => invoke('slideExtraction:listSlides', outputPath),
  readImageBuffer: (filePath: string) => invoke('slideExtraction:readImageBuffer', filePath),
};

export const trash: ElectronAPI['trash'] = {
  getEntries: () => invoke('trash:getEntries'),
  restore: (ids: string[]) => invoke('trash:restore', ids),
  clear: () => invoke('trash:clear'),
  clearEntries: (ids: string[]) => invoke('trash:clearEntries', ids),
  removeFolders: (folderNames: string[]) => invoke('trash:removeFolders', folderNames),
  getImageAsBase64: (trashPath: string) => invoke('trash:getImageAsBase64', trashPath),
};

export const crop: ElectronAPI['crop'] = {
  getEntries: () => invoke('crop:getEntries'),
  getImageAsBase64: (cropPath: string) => invoke('crop:getImageAsBase64', cropPath),
  apply: (
    imagePath: string,
    rect: { x: number; y: number; width: number; height: number },
    autoCropped?: boolean,
    isAutomated?: boolean,
  ) => invoke('crop:apply', imagePath, rect, autoCropped, isAutomated),
  restore: (imagePath: string) => invoke('crop:restore', imagePath),
};

export const slideMetadata: ElectronAPI['slideMetadata'] = {
  get: (folderPath: string) =>
    invoke('slideMetadata:get', folderPath) as Promise<SlideMetadata | null>,
  writeExtraction: (folderPath: string, data: { source: SlideMetadataSource; extraction: SlideExtractionMeta; kind?: SlideMetadataKind }) =>
    invoke('slideMetadata:writeExtraction', folderPath, data),
  updatePostProcessing: (folderPath: string, pp: SlidePostProcessingMeta) =>
    invoke('slideMetadata:updatePostProcessing', folderPath, pp),
  write: (folderPath: string, metadata: SlideMetadata) =>
    invoke('slideMetadata:write', folderPath, metadata),
  markReviewed: (folderPath: string) =>
    invoke('slideMetadata:markReviewed', folderPath),
  commitEdited: (folderPath: string) =>
    invoke('slideMetadata:commitEdited', folderPath) as Promise<{
      success: boolean;
      result: { cropped?: boolean } | null;
    }>,
};

export const slideTimeline: ElectronAPI['slideTimeline'] = {
  get: (folderPath: string) =>
    invoke('slideTimeline:get', folderPath) as Promise<import('@common/sidecars').SlideTimeline | null>,
  write: (folderPath: string, timeline: import('@common/sidecars').SlideTimeline) =>
    invoke('slideTimeline:write', folderPath, timeline) as Promise<{ success: boolean }>,
  recordCaptureConfirmed: (
    folderPath: string,
    payload: import('@common/sidecars').RecordCaptureConfirmedPayload
  ) => invoke('slideTimeline:recordCaptureConfirmed', folderPath, payload),
  recordGapBoundary: (
    folderPath: string,
    payload: import('@common/sidecars').RecordGapBoundaryPayload
  ) => invoke('slideTimeline:recordGapBoundary', folderPath, payload),
  relinkDuplicate: (
    folderPath: string,
    payload: import('@common/sidecars').RelinkDuplicatePayload
  ) => invoke('slideTimeline:relinkDuplicate', folderPath, payload),
  unlinkToGap: (folderPath: string, payload: import('@common/sidecars').UnlinkToGapPayload) =>
    invoke('slideTimeline:unlinkToGap', folderPath, payload),
  restoreCanonical: (
    folderPath: string,
    payload: import('@common/sidecars').RestoreCanonicalPayload
  ) => invoke('slideTimeline:restoreCanonical', folderPath, payload),
  clear: (folderPath: string) => invoke('slideTimeline:clear', folderPath),
  ensureRecordedHostFields: (folderPath: string) =>
    invoke('slideTimeline:ensureRecordedHostFields', folderPath),
};

export const autoCrop: ElectronAPI['autoCrop'] = {
  getModelInfo: () => invoke('autoCrop:getModelInfo'),
  getModelBuffer: () => invoke('autoCrop:getModelBuffer') as Promise<ArrayBuffer>,
  selectAndImportModel: () => invoke('autoCrop:selectAndImportModel'),
  deleteCustomModel: () => invoke('autoCrop:deleteCustomModel'),
};

export const mlClassifier: ElectronAPI['mlClassifier'] = {
  getModelInfo: () => invoke('mlClassifier:getModelInfo'),
  getModelBuffer: () => invoke('mlClassifier:getModelBuffer') as Promise<ArrayBuffer>,
  selectAndImportModel: () => invoke('mlClassifier:selectAndImportModel'),
  deleteCustomModel: () => invoke('mlClassifier:deleteCustomModel'),
  downloadDefaultModel: () => invoke('mlClassifier:downloadDefaultModel'),
  deleteDownloadedModel: () => invoke('mlClassifier:deleteDownloadedModel'),
  onModelInfo: (callback) => {
    const handler = (_: Electron.IpcRendererEvent, info: Parameters<typeof callback>[0]) => callback(info);
    ipcRenderer.on('mlClassifier:modelInfo', handler);
    return () => ipcRenderer.removeListener('mlClassifier:modelInfo', handler);
  },
};

export const qtExtractor: ElectronAPI['qtExtractor'] = {
  getStatus: () => invoke('qtExtractor:getStatus') as Promise<{ ok: boolean; path: string; resolvedPath: string; version?: string; error?: string }>,
  detect: () => invoke('qtExtractor:detect') as Promise<{ ok: boolean; path: string; resolvedPath: string; version?: string; error?: string }>,
  verify: (binaryPath?: string) => invoke('qtExtractor:verify', binaryPath) as Promise<{ ok: boolean; path: string; resolvedPath: string; version?: string; error?: string }>,
  selectBinary: () => invoke('qtExtractor:selectBinary') as Promise<string | null>,
  setBinaryPath: (binaryPath: string) => invoke('qtExtractor:setBinaryPath', binaryPath),
  setAutoRun: (enabled: boolean) => invoke('qtExtractor:setAutoRun', enabled),
  setAutoPostProcess: (enabled: boolean) => invoke('qtExtractor:setAutoPostProcess', enabled),
  runExtraction: (
    extractionId: string,
    videoPath: string,
    outputDir: string,
    params: {
      ssimThreshold: number;
      enableDownsampling: boolean;
      downsampleWidth: number;
      downsampleHeight: number;
      chunkSize?: number;
    }
  ) => invoke('qtExtractor:runExtraction', extractionId, videoPath, outputDir, params),
  cancelExtraction: (extractionId: string) => invoke('qtExtractor:cancelExtraction', extractionId),
  applyColorReduction: (slidesDir: string) => invoke('qtExtractor:applyColorReduction', slidesDir),
  onProgress: (callback: (extractionId: string, percent: number) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, extractionId: string, percent: number) => callback(extractionId, percent);
    ipcRenderer.on('qtExtractor:progress', handler);
    return () => ipcRenderer.removeListener('qtExtractor:progress', handler);
  },
  onSlidesExtracted: (callback: (extractionId: string, slidesDir: string, count: number) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, extractionId: string, slidesDir: string, count: number) =>
      callback(extractionId, slidesDir, count);
    ipcRenderer.on('qtExtractor:slidesExtracted', handler);
    return () => ipcRenderer.removeListener('qtExtractor:slidesExtracted', handler);
  },
  onCompleted: (callback: (extractionId: string, result: { slideCount: number; slidesDir: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, extractionId: string, result: { slideCount: number; slidesDir: string }) =>
      callback(extractionId, result);
    ipcRenderer.on('qtExtractor:completed', handler);
    return () => ipcRenderer.removeListener('qtExtractor:completed', handler);
  },
  onError: (callback: (extractionId: string, message: string, category?: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, extractionId: string, message: string, category?: string) =>
      callback(extractionId, message, category);
    ipcRenderer.on('qtExtractor:error', handler);
    return () => ipcRenderer.removeListener('qtExtractor:error', handler);
  },
  onCancelled: (callback: (extractionId: string) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, extractionId: string) => callback(extractionId);
    ipcRenderer.on('qtExtractor:cancelled', handler);
    return () => ipcRenderer.removeListener('qtExtractor:cancelled', handler);
  },
};
