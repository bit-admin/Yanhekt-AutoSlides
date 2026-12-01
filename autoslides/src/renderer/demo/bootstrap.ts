// Demo bootstrap: the single place that turns demo mode on for a renderer.
//
// `installDemo()` is dynamically imported once by renderer.ts behind
// `isDemoMode()`, after the config loads and before the app mounts. It populates the
// generic override registry (@shared/overrideRegistry) from the demo data
// factories, paints the demo sidebar, and seeds the fake queues. Production code
// never imports this file — the dependency points inward (demo → shared), so
// deleting src/renderer/demo/ leaves the registry empty and the app on real
// behavior.

import { overrides } from '@shared/overrideRegistry'
import type { ApiTransport } from '@shared/services/apiClient'
import { configStore } from '@shared/services/configStore'
import {
  DEMO_TOKEN,
  DEMO_DISPLAY_NAME,
  DEMO_USER_BADGE,
  DEMO_EDIT_SLIDE_RECT,
  demoUser,
  demoSemesters,
  demoRecordedCourses,
  demoLiveCourses,
  demoCourseInfo,
  demoCourseIndexSearch,
  demoCourseDetail,
  demoSavedSearchesLive,
  demoSavedSearchesRecorded,
  demoPinnedCourses,
  demoPosterDataUri,
  demoGallerySlides,
  demoResultImageDataUri,
  demoResultFolders,
  demoResultImages,
  demoTrashEntries,
  demoCropEntries,
  demoLectureVideos,
  demoMetadata,
  demoTimeline,
  demoStoredAccounts,
  demoDriveCounts,
  demoMicAudioDataUri,
  demoSubtitlesSrt,
} from './demoData'
import { demoYanhe2Api, demoYanhe2SessionExpiry } from './demoYanhe2'
import { seedDemoQueues, setDemoWatchNotesProvider } from './demoSeed'
import type { WatchNotesProviderId } from '@common/watchNotesProviders'

const demoApiTransport: ApiTransport = {
  verifyToken: async () => ({ valid: true, userData: demoUser() }),
  getPersonalLiveList: async () => demoLiveCourses(),
  searchLiveList: async () => demoLiveCourses(),
  getCourseList: async () => demoRecordedCourses(),
  getPersonalCourseList: async () => demoRecordedCourses(),
  getCourseInfo: async (courseId: string) => demoCourseInfo(courseId),
  getCourseDetail: async (courseId: string) => demoCourseDetail(courseId),
  // Demo lives keep their live-id names.
  getLiveDetail: async () => null,
  searchCourseIndex: async (_token: string, term: string, keyword: string, page = 1, pageSize = 16) =>
    demoCourseIndexSearch(term, keyword, page, pageSize),
  // Demo ships no media, so no lecture has a mic track.
  getVideoAssets: async () => ({}),
  // Demo ships no media, so there is nothing to download by session id.
  getSessionDownloadInfo: async (sessionId: string) => {
    throw new Error(`Session ${sessionId} not found`)
  },
  // Nothing was ever watched on a server the demo never talks to.
  getSessionProgress: async () => null,
  reportSessionProgress: async () => undefined,
  getAvailableSemesters: async () => demoSemesters(),
}

let installed = false

export function installDemo(): void {
  if (installed) return
  installed = true

  overrides.apiTransport = demoApiTransport
  overrides.authToken = () => DEMO_TOKEN
  overrides.greeting = () => `What's on your mind, ${DEMO_DISPLAY_NAME}?`
  overrides.savedSearches = {
    live: demoSavedSearchesLive,
    recorded: demoSavedSearchesRecorded,
  }
  overrides.pinnedRecordedCourses = demoPinnedCourses
  overrides.resultsProvider = {
    getFolders: async () => demoResultFolders(),
    getImages: async (folderPath: string) => demoResultImages(folderPath),
    getTrashEntries: async () => demoTrashEntries(),
    getCropEntries: async () => demoCropEntries(),
    getDriveCounts: async () => demoDriveCounts(),
  }
  overrides.resultImageSource = (item) => demoResultImageDataUri(item)
  overrides.cropDefaultRect = () => ({ ...DEMO_EDIT_SLIDE_RECT })
  overrides.playbackDemo = {
    poster: (kind) => demoPosterDataUri(kind),
    gallerySlides: () => demoGallerySlides(),
    micAudioUrl: () => demoMicAudioDataUri(),
  }
  const lectureVideos = demoLectureVideos()
  overrides.lecturesProvider = {
    listVideos: async () => lectureVideos.map((row) => ({ ...row })),
    listSlideFolders: async () => {
      const folders = (await overrides.resultsProvider?.getFolders()) ?? []
      return Promise.all(folders.map(async (folder) => ({
        ...folder,
        mtimeMs: Date.now(),
        hasTimeline: (await demoTimeline(folder.path)) != null,
      })))
    },
    getPoster: async (filePath: string) => {
      const kind = /\[vtype=camera\]/i.test(filePath) ? 'camera' : 'screen'
      return demoPosterDataUri(kind)
    },
    rename: async (fromPath: string, toName: string) => {
      const row = lectureVideos.find((item) => item.path === fromPath)
      if (!row) throw new Error('Demo lecture file not found')
      const sep = fromPath.includes('\\') && !fromPath.includes('/') ? '\\' : '/'
      const dir = fromPath.slice(0, fromPath.lastIndexOf(sep))
      row.name = toName
      row.path = `${dir}${sep}${toName}`
      return { path: row.path, name: row.name }
    },
    readSubtitles: async () => demoSubtitlesSrt(),
  }
  overrides.sidecarsProvider = {
    getMetadata: async (folderPath: string) => demoMetadata(folderPath),
    getTimeline: async (folderPath: string) => demoTimeline(folderPath),
  }
  overrides.qtExtractorStatus = {
    ok: true,
    version: '2.0.0',
    path: '/Applications/AutoSlides Extractor.app',
    resolvedPath: '/Applications/AutoSlides Extractor.app',
    source: 'app',
  }
  overrides.yanhe2Api = demoYanhe2Api()
  overrides.yanhe2SessionExpiry = demoYanhe2SessionExpiry
  overrides.suppressRealWork = true

  configStore.watchNotesEnabled = true
  configStore.watchNotesProvider = 'obsidian'
  void window.electronAPI.config.setWatchNotes({ enabled: true, provider: 'obsidian' }).catch(() => undefined)
  const extraAccounts = demoStoredAccounts()
  const kateAccount = {
    badge: DEMO_USER_BADGE,
    nickname: DEMO_DISPLAY_NAME,
    displayName: DEMO_DISPLAY_NAME,
    token: DEMO_TOKEN,
    addedAt: Date.now() - 7 * 24 * 60 * 60 * 1000,
    lastUsedAt: Date.now(),
  }
  // Plain objects for IPC (Recurring #1) — never iterate configStore.accounts into upsert.
  const accounts = [kateAccount, ...extraAccounts]
  configStore.accounts = accounts
  for (const account of accounts) {
    void window.electronAPI.config.upsertAccount(
      JSON.parse(JSON.stringify(account)),
    ).catch(() => undefined)
  }

  // Demo disables macOS vibrancy (opaque window for clean captures); this class
  // lets CSS paint the sidebar a solid gray instead of the faint glass tint.
  document.documentElement.classList.add('demo-mode')

  // Fill the task/download right panel with finished fake items.
  seedDemoQueues()

  // Screenshot hook: show the Notes tab for another provider (Obsidian / Notion
  // append queue), then 'yanhekt' to switch back.
  ;(window as unknown as {
    __demoSetWatchNotesProvider?: (provider: WatchNotesProviderId) => void
  }).__demoSetWatchNotesProvider = setDemoWatchNotesProvider
}
