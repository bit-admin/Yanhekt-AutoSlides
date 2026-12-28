import { reactive } from "vue";
import { readJSON, writeJSON } from "./storage";

// Unified reactive config, persisted as a single JSON blob. This is the web
// analogue of the desktop app's electron-store `AppConfig`: one object holding
// preferences + saved/pinned state. The auth token deliberately stays in its
// own `autoslides.yanhektSession` key (a session secret, mirroring the desktop app's
// separate `authToken`).

const STORAGE_KEY = "autoslides.config";
const LEGACY_LOCALE_KEY = "autoslides.locale";

export type ThemeMode = "system" | "light" | "dark";
// Web supports two locales only (no ja/ko).
export type LanguageMode = "system" | "en" | "zh";
// AI-filtering providers (LLM only on the web; desktop's ML mode isn't ported).
export type AIServiceType = "builtin" | "custom";

export interface WebConfig {
  themeMode: ThemeMode;
  languageMode: LanguageMode;
  savedSearchesLive: string[];
  savedSearchesRecorded: string[];
  sidebarCollapsed: boolean;
  // Seek recorded lectures to the playhead Yanhekt has for this account, and
  // keep reporting it while playing. Desktop parity: `resumeFromServerProgress`
  // (the desktop's second toggle covers its Lectures workspace, which the web
  // client does not have). **On by default**, like Yanhekt's own player: the
  // position is the user's own, on the platform they are signed in to. Only the
  // mid-session heartbeat rides the `/hls/` segment requests; resume and the pause/close
  // report go through `/api/yanhekt`.
  resumeFromServerProgress: boolean;
  // Run post-processing (pHash phases) automatically after each saved slide
  // during watch-mode extraction. Desktop parity: `autoPostProcessingLive`.
  autoPostProcessingLive: boolean;
  // AI filtering (post-processing phase 3). Desktop parity: `enableAIFiltering`
  // + the aiFiltering config block, LLM-only and simplified for the web.
  aiFilteringEnabled: boolean;
  aiServiceType: AIServiceType;
  // Custom OpenAI-compatible endpoint (must allow browser CORS).
  aiCustomBaseUrl: string;
  aiCustomApiKey: string;
  aiCustomModel: string;
  // Notes editor / PDF latin face set (Notion-style Default / Serif / Mono).
  notesFontSet: "default" | "serif" | "mono";
  // Notes page layout (⋯ menu toggles; Notion-style Small text / Full width).
  notesSmallText: boolean;
  notesFullWidth: boolean;
}

const defaults = (): WebConfig => ({
  themeMode: "system",
  languageMode: "system",
  savedSearchesLive: [],
  savedSearchesRecorded: [],
  sidebarCollapsed: false,
  resumeFromServerProgress: true,
  autoPostProcessingLive: true,
  aiFilteringEnabled: true,
  aiServiceType: "builtin",
  aiCustomBaseUrl: "",
  aiCustomApiKey: "",
  aiCustomModel: "",
  notesFontSet: "default",
  notesSmallText: false,
  notesFullWidth: false,
});

function load(): WebConfig {
  const stored = readJSON<Partial<WebConfig> & Record<string, unknown>>(STORAGE_KEY, {}) ?? {};
  // Ignore retired preferences in older blobs. The next ordinary config save
  // drops them from localStorage; loading config does not touch any notes.
  delete stored.cloudWatchSyncEnabled;
  delete stored.cloudStorageInitializedUsers;
  // Subscriptions moved to their own key (composables/subscribedCourses.ts).
  delete stored.subscribedRecordedCourses;
  delete stored.relayEndpoint;
  const merged: WebConfig = { ...defaults(), ...stored };

  // One-time migration: an earlier build persisted the locale under its own
  // key. Adopt it as the language mode, then drop the legacy key.
  const legacyLocale = localStorage.getItem(LEGACY_LOCALE_KEY);
  if (legacyLocale === "en" || legacyLocale === "zh") {
    if (stored.languageMode === undefined) merged.languageMode = legacyLocale;
    localStorage.removeItem(LEGACY_LOCALE_KEY);
    writeJSON(STORAGE_KEY, merged);
  }

  if (
    merged.notesFontSet !== "default" &&
    merged.notesFontSet !== "serif" &&
    merged.notesFontSet !== "mono"
  ) {
    merged.notesFontSet = "default";
  }

  // Inside WebVPN a custom provider's key and images would pass through the school's proxy, so it is not offered.
  if (__WEBVPN__ || (merged.aiServiceType !== "builtin" && merged.aiServiceType !== "custom")) {
    merged.aiServiceType = "builtin";
  }

  merged.resumeFromServerProgress = !!merged.resumeFromServerProgress;
  merged.notesSmallText = !!merged.notesSmallText;
  merged.notesFullWidth = !!merged.notesFullWidth;

  return merged;
}

// Reactive singleton — read synchronously anywhere; mutate via the helpers so
// every change is written through to localStorage.
export const configStore = reactive<WebConfig>(load());

/** Persist the current config snapshot (plain-object clone, JSON-safe). */
export function persistConfig(): void {
  writeJSON(STORAGE_KEY, {
    themeMode: configStore.themeMode,
    languageMode: configStore.languageMode,
    savedSearchesLive: [...configStore.savedSearchesLive],
    savedSearchesRecorded: [...configStore.savedSearchesRecorded],
    sidebarCollapsed: configStore.sidebarCollapsed,
    resumeFromServerProgress: !!configStore.resumeFromServerProgress,
    autoPostProcessingLive: configStore.autoPostProcessingLive,
    aiFilteringEnabled: configStore.aiFilteringEnabled,
    aiServiceType: configStore.aiServiceType,
    aiCustomBaseUrl: configStore.aiCustomBaseUrl,
    aiCustomApiKey: configStore.aiCustomApiKey,
    aiCustomModel: configStore.aiCustomModel,
    notesFontSet: configStore.notesFontSet,
    notesSmallText: !!configStore.notesSmallText,
    notesFullWidth: !!configStore.notesFullWidth,
  });
}
