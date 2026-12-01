// Generic runtime-override registry (production infra; demo-agnostic).
//
// Each slot is an optional hook. Production consumers read `overrides.x ?? real`,
// so with the registry empty (the default) every code path is the real one. An
// optional bootstrap — currently only demo mode (src/renderer/demo/bootstrap.ts)
// — may populate these slots. Deleting that bootstrap (and the demo/ folders)
// leaves this object empty, so the app runs entirely on real behavior.
//
// This module imports nothing demo-specific. Slot value types are kept minimal
// (structural) so `shared/` never depends on `features/`; consumers in the owning
// domain cast to their concrete types at the seam (as they did before).

import type { ApiTransport } from './services/apiClient'
export interface ResultImageItem {
  reason?: string
  name?: string
}

export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

// Mirrors features/results ResultsDataIO structurally (kept loose so shared/ does
// not import features/). The Results View / PDF Maker consumers cast on read.
export interface ResultsDataProvider {
  getFolders(): Promise<Array<{ name: string; path: string; imageCount: number }>>
  getImages(folderPath: string): Promise<Array<{ name: string; path: string }>>
  getTrashEntries(): Promise<unknown[]>
  getCropEntries(): Promise<unknown[]>
  /** Share Slides state by folder name (uploaded / changed counts and share links). */
  getDriveCounts?(): Promise<Map<string, unknown>>
}

export interface PlaybackDemo {
  poster(kind: 'screen' | 'camera'): string
  // Fabricated extracted slides for the screen-recording gallery. Loosely typed
  // (PlaybackPage casts to its Slide type); presence of this slot also tells the
  // video players to fabricate a dual-stream view and never load a real source.
  gallerySlides(): unknown[]
  /** A playable stand-in for the classroom mic track, so Audio Mode is offered. */
  micAudioUrl?(): string
}

// Drop-in for the subset of window.electronAPI.lectures that the Lectures
// workspace calls. In demo mode this serves fabricated Emby-tagged files so the
// library/list/player render offline; production reads `overrides.lecturesProvider ?? real`.
export interface LecturesProvider {
  listVideos(): Promise<Array<{ name: string; path: string; size: number; mtimeMs: number }>>
  listSlideFolders?(): Promise<Array<{ name: string; path: string; imageCount: number; mtimeMs: number; hasTimeline: boolean }>>
  getPoster(filePath: string, seekSeconds?: number): Promise<string | null>
  rename(fromPath: string, toName: string): Promise<{ path: string; name: string }>
  /** Text of a subtitle sidecar listed by listVideos. */
  readSubtitles?(filePath: string): Promise<string>
}

// Folder sidecars (metadata.json / timeline.json). Demo serves in-memory fixtures
// keyed by the same virtual folder paths as resultsProvider; production reads
// `overrides.sidecarsProvider ?? IPC`. Loose return types so shared/ does not
// import @common/sidecars — consumers cast at the seam.
export interface SidecarsProvider {
  getMetadata(folderPath: string): Promise<unknown>
  getTimeline(folderPath: string): Promise<unknown>
}

export interface QtExtractorStatusOverride {
  ok: boolean
  version: string
  path?: string
  resolvedPath?: string
  source?: 'helper' | 'app' | 'custom'
}

// Drop-in for part of window.electronAPI.yanhe2: the Calendar, Curriculum and
// Search reads, the player, server slides, transcript and twin lookups. A method
// left out goes to the real bridge (see @shared/services/yanhe2Bridge).
export type Yanhe2ApiOverride = Partial<Window['electronAPI']['yanhe2']>

export interface RuntimeOverrides {
  /** Data source for ApiClient (collapses every per-method demo branch). */
  apiTransport?: ApiTransport
  /** Sentinel login token so the app appears signed in without a real one. */
  authToken?: () => string
  /** Backing reads for Results View + PDF Maker. */
  resultsProvider?: ResultsDataProvider
  /** Image source for a Results View item (thumbnail + crop editor). */
  resultImageSource?: (item: ResultImageItem) => string
  /** Seeded crop rectangle for the crop editor's first open. */
  cropDefaultRect?: () => CropRect
  /** Greeting line (avoids leaking a real name / rolling a random greeting). */
  greeting?: () => string
  /** Home page "Saved Courses" card lists. */
  savedSearches?: { live: () => string[]; recorded: () => string[] }
  /** Pinned recorded courses (sidebar Pinned list + Home pinned cards). */
  pinnedRecordedCourses?: () => Array<{ id: string; title: string }>
  /** Fake playback surfaces; presence disables real video loading. */
  playbackDemo?: PlaybackDemo
  /** Backing reads for the Lectures workspace (library / list / posters / rename). */
  lecturesProvider?: LecturesProvider
  /** Folder sidecar reads (metadata.json + timeline.json). */
  sidecarsProvider?: SidecarsProvider
  /** Fake Qt extractor status so Playback settings can show Ready without a binary. */
  qtExtractorStatus?: QtExtractorStatusOverride
  /** Yanhe 2.0 reads, player and account answers instead of main. */
  yanhe2Api?: Yanhe2ApiOverride
  /** Expiry (ms) of the signed-in account's Yanhe 2.0 session, instead of the stored one. */
  yanhe2SessionExpiry?: () => number
  /** When true, the download + task queues never start real network/extraction. */
  suppressRealWork?: boolean
}

export const overrides: RuntimeOverrides = {}
