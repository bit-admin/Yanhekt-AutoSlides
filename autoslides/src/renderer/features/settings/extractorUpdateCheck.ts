import { compareSemver } from '@common/semver'
import { overrides } from '@shared/overrideRegistry'

/** helper = AutoSlides Extractor Helper; app = the desktop app; custom = a picked executable. */
export type ExtractorSource = 'helper' | 'app' | 'custom'

export type ExtractorUpdateCheck =
  | { status: 'notInstalled' }
  | { status: 'upToDate'; source: ExtractorSource; currentVersion: string }
  /** A newer helper is out: an update for the helper, a switch for the desktop app. */
  | { status: 'hasUpdate'; source: ExtractorSource; currentVersion: string; latestVersion: string }
  | { status: 'failed'; error: string }

/**
 * Compares the extractor in use with the newest AutoSlides Extractor Helper.
 * The helper and the desktop app share version numbers, so one comparison
 * serves both. A missing extractor, or one whose version is unknown, is
 * `notInstalled`: the app update check never offers a first install, only
 * Settings does. A picked executable (`custom`) is never offered anything.
 */
export async function checkExtractorUpdate(): Promise<ExtractorUpdateCheck> {
  try {
    const installed = overrides.qtExtractorStatus ?? await window.electronAPI.qtExtractor.getStatus()
    const currentVersion = installed.ok ? installed.version || '' : ''
    if (!currentVersion) return { status: 'notInstalled' }
    const source: ExtractorSource = installed.source || 'custom'

    const res = await window.electronAPI.extractorHelper.checkLatest()
    if (!res.success) return { status: 'failed', error: res.error || 'Unknown error' }

    const latestVersion = res.version || ''
    if (res.supported && source !== 'custom' && latestVersion && compareSemver(latestVersion, currentVersion) > 0) {
      return { status: 'hasUpdate', source, currentVersion, latestVersion }
    }
    return { status: 'upToDate', source, currentVersion }
  } catch (error) {
    return { status: 'failed', error: error instanceof Error ? error.message : String(error) }
  }
}
