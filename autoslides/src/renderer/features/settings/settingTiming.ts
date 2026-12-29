// When a saved setting applies. One entry per setting, so a new one does not
// compile until its timing is decided; the readers are `stepSettings.ts` for
// the steps and configStore for everything else.

import type { AIFilteringConfig, AppConfig, QtExtractorConfig, SlideExtractionConfig } from '@common/types'

/** Work that keeps the settings it started with. */
export type Step = 'task' | 'download' | 'extraction' | 'postProcessing'

/**
 * - a step: from its next start; one already running keeps the old value
 * - `listed`: for downloads added from now on; rows in the list stay as they are
 * - `now`: at once, in open tabs and running work too (or at the next request)
 * - `nextOpen`: the next lecture opened, or the next sign-in or launch; it says
 *   how something opens, so there is nothing for it to change until then
 * - `notASetting`: stored in the same file, but nothing the Save button writes
 */
export type SettingTiming = Step | 'listed' | 'now' | 'nextOpen' | 'notASetting'

type Nested = 'slideExtraction' | 'aiFiltering' | 'qtExtractor'
type TimingOf<T> = Record<keyof T, SettingTiming>

export const SETTING_TIMING: TimingOf<Required<Omit<AppConfig, Nested>>> & {
  slideExtraction: TimingOf<Required<SlideExtractionConfig>>
  aiFiltering: TimingOf<AIFilteringConfig>
  qtExtractor: TimingOf<QtExtractorConfig>
} = {
  // Refused while anything still writes into the folder.
  outputDirectory: 'now',
  // Players and other requests follow at once; a download keeps its route.
  connectionMode: 'download',
  intranetInterfaceIp: 'now',
  campusPortalHost: 'now',
  campusPortalUseHttps: 'now',
  proxyCampusMode: 'now',
  proxyOtherMode: 'now',
  proxyCustomUrl: 'now',
  preferAnonymousApiRequests: 'now',

  maxConcurrentDownloads: 'now',
  downloadMaxWorkers: 'download',
  downloadNumRetries: 'download',

  taskSpeed: 'task',
  parallelTasks: 'now',
  maxManualTabs: 'now',

  muteMode: 'now',
  videoRetryCount: 'now',
  videoTokenRefreshSeconds: 'now',
  showMorePlaybackSpeed: 'now',
  preferMicAudioByDefault: 'nextOpen',
  checkMicAudioBeforeOffering: 'now',
  yanhe2CaptionMode: 'now',
  yanhe2CaptionOffsetSeconds: 'now',
  resumeFromServerProgress: 'nextOpen',
  resumeFromServerProgressLectures: 'nextOpen',
  preventSystemSleep: 'now',
  previewFromVideo: 'now',
  previewSeekSeconds: 'now',

  // Read when a task ends or a slide is saved, so work under way follows too.
  autoPostProcessing: 'now',
  autoPostProcessingLive: 'now',
  enableAIFiltering: 'postProcessing',
  distinguishMaybeSlide: 'postProcessing',
  enableAutoCropAIFilteredEdit: 'postProcessing',
  enableDedupAfterAutoCropAIFilteredEdit: 'postProcessing',

  slideExtraction: {
    checkInterval: 'extraction',
    enableDoubleVerification: 'extraction',
    verificationCount: 'extraction',
    ssimThreshold: 'extraction',
    ssimPresetMode: 'extraction',
    isAdaptiveMode: 'extraction',
    enableDownsampling: 'extraction',
    downsampleWidth: 'extraction',
    downsampleHeight: 'extraction',
    enablePngColorReduction: 'extraction',
    pHashThreshold: 'postProcessing',
    pHashExclusionList: 'postProcessing',
    enableDuplicateRemoval: 'postProcessing',
    enableExclusionList: 'postProcessing',
    autoCrop: 'postProcessing',
    autoCropDetectorMode: 'postProcessing',
    autoCropYolo: 'postProcessing',
    autoCropActiveModel: 'postProcessing',
    autoCropCustomModelName: 'postProcessing',
  },

  aiFiltering: {
    classifierMode: 'postProcessing',
    mlThresholds: 'postProcessing',
    batchSize: 'postProcessing',
    imageResizeWidth: 'postProcessing',
    imageResizeHeight: 'postProcessing',
    // The connection to the service, read per request: a corrected key or
    // another model rescues a run already going.
    serviceType: 'now',
    customApiBaseUrl: 'now',
    customApiKey: 'now',
    customModelName: 'now',
    customModelChain: 'now',
    customProviderId: 'now',
    copilotGhoToken: 'now',
    copilotModelName: 'now',
    copilotUsername: 'now',
    copilotAvatarUrl: 'now',
    rateLimit: 'now',
    maxConcurrent: 'now',
    minTime: 'now',
    requestBody: 'now',
    mlClassifierActiveModel: 'now',
    mlClassifierCustomModelName: 'now',
  },

  qtExtractor: {
    binaryPath: 'extraction',
    autoRunAfterDownload: 'listed',
    // Read when the extraction ends.
    autoPostProcessAfter: 'now',
  },

  themeMode: 'now',
  languageMode: 'now',
  showToolsButton: 'now',
  developerMode: 'now',
  logYanhektCatalog: 'now',
  closeToTray: 'now',
  allowCliControl: 'now',
  courseCloudSync: 'now',
  courseIndexAutoUpdate: 'now',
  currentTermSearchSource: 'now',
  earlierTermSearchSource: 'now',
  rememberPassword: 'nextOpen',
  autoSignIn: 'nextOpen',
  yanhe2SignInWithMain: 'nextOpen',
  // A lecture's note stays where it was opened; the next one uses these.
  watchNotesEnabled: 'nextOpen',
  watchNotesProvider: 'nextOpen',
  obsidianVaultPath: 'nextOpen',
  obsidianSubfolder: 'nextOpen',
  obsidianAutoCreateNote: 'nextOpen',

  skipUpdateCheckUntil: 'notASetting',
  userOriginalNickname: 'notASetting',
  userDisplayName: 'notASetting',
  lastGreetingId: 'notASetting',
  savedSearchesLive: 'notASetting',
  savedSearchesRecorded: 'notASetting',
  pinnedRecordedCourses: 'notASetting',
  coursePlaylists: 'notASetting',
  enrolledCourses: 'notASetting',
  onboardingCompleted: 'notASetting',
  lastOnboardingVersion: 'notASetting',
  notionConnected: 'notASetting',
  notionWorkspaceName: 'notASetting',
  accounts: 'notASetting',
  yanhe2SessionExpiry: 'notASetting',
}

/** AI prompts are kept in a file of their own, outside AppConfig. */
export const PROMPTS_TIMING: SettingTiming = 'postProcessing'

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** The timings of the settings that differ between two configs. */
export function changedTimings(before: AppConfig, after: AppConfig): Set<SettingTiming> {
  const found = new Set<SettingTiming>()
  const compare = (timings: object, a: object, b: object): void => {
    for (const [key, timing] of Object.entries(timings) as Array<[string, SettingTiming | object]>) {
      const was = (a as Record<string, unknown>)[key]
      const is = (b as Record<string, unknown>)[key]
      if (typeof timing === 'object') compare(timing, (was ?? {}) as object, (is ?? {}) as object)
      else if (!same(was, is)) found.add(timing)
    }
  }
  compare(SETTING_TIMING, before, after)
  return found
}
