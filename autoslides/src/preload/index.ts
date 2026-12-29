import { contextBridge } from 'electron';
import type { ElectronAPI } from './electronApi';
import { auth, yanhe2, config, windowNs, shell, menu, powerManagement, cache, app, log, dialog } from './platform';
import { video, slideVideo, download } from './video';
import { slideExtraction, trash, crop, slideMetadata, slideTimeline, autoCrop, mlClassifier, qtExtractor } from './extraction';
import { ai, copilot } from './ai';
import { pdfmaker, yuketang } from './export';
import { api, enrolled, pins, playlists } from './course';
import { update, extractorHelper } from './update';
import { guestView } from './guestView';
import { intranet } from './intranet';
import { cli } from './cli';
import { agent } from './agent';
import { deepLink } from './deepLink';
import { cloudNotes, notionNotes, obsidianNotes } from './notes';
import { lectures } from './lectures';
import { drive, lectureOutputs } from './drive';

const electronAPI: ElectronAPI = {
  // Demo mode flag: set by `npm run demo` (DEMO_MODE=1). The main process
  // forwards it as an `--demo-mode` argv entry (process.env is not reliable in
  // the Vite-built preload), and we read it here synchronously before mount.
  isDemoMode: process.argv.includes('--demo-mode'),
  auth,
  yanhe2,
  config,
  api,
  pins,
  playlists,
  enrolled,
  intranet,
  cli,
  agent,
  deepLink,
  video,
  slideVideo,
  download,
  slideExtraction,
  dialog,
  window: windowNs,
  shell,
  menu,
  powerManagement,
  cache,
  app,
  log,
  ai,
  copilot,
  trash,
  crop,
  slideMetadata,
  slideTimeline,
  pdfmaker,
  guestView,
  yuketang,
  autoCrop,
  mlClassifier,
  qtExtractor,
  extractorHelper,
  update,
  cloudNotes,
  obsidianNotes,
  notionNotes,
  lectures,
  drive,
  lectureOutputs,
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
