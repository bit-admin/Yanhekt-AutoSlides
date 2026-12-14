<template>
  <Teleport to="body">
  <!-- Update Modal -->
  <div v-if="showUpdateModal" class="modal-overlay installer-modal-overlay" @click="closeUpdateModal">
    <div v-dialog="{ close: closeUpdateModal }" class="modal-content installer-modal update-modal" @click.stop>
      <div class="modal-header">
        <h3>{{ $t('titlebar.updateModal.title') }}</h3>
        <button @click="closeUpdateModal" class="btn--icon">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"/>
            <line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>

      <div class="modal-body">
        <!-- Version Info -->
        <div class="version-header">
          <div class="badge badge--version">v{{ releaseInfo?.latestVersion }}</div>
          <div class="version-meta">
            <span class="current-version">{{ $t('titlebar.updateModal.currentVersion') }}: v{{ releaseInfo?.currentVersion }}</span>
            <span v-if="releaseInfo?.publishedAt" class="publish-date">{{ formatDate(releaseInfo.publishedAt) }}</span>
          </div>
        </div>

        <!-- Release Notes -->
        <div class="release-notes-section">
          <h4>{{ $t('titlebar.updateModal.releaseNotes') }}</h4>
          <div class="release-notes-scroll" @click="handleReleaseNotesClick">
            <div class="markdown-body" v-html="releaseInfo?.releaseBody || $t('titlebar.updateModal.noReleaseNotes')"></div>
          </div>
        </div>

        <!-- Download Section -->
        <div class="download-section">
          <!-- Download Buttons -->
          <div v-if="!isDownloading && !downloadedFile" class="download-assets">
            <div v-for="asset in releaseInfo?.assets" :key="asset.name" class="asset-item">
              <div class="asset-info">
                <span class="asset-name">{{ asset.name }}</span>
                <span class="asset-size">{{ asset.formattedSize }}</span>
              </div>
              <div class="asset-actions">
                <button class="download-btn" @click="startDownload(asset.url, asset.name)">
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/>
                  </svg>
                  {{ $t('titlebar.updateModal.downloadFromGitHub') }}
                </button>
                <button class="download-btn secondary" @click="startDownload(asset.proxyUrl, asset.name)">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="7,10 12,15 17,10"/>
                    <line x1="12" y1="15" x2="12" y2="3"/>
                  </svg>
                  {{ $t('titlebar.updateModal.downloadWithProxy') }}
                </button>
              </div>
            </div>
          </div>

          <!-- Download Progress -->
          <div v-if="isDownloading" class="download-progress-section">
            <div class="progress-header">
              <span class="progress-label">{{ $t('titlebar.updateModal.downloading') }}</span>
              <span class="progress-percent">{{ downloadProgress.percent }}%</span>
            </div>
            <div class="progress-bar">
              <div class="progress-fill" :style="{ width: downloadProgress.percent + '%' }"></div>
            </div>
            <div class="progress-footer">
              <span class="progress-bytes">{{ formatBytes(downloadProgress.downloaded) }} / {{ formatBytes(downloadProgress.total) }}</span>
              <button class="btn btn--sm" @click="cancelDownload">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <line x1="18" y1="6" x2="6" y2="18"/>
                  <line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
                {{ $t('titlebar.updateModal.cancelDownload') }}
              </button>
            </div>
          </div>

          <!-- Download Complete -->
          <div v-if="downloadedFile && !isDownloading" class="download-complete-section">
            <div class="complete-badge">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="20,6 9,17 4,12"/>
              </svg>
              <span>{{ $t('titlebar.updateModal.downloadComplete') }}</span>
            </div>
            <p v-if="releaseInfo?.inPlaceUpdate" class="complete-hint">
              {{ $t('titlebar.updateModal.installsOnQuit') }}
            </p>
            <!-- An ad-hoc signature changes every release, so the keychain asks
                 again for the key that encrypts saved cookies. A release
                 signed with the same certificate as the installed one does
                 not ask, but the first signed update still does. -->
            <p v-if="isMacOS" class="complete-hint">
              {{ $t('titlebar.updateModal.macKeychainNotice') }}
            </p>
            <div class="complete-actions">
              <button v-if="!releaseInfo?.inPlaceUpdate" class="btn action-btn" @click="openDownloadFolder">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
                </svg>
                {{ $t('titlebar.updateModal.openDownloadFolder') }}
              </button>
              <button class="btn btn--primary action-btn" @click="installUpdate">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="7,10 12,15 17,10"/>
                  <line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                {{ releaseInfo?.inPlaceUpdate ? $t('titlebar.updateModal.restartToUpdate') : $t('titlebar.updateModal.installUpdate') }}
              </button>
            </div>

            <!-- macOS Quarantine Notice (not for Sparkle, which clears quarantine) -->
            <QuarantineNotice
              v-if="isMacOS && !releaseInfo?.inPlaceUpdate"
              :message="$t('titlebar.updateModal.macQuarantineNotice')"
              :command="MAC_QUARANTINE_COMMAND"
            />
          </div>
        </div>
      </div>

      <div class="modal-actions">
        <button v-if="isAutoCheck" class="btn" @click="skipFor7Days">{{ $t('titlebar.skipFor7Days') }}</button>
        <button class="btn btn--primary" @click="closeUpdateModal">
          {{ isAutoCheck ? $t('titlebar.remindMeLater') : $t('titlebar.updateModal.close') }}
        </button>
      </div>
    </div>
  </div>

  <!-- A newer AutoSlides Extractor Helper, offered when the app itself is up to date -->
  <ExtractorInstallModal
    :visible="showExtractorModal"
    :source="extractorSource"
    :current-version="extractorVersion"
    :auto-check="isAutoCheck"
    @close="closeExtractorModal"
    @skip="skipFor7Days"
  />
  </Teleport>
</template>

<script setup lang="ts">
import { vDialog } from '@shared/ui/dialog'
import { createLogger } from '@shared/utils/logger';
const log = createLogger('UpdateManager');
import { ref, onMounted, onUnmounted } from 'vue'
import { localeTag } from '@shared/i18n'
import { useI18n } from 'vue-i18n'
import '../../assets/github-markdown.css'
import QuarantineNotice from '../shell/QuarantineNotice.vue'
import ExtractorInstallModal from '../settings/ExtractorInstallModal.vue'
import { checkExtractorUpdate, type ExtractorSource, type ExtractorUpdateCheck } from '@features/settings/extractorUpdateCheck'

interface ReleaseAsset {
  name: string
  url: string
  size: number
  formattedSize: string
  proxyUrl: string
}

interface ReleaseInfo {
  success: boolean
  hasUpdate: boolean
  currentVersion: string
  latestVersion: string
  releaseUrl: string
  releaseBody: string
  publishedAt: string
  inPlaceUpdate: boolean
  assets: ReleaseAsset[]
}

interface DownloadProgress {
  downloaded: number
  total: number
  percent: number
}

const { t: $t } = useI18n()

const isMacOS = ref(false)
const MAC_QUARANTINE_COMMAND = 'sudo xattr -dr com.apple.quarantine /Applications/AutoSlides.app'

const showUpdateModal = ref(false)
const releaseInfo = ref<ReleaseInfo | null>(null)
const isDownloading = ref(false)
const downloadedFile = ref<string | null>(null)
const downloadProgress = ref<DownloadProgress>({ downloaded: 0, total: 0, percent: 0 })
const isAutoCheck = ref(false)
const showExtractorModal = ref(false)
const extractorVersion = ref('')
const extractorSource = ref<ExtractorSource | ''>('')

let cleanupDownloadProgress: (() => void) | null = null
let cleanupDownloadComplete: (() => void) | null = null
let cleanupDownloadError: (() => void) | null = null
let cleanupPromptQuit: (() => void) | null = null
let cleanupCheckForUpdates: (() => void) | null = null
let cleanupAutoCheck: (() => void) | null = null

onMounted(() => {
  isMacOS.value = navigator.userAgent.toLowerCase().includes('mac')

  cleanupCheckForUpdates = window.electronAPI.update.onCheckForUpdates(() => {
    checkForUpdates()
  })

  cleanupAutoCheck = window.electronAPI.update.onAutoCheckForUpdates(() => {
    autoCheckForUpdates()
  })

  cleanupDownloadProgress = window.electronAPI.update.onDownloadProgress((progress: DownloadProgress) => {
    downloadProgress.value = progress
  })

  cleanupDownloadComplete = window.electronAPI.update.onDownloadComplete((filename: string) => {
    downloadedFile.value = filename
    isDownloading.value = false
  })

  cleanupDownloadError = window.electronAPI.update.onDownloadError((error: string) => {
    isDownloading.value = false
    log.error('Download error:', error)
    if (isSignatureError(error)) {
      void showSignatureError(error)
      return
    }
    void window.electronAPI.dialog?.showMessageBox?.({
      type: 'error',
      title: $t('titlebar.updateModal.downloadFailed'),
      message: error,
      buttons: [$t('titlebar.ok')]
    })
  })

  cleanupPromptQuit = window.electronAPI.update.onPromptQuit(() => {
    promptQuitAndInstall()
  })
})

onUnmounted(() => {
  if (cleanupCheckForUpdates) cleanupCheckForUpdates()
  if (cleanupAutoCheck) cleanupAutoCheck()
  if (cleanupDownloadProgress) cleanupDownloadProgress()
  if (cleanupDownloadComplete) cleanupDownloadComplete()
  if (cleanupDownloadError) cleanupDownloadError()
  if (cleanupPromptQuit) cleanupPromptQuit()
})

const formatDate = (dateString: string): string => {
  const date = new Date(dateString)
  return date.toLocaleDateString(localeTag(), { year: 'numeric', month: 'long', day: 'numeric' })
}

const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 Bytes'
  const k = 1024
  const sizes = ['Bytes', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
}

const openUpdateModal = (fromAutoCheck = false) => {
  isAutoCheck.value = fromAutoCheck
  showUpdateModal.value = true
}

const closeUpdateModal = () => {
  showUpdateModal.value = false
  isAutoCheck.value = false
  if (!isDownloading.value) {
    downloadedFile.value = null
    downloadProgress.value = { downloaded: 0, total: 0, percent: 0 }
  }
}

const openExtractorModal = (source: ExtractorSource, currentVersion: string, fromAutoCheck = false) => {
  extractorSource.value = source
  extractorVersion.value = currentVersion
  isAutoCheck.value = fromAutoCheck
  showExtractorModal.value = true
}

const closeExtractorModal = () => {
  showExtractorModal.value = false
  isAutoCheck.value = false
}

// One skip covers both the app and the extractor.
const skipFor7Days = async () => {
  const skipUntilTimestamp = Date.now() + 7 * 24 * 60 * 60 * 1000
  await window.electronAPI.config.setSkipUpdateCheckUntil(skipUntilTimestamp)
  closeUpdateModal()
  closeExtractorModal()
}

const handleReleaseNotesClick = (event: MouseEvent) => {
  const target = event.target as HTMLElement
  const link = target.closest('a')
  if (link) {
    event.preventDefault()
    event.stopPropagation()
    const href = link.getAttribute('href')
    if (href) {
      window.electronAPI.shell.openExternal(href)
    }
  }
}

const startDownload = async (url: string, filename: string) => {
  isDownloading.value = true
  downloadedFile.value = null
  downloadProgress.value = { downloaded: 0, total: 0, percent: 0 }

  try {
    await window.electronAPI.update.downloadUpdate(url, filename)
  } catch (error) {
    log.error('Failed to start download:', error)
    isDownloading.value = false
  }
}

const cancelDownload = async () => {
  try {
    await window.electronAPI.update.cancelDownload()
    isDownloading.value = false
    downloadProgress.value = { downloaded: 0, total: 0, percent: 0 }
  } catch (error) {
    log.error('Failed to cancel download:', error)
  }
}

const openDownloadFolder = async () => {
  try {
    await window.electronAPI.update.openDownloadFolder()
  } catch (error) {
    log.error('Failed to open download folder:', error)
  }
}

const installUpdate = async () => {
  if (!downloadedFile.value) return

  // In-place update (Windows installer, macOS Sparkle): main quits, installs
  // and reopens the app.
  if (releaseInfo.value?.inPlaceUpdate) {
    const response = await window.electronAPI.dialog?.showMessageBox?.({
      type: 'question',
      title: $t('titlebar.updateModal.confirmRestart'),
      message: $t('titlebar.updateModal.confirmRestartMessage'),
      buttons: [$t('titlebar.updateModal.restartNow'), $t('titlebar.updateModal.later')],
      defaultId: 0,
      cancelId: 1
    })
    if (response?.response !== 0) return
  }

  try {
    const result = await window.electronAPI.update.installUpdate(downloadedFile.value)
    if (!result.success && result.error && isSignatureError(result.error)) {
      downloadedFile.value = null
      await showSignatureError(result.error)
    }
  } catch (error) {
    log.error('Failed to install update:', error)
  }
}

// Main reports a failed signature check as `update-signature:<reason>`
// (updateDownloadService.ts) and has already deleted the file.
const isSignatureError = (error: string) => error.startsWith('update-signature:')

const showSignatureError = async (error: string) => {
  const reason = error.slice('update-signature:'.length)
  const response = await window.electronAPI.dialog?.showMessageBox?.({
    type: 'error',
    title: $t('titlebar.updateModal.verifyFailed'),
    message: reason === 'missing'
      ? $t('titlebar.updateModal.signatureMissingMessage')
      : $t('titlebar.updateModal.verifyFailedMessage'),
    detail: error,
    buttons: [$t('titlebar.updateModal.openReleasePage'), $t('titlebar.ok')],
    defaultId: 0,
    cancelId: 1
  })
  if (response?.response === 0 && releaseInfo.value?.releaseUrl) {
    window.electronAPI.shell.openExternal(releaseInfo.value.releaseUrl)
  }
}

const promptQuitAndInstall = async () => {
  const response = await window.electronAPI.dialog?.showMessageBox?.({
    type: 'question',
    title: $t('titlebar.updateModal.confirmQuit'),
    message: $t('titlebar.updateModal.confirmQuitMessage'),
    buttons: [$t('titlebar.updateModal.quit'), $t('titlebar.updateModal.later')],
    defaultId: 0,
    cancelId: 1
  })

  if (response?.response === 0) {
    // A real quit: closing the window leaves AutoSlides running in the Dock on
    // macOS, so the installer would find the old app still open.
    await window.electronAPI.app.quit()
  }
}

const checkForUpdates = async () => {
  try {
    const result = await window.electronAPI.update.checkForUpdates()

    if (!result.success) {
      await window.electronAPI.dialog?.showMessageBox?.({
        type: 'error',
        title: $t('titlebar.updateCheckFailed'),
        message: $t('titlebar.updateCheckFailedMessage'),
        detail: $t('titlebar.updateCheckFailedDetail', { error: result.error }),
        buttons: [$t('titlebar.ok')],
        defaultId: 0,
        cancelId: 0
      })
      return
    }

    if (result.hasUpdate) {
      releaseInfo.value = result
      downloadedFile.value = null
      downloadProgress.value = { downloaded: 0, total: 0, percent: 0 }
      isDownloading.value = false
      openUpdateModal()
    } else {
      // The app is current: check the Qt extractor next.
      const extractor: ExtractorUpdateCheck = await checkExtractorUpdate()
      if (extractor.status === 'hasUpdate') {
        openExtractorModal(extractor.source, extractor.currentVersion)
        return
      }
      if (extractor.status === 'failed') log.warn('Extractor update check failed:', extractor.error)
      await window.electronAPI.dialog?.showMessageBox?.({
        type: 'info',
        title: $t('titlebar.noUpdateAvailable'),
        message: $t('titlebar.noUpdateMessage'),
        detail: extractor.status === 'upToDate' && extractor.source !== 'custom'
          ? $t(extractor.source === 'helper' ? 'titlebar.noUpdateDetailWithHelper' : 'titlebar.noUpdateDetailWithExtractor', {
              currentVersion: result.currentVersion,
              extractorVersion: extractor.currentVersion,
            })
          : $t('titlebar.noUpdateDetail', { currentVersion: result.currentVersion }),
        buttons: [$t('titlebar.ok')],
        defaultId: 0,
        cancelId: 0
      })
    }
  } catch (error) {
    log.error('Failed to check for updates:', error)
  }
}

const autoCheckForUpdates = async () => {
  try {
    const skipUntil = await window.electronAPI.config.getSkipUpdateCheckUntil()
    if (Date.now() < skipUntil) {
      return
    }

    const oldFilesResult = await window.electronAPI.update.findOldUpdates()
    if (oldFilesResult.success && oldFilesResult.files && oldFilesResult.files.length > 0) {
      const response = await window.electronAPI.dialog?.showMessageBox?.({
        type: 'question',
        title: $t('titlebar.updateModal.oldFilesFound'),
        message: $t('titlebar.updateModal.oldFilesMessage', { count: oldFilesResult.files.length }),
        buttons: [$t('titlebar.updateModal.deleteOldFiles'), $t('titlebar.updateModal.keepOldFiles')],
        defaultId: 0,
        cancelId: 1
      })

      if (response?.response === 0) {
        await window.electronAPI.update.deleteOldUpdates(oldFilesResult.files)
      }
    }

    const result = await window.electronAPI.update.checkForUpdates()

    if (!result.success) {
      return
    }

    if (!result.hasUpdate) {
      const extractor = await checkExtractorUpdate()
      if (extractor.status === 'hasUpdate') openExtractorModal(extractor.source, extractor.currentVersion, true)
      return
    }

    releaseInfo.value = result
    downloadedFile.value = null
    downloadProgress.value = { downloaded: 0, total: 0, percent: 0 }
    isDownloading.value = false
    openUpdateModal(true)
  } catch {
    // Silently ignore all errors
  }
}

// Expose the public entry points so the parent (TitleBar) can trigger from menus.
defineExpose({
  checkForUpdates,
  autoCheckForUpdates,
  getCurrentVersion: () => releaseInfo.value?.currentVersion ?? ''
})
</script>

<style scoped>
/* Shared installer/update chrome lives in shared/styles/installerModal.css
   (namespaced under .installer-modal). Only update-specific extras here. */
.complete-hint {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--text-secondary);
}

.current-version {
  font-size: 12px;
  color: var(--text-secondary);
}
</style>
