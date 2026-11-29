<template>
  <!-- Auto Extraction After Download -->
  <div class="advanced-setting-section">
    <div class="section-header-with-action">
      <h4>{{ $t('advanced.qtExtractor.title') }}</h4>
    </div>
    <p class="section-help-text">{{ $t('advanced.qtExtractor.titleDescription') }}</p>

    <div class="setting-item">
      <div class="auto-post-processing-control">
        <label class="checkbox-label">
          <input type="checkbox" v-model="tempQtExtractorAutoRun" />
          {{ $t('advanced.qtExtractor.autoRun') }}
        </label>
        <label class="checkbox-label" :class="{ 'checkbox-label-disabled': !tempQtExtractorAutoRun }">
          <input
            type="checkbox"
            v-model="tempQtExtractorAutoPostProcess"
            :disabled="!tempQtExtractorAutoRun"
          />
          {{ $t('advanced.qtExtractor.autoPostProcess') }}
        </label>
      </div>
    </div>

    <!-- Extractor binary path -->
    <div class="setting-item">
      <label for="settings-playback-advanced-qtextractor-section" class="setting-label">{{ $t('advanced.qtExtractor.section') }}</label>
      <div class="setting-description extractor-description">
        {{ $t('advanced.qtExtractor.sectionDescription') }}
        <a
          :href="EXTRACTOR_REPO_URL"
          class="external-link"
          @click.prevent="openExtractorRepository"
        >
          {{ $t('advanced.qtExtractor.sourceLink') }}
        </a>
      </div>

      <div class="extractor-config-box">
        <!-- Status + feature capabilities (above default paths) -->
        <div class="extractor-status-panel">
          <div class="extractor-status-section">
            <div class="extractor-section-header">
              {{ $t('advanced.qtExtractor.statusTitle') }}
            </div>
            <div class="extractor-status-row">
              <div
                class="extractor-status-line"
                :class="{
                  ok: qtExtractorStatusOk,
                  error: !qtExtractorStatusOk && !!qtExtractorStatusError,
                  unknown: !qtExtractorStatusOk && !qtExtractorStatusError
                }"
                :title="qtExtractorStatusError || ''"
              >
                <span class="extractor-status-dot"></span>
                <span v-if="qtExtractorStatusOk">
                  {{ $t('advanced.qtExtractor.statusReady') }}<span v-if="qtExtractorStatusVersion"> · v{{ qtExtractorStatusVersion }}</span><span v-if="qtExtractorSource"> · {{ $t(`advanced.qtExtractor.source.${qtExtractorSource}`) }}</span>
                </span>
                <span v-else-if="qtExtractorStatusError">{{ $t('advanced.qtExtractor.statusMissing') }}</span>
                <span v-else>{{ $t('advanced.qtExtractor.statusUnknown') }}</span>
              </div>
              <button
                type="button"
                class="secondary-btn extractor-action-btn"
                :disabled="checkingForExtractorUpdates"
                @click="handleExtractorAction"
              >
                {{
                  qtExtractorSource === 'helper'
                    ? (checkingForExtractorUpdates ? $t('advanced.qtExtractor.checkingForUpdates') : $t('advanced.qtExtractor.checkForUpdates'))
                    : qtExtractorSource
                      ? $t('advanced.qtExtractor.switchToHelper')
                      : $t('advanced.qtExtractor.install')
                }}
              </button>
            </div>
          </div>

          <div class="extractor-features">
            <div class="extractor-features-header">
              {{ $t('advanced.qtExtractor.featuresTitle') }}
            </div>
            <div class="extractor-features-table">
              <div class="extractor-features-table-header">
                <span class="col-name">{{ $t('advanced.qtExtractor.colFeature') }}</span>
                <span class="col-version">{{ $t('advanced.qtExtractor.colRequiredVersion') }}</span>
                <span class="col-status">{{ $t('advanced.qtExtractor.colStatus') }}</span>
              </div>
              <div
                v-for="row in qtFeatureRows"
                :key="row.id"
                class="extractor-feature-row"
              >
                <span class="col-name">{{ $t(row.labelKey) }}</span>
                <span class="col-version">v{{ row.minVersion }}+</span>
                <span class="col-status">
                  <span
                    class="extractor-feature-status-text"
                    :class="row.supported ? 'supported' : 'unsupported'"
                  >
                    <template v-if="!qtExtractorStatusOk">
                      {{ $t('advanced.qtExtractor.featureNeedsInstall') }}
                    </template>
                    <template v-else-if="row.supported">
                      {{ $t('advanced.qtExtractor.featureSupported') }}
                    </template>
                    <template v-else>
                      {{ $t('advanced.qtExtractor.featureRequires', { version: row.minVersion }) }}
                    </template>
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>

        <div class="extractor-reference">
          <div class="extractor-reference-header">
            <span>{{ $t('advanced.qtExtractor.defaultExecutables') }}</span>
            <button type="button" class="btn btn--ghost btn--sm" @click="showAllExtractorPlatforms = !showAllExtractorPlatforms">
              {{ showAllExtractorPlatforms ? $t('advanced.qtExtractor.showCurrentPlatform') : $t('advanced.qtExtractor.showAllPlatforms') }}
            </button>
          </div>
          <div class="extractor-platform-list">
            <div v-for="row in visibleExtractorPlatforms" :key="row.id" class="extractor-platform-row">
              <span class="extractor-platform-name">{{ $t(row.labelKey) }}</span>
              <div class="extractor-path-stack">
                <code v-for="p in row.paths" :key="p">{{ p }}</code>
              </div>
            </div>
          </div>
        </div>

        <div class="extractor-path-row">
          <input id="settings-playback-advanced-qtextractor-section"
            type="text"
            class="extractor-path-input"
            :value="qtExtractorResolvedPath || qtExtractorBinaryPath"
            :placeholder="$t('advanced.qtExtractor.pathPlaceholder')"
            :title="qtExtractorResolvedPath || qtExtractorBinaryPath"
            readonly
          />
          <button
            type="button"
            class="extractor-refresh-btn"
            :title="qtExtractorVerifying ? $t('advanced.qtExtractor.refreshing') : $t('advanced.qtExtractor.refresh')"
            :disabled="qtExtractorVerifying"
            @click="qtExtractorVerify"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              :class="{ spinning: qtExtractorVerifying }"
            >
              <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
              <path d="M21 3v5h-5"/>
              <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
              <path d="M3 21v-5h5"/>
            </svg>
          </button>
          <button type="button" class="secondary-btn" @click="qtExtractorBrowseBinary">
            {{ $t('advanced.qtExtractor.browse') }}
          </button>
        </div>
      </div>
    </div>
  </div>

  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.download') }}</h4>
    <div class="setting-grid">
      <div class="setting-item">
        <label for="settings-playback-advanced-concurrentdownloadlimit" class="setting-label">{{ $t('advanced.concurrentDownloadLimit') }}</label>
        <div class="setting-description">{{ $t('advanced.concurrentDownloadDescription') }}</div>
        <select id="settings-playback-advanced-concurrentdownloadlimit"
          v-model="tempMaxConcurrentDownloads"
          class="select-field"
          @change="updateMaxConcurrentDownloads"
        >
          <option v-for="i in 10" :key="i" :value="i">{{ i }}</option>
        </select>
      </div>
      <div class="setting-item">
        <label for="settings-playback-advanced-downloadmaxworkers" class="setting-label">{{ $t('advanced.downloadMaxWorkers') }}</label>
        <div class="setting-description">{{ $t('advanced.downloadMaxWorkersDescription') }}</div>
        <select id="settings-playback-advanced-downloadmaxworkers"
          v-model="tempDownloadMaxWorkers"
          class="select-field"
          @change="updateDownloadMaxWorkers"
        >
          <option v-for="v in [1, 2, 4, 8, 16, 32]" :key="v" :value="v">{{ v }}</option>
        </select>
      </div>
      <div class="setting-item full-width">
        <label for="settings-playback-advanced-downloadnumretries" class="setting-label">{{ $t('advanced.downloadNumRetries') }}</label>
        <select id="settings-playback-advanced-downloadnumretries"
          v-model="tempDownloadNumRetries"
          class="select-field"
          @change="updateDownloadNumRetries"
        >
          <option v-for="v in [5, 10, 15, 20, 30]" :key="v" :value="v">{{ v }}</option>
        </select>
      </div>
    </div>
  </div>

  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.videoPlayback') }}</h4>
    <!-- Two per row, like the auto-crop parameters; related settings share a row. -->
    <div class="setting-grid">
      <div class="setting-item">
        <label for="settings-playback-advanced-videoerrorretrycount" class="setting-label">{{ $t('advanced.videoErrorRetryCount') }}</label>
        <div class="setting-description">{{ $t('advanced.videoErrorDescription') }}</div>
        <select id="settings-playback-advanced-videoerrorretrycount"
          v-model="tempVideoRetryCount"
          class="select-field"
          @change="updateVideoRetryCount"
        >
          <option v-for="i in 6" :key="i" :value="i + 4">{{ i + 4 }}</option>
        </select>
      </div>
      <div class="setting-item">
        <label for="settings-playback-advanced-videotokenrefresh" class="setting-label">{{ $t('advanced.videoTokenRefresh') }}</label>
        <div class="setting-description">{{ $t('advanced.videoTokenRefreshDescription') }}</div>
        <select id="settings-playback-advanced-videotokenrefresh"
          v-model="tempVideoTokenRefreshSeconds"
          class="select-field"
        >
          <option v-for="opt in videoTokenRefreshOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
        </select>
      </div>
      <div class="setting-item">
        <label class="setting-label">{{ $t('advanced.preferMicAudio') }}</label>
        <div class="setting-description">{{ $t('advanced.preferMicAudioDescription') }}</div>
        <div class="prevent-sleep-control">
          <label class="checkbox-label">
            <input
              type="checkbox"
              v-model="tempPreferMicAudioByDefault"
            />
            {{ $t('advanced.enablePreferMicAudio') }}
          </label>
        </div>
      </div>
      <div class="setting-item">
        <label class="setting-label">{{ $t('advanced.checkMicAudio') }}</label>
        <div class="setting-description">{{ $t('advanced.checkMicAudioDescription') }}</div>
        <div class="prevent-sleep-control">
          <label class="checkbox-label">
            <input
              type="checkbox"
              v-model="tempCheckMicAudioBeforeOffering"
            />
            {{ $t('advanced.enableCheckMicAudio') }}
          </label>
        </div>
      </div>
      <div class="setting-item" :class="{ 'full-width': tempYanhe2CaptionMode !== 'offset' }">
        <label for="settings-playback-advanced-yanhe2captions" class="setting-label">{{ $t('advanced.yanhe2Captions') }}</label>
        <div class="setting-description">{{ $t('advanced.yanhe2CaptionsDescription') }}</div>
        <select id="settings-playback-advanced-yanhe2captions" v-model="tempYanhe2CaptionMode" class="select-field">
          <option value="auto">{{ $t('advanced.yanhe2CaptionsAuto') }}</option>
          <option value="offset">{{ $t('advanced.yanhe2CaptionsFixedDelay') }}</option>
        </select>
      </div>
      <div v-if="tempYanhe2CaptionMode === 'offset'" class="setting-item">
        <label for="settings-playback-advanced-yanhe2captiondelay" class="setting-label">{{ $t('advanced.yanhe2CaptionDelay') }}</label>
        <div class="setting-description">{{ $t('advanced.yanhe2CaptionDelayDescription') }}</div>
        <div class="slide-interval-group">
          <div class="slide-interval-input-wrapper">
            <input id="settings-playback-advanced-yanhe2captiondelay"
              v-model.number="tempYanhe2CaptionOffsetSeconds"
              type="number"
              class="slide-interval-input"
              step="0.5"
              :min="-YANHE2_CAPTION_OFFSET_LIMIT"
              :max="YANHE2_CAPTION_OFFSET_LIMIT"
            />
            <span class="interval-unit">{{ $t('settings.seconds') }}</span>
          </div>
        </div>
      </div>
      <div class="setting-item">
        <label class="setting-label">{{ $t('advanced.resumeServerProgress') }}</label>
        <div class="setting-description">{{ $t('advanced.resumeServerProgressDescription') }}</div>
        <div class="prevent-sleep-control">
          <label class="checkbox-label">
            <input
              type="checkbox"
              v-model="tempResumeFromServerProgress"
            />
            {{ $t('advanced.enableResumeServerProgress') }}
          </label>
        </div>
      </div>
      <div class="setting-item">
        <label class="setting-label">{{ $t('advanced.resumeServerProgressLectures') }}</label>
        <div class="setting-description">{{ $t('advanced.resumeServerProgressLecturesDescription') }}</div>
        <div class="prevent-sleep-control">
          <label class="checkbox-label">
            <input
              type="checkbox"
              v-model="tempResumeFromServerProgressLectures"
            />
            {{ $t('advanced.enableResumeServerProgressLectures') }}
          </label>
        </div>
      </div>
      <div class="setting-item">
        <label class="setting-label">{{ $t('advanced.showMorePlaybackSpeed') }}</label>
        <div class="setting-description">{{ $t('advanced.showMorePlaybackSpeedDescription') }}</div>
        <div class="prevent-sleep-control">
          <label class="checkbox-label">
            <input
              type="checkbox"
              v-model="tempShowMorePlaybackSpeed"
            />
            {{ $t('advanced.enableShowMorePlaybackSpeed') }}
          </label>
        </div>
      </div>
      <div class="setting-item">
        <label class="setting-label">{{ $t('advanced.preventSystemSleep') }}</label>
        <div class="setting-description">{{ $t('advanced.preventSystemSleepDescription') }}</div>
        <div class="prevent-sleep-control">
          <label class="checkbox-label">
            <input
              type="checkbox"
              v-model="tempPreventSystemSleep"
            />
            {{ $t('advanced.enablePreventSleep') }}
          </label>
        </div>
      </div>
      <!-- macOS has no tray icon: the Dock brings the window back. -->
      <div class="setting-item full-width">
        <label class="setting-label">{{ $t(isMac ? 'advanced.closeToTrayMac' : 'advanced.closeToTray') }}</label>
        <div class="setting-description">{{ $t(isMac ? 'advanced.closeToTrayMacDescription' : 'advanced.closeToTrayDescription') }}</div>
        <div class="prevent-sleep-control">
          <label class="checkbox-label">
            <input type="checkbox" v-model="tempCloseToTray" />
            {{ $t('advanced.enableCloseToTray') }}
          </label>
        </div>
      </div>
    
    </div>
  </div>

  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.homePreviewTitle') }}</h4>
    <div class="setting-item">
      <label class="setting-label">{{ $t('advanced.homePreviewFromVideo') }}</label>
      <div class="setting-description">{{ $t('advanced.homePreviewFromVideoDescription') }}</div>
      <div class="prevent-sleep-control">
        <label class="checkbox-label">
          <input type="checkbox" v-model="tempPreviewFromVideo" />
          {{ $t('advanced.homePreviewEnableFromVideo') }}
        </label>
      </div>
    </div>
    <div class="setting-item">
      <label for="settings-playback-advanced-homepreviewseek" class="setting-label">{{ $t('advanced.homePreviewSeek') }}</label>
      <div class="setting-description">{{ $t('advanced.homePreviewSeekDescription') }}</div>
      <select id="settings-playback-advanced-homepreviewseek"
        v-model="tempPreviewSeekSeconds"
        class="select-field"
        :disabled="!tempPreviewFromVideo"
      >
        <option v-for="v in [30, 60, 90, 120, 150, 180, 240, 300]" :key="v" :value="v">{{ v }}s</option>
      </select>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { YANHE2_CAPTION_OFFSET_LIMIT } from '@common/types'
import { EXTRACTOR_REPO_URL } from '@common/serviceUrls'
import { useI18n } from 'vue-i18n'
import { createLogger } from '@shared/utils/logger';
const log = createLogger('PlaybackSettingsTab');
import { useSettingsContext } from '@features/settings/settingsContext'

const { t } = useI18n()
const { advanced } = useSettingsContext()

const isMac = navigator.userAgent.includes('Mac')

// Default Executable Locations: the platform this app runs on, the rest on request.
// Keep in step with DEFAULT_BINARY_PATHS in main/extraction/qtExtractorService.ts.
const EXTRACTOR_PLATFORMS = [
  { id: 'mac', labelKey: 'advanced.qtExtractor.platformMacOS', paths: ['/Applications/AutoSlides Extractor.app/Contents/MacOS/AutoSlidesExtractor'] },
  { id: 'windows', labelKey: 'advanced.qtExtractor.platformWindows', paths: [
    'C:\\Program Files\\AutoSlides Extractor\\AutoSlidesExtractor.exe',
    'C:\\Program Files (x86)\\AutoSlides Extractor\\AutoSlidesExtractor.exe',
  ] },
  { id: 'linux', labelKey: 'advanced.qtExtractor.platformLinux', paths: [
    '/opt/autoslides-extractor/bin/AutoSlidesExtractor',
    '/usr/bin/AutoSlidesExtractor',
    '~/Applications/AutoSlides-Extractor.AppImage',
  ] },
] as const
const currentExtractorPlatform = isMac ? 'mac' : navigator.userAgent.includes('Windows') ? 'windows' : 'linux'
const showAllExtractorPlatforms = ref(false)
const visibleExtractorPlatforms = computed(() => showAllExtractorPlatforms.value
  ? EXTRACTOR_PLATFORMS
  : EXTRACTOR_PLATFORMS.filter(row => row.id === currentExtractorPlatform))

// Video-token refresh interval choices (seconds), spanning 10s–10min.
const videoTokenRefreshOptions = computed(() => [
  { value: 10, label: t('advanced.durationSeconds', { n: 10 }) },
  { value: 30, label: t('advanced.durationSeconds', { n: 30 }) },
  { value: 60, label: t('advanced.durationMinutes', { n: 1 }) },
  { value: 120, label: t('advanced.durationMinutes', { n: 2 }) },
  { value: 180, label: t('advanced.durationMinutes', { n: 3 }) },
  { value: 300, label: t('advanced.durationMinutes', { n: 5 }) },
  { value: 420, label: t('advanced.durationMinutes', { n: 7 }) },
  { value: 600, label: t('advanced.durationMinutes', { n: 10 }) },
])

const {
  tempShowMorePlaybackSpeed,
  tempPreferMicAudioByDefault,
  tempCheckMicAudioBeforeOffering,
  tempYanhe2CaptionMode,
  tempYanhe2CaptionOffsetSeconds,
  tempResumeFromServerProgress,
  tempResumeFromServerProgressLectures,
  tempPreventSystemSleep,
  tempCloseToTray,
  tempMaxConcurrentDownloads,
  tempDownloadMaxWorkers,
  tempDownloadNumRetries,
  tempVideoRetryCount,
  tempVideoTokenRefreshSeconds,
  tempPreviewFromVideo,
  tempPreviewSeekSeconds,
  updateMaxConcurrentDownloads,
  updateDownloadMaxWorkers,
  updateDownloadNumRetries,
  updateVideoRetryCount,
} = advanced.general

const {
  tempQtExtractorAutoRun,
  tempQtExtractorAutoPostProcess,
  qtExtractorStatusOk,
  qtExtractorStatusVersion,
  qtExtractorStatusError,
  qtExtractorVerifying,
  checkingForExtractorUpdates,
  qtExtractorBinaryPath,
  qtExtractorResolvedPath,
  qtExtractorSource,
  qtFeatureRows,
  qtExtractorVerify,
  qtExtractorBrowseBinary,
  openExtractorInstallModal,
  checkForExtractorUpdates,
} = advanced.extractor

// Helper in use: check for its update. Anything else (nothing, the desktop
// app, a picked executable): the dialog installs the helper.
const handleExtractorAction = () => {
  if (qtExtractorSource.value === 'helper') {
    void checkForExtractorUpdates(t)
  } else {
    openExtractorInstallModal()
  }
}

const openExtractorRepository = async () => {
  try {
    await window.electronAPI.shell.openExternal(EXTRACTOR_REPO_URL)
  } catch (error) {
    log.error('Failed to open AutoSlides Extractor repository:', error)
  }
}
</script>

<style scoped>
.checkbox-label-disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.checkbox-label-disabled input[type="checkbox"] {
  cursor: not-allowed;
}

/* Section header with a right-aligned action button (e.g. Install Extractor).
   Sits at the top of an .advanced-setting-section in place of a bare h4.
   The h4's usual bottom-border separator is moved onto this wrapper so it
   runs full width below both the title and the action pill. */
.section-header-with-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0 0 16px 0;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border-color);
}
.section-header-with-action h4 {
  margin: 0;
  padding: 0;
  border-bottom: none;
}
.section-help-text {
  margin: 0 0 12px 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.extractor-description .external-link {
  white-space: nowrap;
}

.extractor-config-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--bg-subtle);
}

.extractor-status-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border-color);
}

.extractor-status-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.extractor-section-header,
.extractor-features-header {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}

.extractor-status-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 12px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--bg-elevated);
}

.extractor-action-btn {
  font-size: 12px;
  font-weight: 500;
  padding: 5px 12px;
  white-space: nowrap;
}

.extractor-features {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.extractor-features-table {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  background: var(--bg-elevated);
  overflow: hidden;
}

.extractor-features-table-header {
  display: grid;
  grid-template-columns: minmax(140px, 1fr) 140px 130px;
  align-items: center;
  gap: 12px;
  padding: 6px 12px;
  background: rgba(255, 255, 255, 0.03);
  border-bottom: 1px solid var(--border-color);
  font-size: 10.5px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--text-muted);
}

.extractor-features-table-header .col-status {
  text-align: right;
}

.extractor-feature-row {
  display: grid;
  grid-template-columns: minmax(140px, 1fr) 140px 130px;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  font-size: 11px;
  line-height: 1.4;
  border-bottom: 1px solid var(--border-color);
}

.extractor-feature-row:last-child {
  border-bottom: none;
}

.col-name {
  color: var(--text-primary);
  font-weight: 500;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.col-version {
  color: var(--text-secondary);
  font-family: 'SF Mono', 'Monaco', 'Menlo', 'Consolas', monospace;
  font-size: 11px;
}

.col-status {
  display: flex;
  justify-content: flex-end;
}

.extractor-feature-status-text {
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}

.extractor-feature-status-text.supported {
  color: var(--success);
}

.extractor-feature-status-text.unsupported {
  color: var(--warning);
}

.extractor-reference {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border-color);
}

.extractor-reference-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}

.extractor-platform-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.extractor-platform-row {
  display: grid;
  grid-template-columns: 68px minmax(0, 1fr);
  align-items: start;
  gap: 8px;
  font-size: 11px;
  line-height: 1.4;
}

.extractor-platform-name {
  color: var(--text-secondary);
  font-weight: 600;
}

.extractor-platform-row code {
  min-width: 0;
  color: var(--text-primary);
}

.extractor-platform-row code {
  display: block;
  padding: 2px 5px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-input);
  border-radius: 4px;
  font-family: 'SF Mono', 'Monaco', 'Menlo', 'Consolas', monospace;
  font-size: 10.5px;
  overflow-wrap: anywhere;
}

.extractor-path-stack {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}

/* Round pill button next to a section title — modelled on .variant-badge
   (AI Prompts → Distinguish 3 classes) but white/neutral and clickable. */
.section-action-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 10px;
  border-radius: 12px;
  font-size: 11px;
  font-weight: 500;
  background-color: var(--bg-input);
  color: var(--text-primary);
  border: 1px solid var(--border-color);
  cursor: pointer;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s;
  white-space: nowrap;
}
.section-action-pill:hover {
  background-color: var(--bg-hover);
  border-color: var(--accent);
}

/* Single-row layout: [path input ............] [↻ icon] [Browse] */
.extractor-path-row {
  display: flex;
  align-items: stretch;
  gap: 6px;
}
.extractor-path-input {
  flex: 1;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  font-size: 12px;
  background: var(--bg-input);
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* SVG icon button — combined auto-detect + verify. Mirrors the .refresh-btn
   used in the AI builtin model display, but styled as a bordered control to
   sit between the path input and Browse button. */
.extractor-refresh-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid var(--border-color);
  background: var(--bg-input);
  color: var(--text-primary);
  border-radius: 4px;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.2s, border-color 0.2s, color 0.2s;
}
.extractor-refresh-btn:hover:not(:disabled) {
  background-color: var(--bg-hover);
  border-color: var(--accent);
}
.extractor-path-input::placeholder {
  color: var(--text-muted);
}

.extractor-refresh-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.extractor-refresh-btn .spinning {
  animation: spin 0.8s linear infinite;
}

/* Status text inside the redesigned Extractor Status row. */
.extractor-status-line {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
}
.extractor-status-line .extractor-status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: var(--border-strong);
  flex-shrink: 0;
}
.extractor-status-line.ok { color: var(--text-primary); }
.extractor-status-line.ok .extractor-status-dot { background-color: var(--success); }
.extractor-status-line.error { color: var(--text-primary); }
.extractor-status-line.error .extractor-status-dot { background-color: var(--danger); }
.extractor-status-line.unknown .extractor-status-dot { background-color: var(--border-strong); }
</style>
