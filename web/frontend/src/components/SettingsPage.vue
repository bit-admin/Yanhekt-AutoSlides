<template>
  <div class="settings-page">
    <!-- Scrollable body -->
    <div class="settings-body custom-scrollbar">
      <div class="tab-content">
        <div class="advanced-setting-section">
          <h4>{{ $t('advanced.appearance') }}</h4>
          <div class="setting-item">
            <div class="two-col-row">
              <div class="two-col-item">
                <label class="setting-label" for="settings-theme">{{ $t('settings.theme') }}</label>
                <select
                  id="settings-theme"
                  class="select-field"
                  :value="themeMode"
                  @change="onThemeChange"
                >
                  <option value="system">{{ $t('settings.followSystem') }}</option>
                  <option value="light">{{ $t('settings.light') }}</option>
                  <option value="dark">{{ $t('settings.dark') }}</option>
                </select>
              </div>
              <div class="two-col-item">
                <label class="setting-label" for="settings-language">{{ $t('settings.language') }}</label>
                <select
                  id="settings-language"
                  class="select-field"
                  :value="languageMode"
                  @change="onLanguageChange"
                >
                  <option value="system">{{ $t('settings.followSystem') }}</option>
                  <option value="en">{{ $t('settings.english') }}</option>
                  <option value="zh">{{ $t('settings.chinese') }}</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        <div class="advanced-setting-section">
          <h4>{{ $t('settings.videoPlaybackSection') }}</h4>
          <div class="setting-item">
            <label class="setting-toggle">
              <input
                type="checkbox"
                :checked="configStore.resumeFromServerProgress"
                @change="onResumeFromServerProgressChange"
              />
              <span>{{ $t('settings.enableResumeServerProgress') }}</span>
            </label>
            <div class="setting-description">{{ $t('settings.resumeServerProgressDescription') }}</div>
          </div>
        </div>

        <div class="advanced-setting-section">
          <h4>{{ $t('settings.slideExtractionSection') }}</h4>
          <div class="setting-item">
            <label class="setting-toggle">
              <input
                type="checkbox"
                :checked="configStore.autoPostProcessingLive"
                @change="onAutoPostProcessingChange"
              />
              <span>{{ $t('settings.enableAutoPostProcessing') }}</span>
            </label>
            <div class="setting-description">{{ $t('settings.autoPostProcessingDescription') }}</div>
          </div>
        </div>

        <div class="advanced-setting-section">
          <h4>{{ $t('settings.aiFilteringSection') }}</h4>

          <div class="setting-item">
            <label class="setting-toggle">
              <input
                type="checkbox"
                :checked="configStore.aiFilteringEnabled"
                @change="onAiEnabledChange"
              />
              <span>{{ $t('settings.enableAIFiltering') }}</span>
            </label>
            <div class="setting-description">{{ $t('settings.aiFilteringDescription') }}</div>
          </div>

          <div class="setting-item">
            <div class="setting-label">{{ $t('settings.aiServiceType') }}</div>

            <!-- One unified panel: tabs + body share a single border -->
            <div class="ai-panel">
              <!-- The WebVPN edition has the built-in service only (configStore). -->
              <div v-if="!webvpnEdition" class="ai-panel-tabs" role="radiogroup" :aria-label="$t('settings.aiServiceType')">
                <button
                  v-for="opt in aiServiceOptions"
                  :key="opt.value"
                  type="button"
                  role="radio"
                  class="ai-panel-tab"
                  :class="{ active: configStore.aiServiceType === opt.value }"
                  :aria-checked="configStore.aiServiceType === opt.value"
                  @click="setAiService(opt.value)"
                >
                  {{ opt.label }}
                </button>
              </div>

              <div class="ai-panel-body">
                <!-- Built-in -->
                <template v-if="configStore.aiServiceType === 'builtin'">
                  <div class="ai-status-row">
                    <span class="cloud-storage-dot" :class="authStore.isLoggedIn.value ? 'is-ready' : 'is-warning'"></span>
                    <div class="ai-status-text">
                      <span class="ai-status-title">{{ $t('settings.aiServiceBuiltin') }}</span>
                      <span class="ai-status-sub">{{ $t('settings.aiBuiltinDescription') }}</span>
                    </div>
                  </div>
                  <div v-if="!authStore.isLoggedIn.value" class="setting-hint setting-hint--warning">
                    {{ $t('settings.aiBuiltinRequiresLogin') }}
                  </div>
                </template>

                <!-- Custom OpenAI-compatible endpoint -->
                <template v-else>
                  <div class="ai-stack">
                    <div class="ai-field">
                      <label class="setting-label" for="settings-ai-custom-url">{{ $t('settings.aiCustomBaseUrl') }}</label>
                      <input
                        id="settings-ai-custom-url"
                        type="url"
                        class="text-input"
                        spellcheck="false"
                        autocomplete="off"
                        :value="configStore.aiCustomBaseUrl"
                        placeholder="https://api.example.com/v1"
                        @change="onCustomFieldChange('aiCustomBaseUrl', $event)"
                      />
                    </div>
                    <div class="ai-field">
                      <label class="setting-label" for="settings-ai-custom-key">{{ $t('settings.aiCustomApiKey') }}</label>
                      <input
                        id="settings-ai-custom-key"
                        type="password"
                        class="text-input"
                        autocomplete="off"
                        :value="configStore.aiCustomApiKey"
                        @change="onCustomFieldChange('aiCustomApiKey', $event)"
                      />
                    </div>
                    <div class="ai-field">
                      <label class="setting-label" for="settings-ai-custom-model">{{ $t('settings.aiCustomModel') }}</label>
                      <input
                        id="settings-ai-custom-model"
                        type="text"
                        class="text-input"
                        spellcheck="false"
                        autocomplete="off"
                        :value="configStore.aiCustomModel"
                        @change="onCustomFieldChange('aiCustomModel', $event)"
                      />
                    </div>
                    <div class="setting-hint">{{ $t('settings.aiCustomCorsNote') }}</div>
                  </div>
                </template>
              </div>
            </div>
          </div>
        </div>

        <div id="data-control" ref="dataSectionRef" class="advanced-setting-section">
          <h4>{{ $t('settings.dataControlSection') }}</h4>

          <div class="setting-item">
            <div class="setting-description">{{ $t('settings.slidesDbDescription') }}</div>
            <div class="data-actions">
              <button class="btn" type="button" :disabled="dataBusy !== null" @click="exportSlidesDb">
                {{ $t('settings.exportSlidesDb') }}
              </button>
              <button class="btn" type="button" :disabled="dataBusy !== null" @click="importInputRef?.click()">
                {{ $t('settings.importSlidesDb') }}
              </button>
              <button class="btn btn-danger-outline" type="button" :disabled="dataBusy !== null" @click="clearAllData">
                {{ $t('settings.clearAllData') }}
              </button>
              <input
                ref="importInputRef"
                type="file"
                class="data-file-input"
                :accept="importAccept"
                @change="onImportFile"
              />
            </div>
            <div class="setting-description data-actions-note">{{ $t('settings.clearAllDataDescription') }}</div>
            <div
              v-if="dataStatus"
              class="setting-hint"
              :class="{ 'setting-hint--error': dataStatus.kind === 'error' }"
              role="status"
            >
              {{ dataStatus.text }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onActivated, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import {
  configStore,
  persistConfig,
  type AIServiceType,
  type LanguageMode,
  type ThemeMode,
} from '../stores/configStore'
import { setThemeMode, setLanguageMode } from '../stores/settingsStore'
import { authStore } from '../stores/authStore'
import { dialogStore } from '../stores/dialogStore'
import {
  SLIDE_ARCHIVE_EXTENSION,
  SlideArchiveError,
  buildSlideArchive,
  parseSlideArchive,
  slideArchiveFileName,
} from '../lib/slideArchive'
import { importSlideData, readAllSlideData } from '../lib/slideStore'
import { clearAllLocalData } from '../lib/localData'
import { downloadBlob } from '../lib/pdfExport'
import { createLogger } from '../lib/logger'

defineOptions({ name: 'SettingsPage' })

/** No slide extraction, so none of its settings. */
const webvpnEdition = __WEBVPN__
const { t } = useI18n()
const route = useRoute()
const log = createLogger('SettingsPage')

const themeMode = computed(() => configStore.themeMode)
const languageMode = computed(() => configStore.languageMode)
const onThemeChange = (e: Event) => {
  setThemeMode((e.target as HTMLSelectElement).value as ThemeMode)
}

const onLanguageChange = (e: Event) => {
  setLanguageMode((e.target as HTMLSelectElement).value as LanguageMode)
}

const onResumeFromServerProgressChange = (e: Event) => {
  configStore.resumeFromServerProgress = (e.target as HTMLInputElement).checked
  persistConfig()
}

const onAutoPostProcessingChange = (e: Event) => {
  configStore.autoPostProcessingLive = (e.target as HTMLInputElement).checked
  persistConfig()
}

// --- AI filtering ---

const aiServiceOptions = computed(() => [
  { value: 'builtin' as const, label: t('settings.aiServiceBuiltin') },
  { value: 'custom' as const, label: t('settings.aiServiceCustom') },
])

const onAiEnabledChange = (e: Event) => {
  configStore.aiFilteringEnabled = (e.target as HTMLInputElement).checked
  persistConfig()
}

const setAiService = (value: AIServiceType) => {
  if (configStore.aiServiceType === value) return
  configStore.aiServiceType = value
  persistConfig()
}

const onCustomFieldChange = (
  field: 'aiCustomBaseUrl' | 'aiCustomApiKey' | 'aiCustomModel',
  e: Event,
) => {
  configStore[field] = (e.target as HTMLInputElement).value.trim()
  persistConfig()
}

// --- Data Control ---

const dataSectionRef = ref<HTMLElement | null>(null)
const importInputRef = ref<HTMLInputElement | null>(null)
const dataBusy = ref<null | 'export' | 'import' | 'clear'>(null)
const dataStatus = ref<{ kind: 'info' | 'error'; text: string } | null>(null)
// A renamed or re-zipped export still imports.
const importAccept = `${SLIDE_ARCHIVE_EXTENSION},.zip`

// The user menu's Data Control opens /settings#data-control. The page scrolls
// inside .settings-body, so the router's own hash scrolling cannot reach it.
const scrollToDataControl = () => {
  if (route.hash !== '#data-control') return
  void nextTick(() => dataSectionRef.value?.scrollIntoView({ block: 'start' }))
}
watch(() => route.hash, scrollToDataControl)
onActivated(scrollToDataControl)

const exportSlidesDb = async () => {
  dataBusy.value = 'export'
  dataStatus.value = { kind: 'info', text: t('settings.exportingSlidesDb') }
  try {
    const data = await readAllSlideData()
    const bytes = buildSlideArchive(data)
    downloadBlob(bytes, slideArchiveFileName(), 'application/octet-stream')
    dataStatus.value = { kind: 'info', text: t('settings.exportSlidesDbDone', { count: data.slides.length }) }
  } catch (error) {
    if (error instanceof SlideArchiveError && error.code === 'empty') {
      dataStatus.value = { kind: 'info', text: t('settings.exportSlidesDbEmpty') }
    } else {
      log.error('Slides DB export failed:', error)
      dataStatus.value = { kind: 'error', text: t('settings.exportSlidesDbFailed') }
    }
  } finally {
    dataBusy.value = null
  }
}

const importErrorText = (error: unknown): string => {
  if (error instanceof SlideArchiveError) {
    if (error.code === 'invalid') return t('settings.importSlidesDbInvalid')
    if (error.code === 'unsupportedVersion') return t('settings.importSlidesDbNewer')
    if (error.code === 'empty') return t('settings.importSlidesDbEmpty')
  }
  return t('settings.importSlidesDbFailed')
}

const onImportFile = async (e: Event) => {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // the same file can be picked again
  if (!file) return
  dataBusy.value = 'import'
  dataStatus.value = { kind: 'info', text: t('settings.importingSlidesDb') }
  try {
    const parsed = parseSlideArchive(new Uint8Array(await file.arrayBuffer()))
    const { imported, skipped } = await importSlideData(parsed, (done, total) => {
      dataStatus.value = { kind: 'info', text: t('settings.importingSlidesDbProgress', { done, total }) }
    })
    let text = t('settings.importSlidesDbDone', { count: imported })
    if (skipped > 0) text += ' ' + t('settings.importSlidesDbSkipped', { count: skipped })
    if (parsed.unreadable > 0) text += ' ' + t('settings.importSlidesDbUnreadable', { count: parsed.unreadable })
    dataStatus.value = { kind: 'info', text }
  } catch (error) {
    if (!(error instanceof SlideArchiveError)) log.error('Slides DB import failed:', error)
    dataStatus.value = { kind: 'error', text: importErrorText(error) }
  } finally {
    dataBusy.value = null
  }
}

const clearAllData = async () => {
  const ok = await dialogStore.confirm({
    title: t('settings.clearAllDataConfirmTitle'),
    message: t('settings.clearAllDataConfirm'),
    confirmText: t('settings.clearAllData'),
    danger: true,
  })
  if (!ok) return
  dataBusy.value = 'clear'
  // Sign out first: it revokes the token before storage forgets it.
  if (authStore.token.value) authStore.signOut()
  await clearAllLocalData()
  // Start over from a fresh page: every store read storage at import time.
  window.location.replace(import.meta.env.BASE_URL)
}
</script>

<style scoped>
.settings-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  background-color: var(--bg-page);
  color: var(--text-primary);
}

.settings-body {
  flex: 1;
  overflow-y: auto;
  padding: 24px 96px 28px;
}

.tab-content {
  display: flex;
  flex-direction: column;
  max-width: 720px;
  margin: 0 auto;
}

.advanced-setting-section {
  margin-bottom: 24px;
}

.advanced-setting-section h4 {
  margin: 0 0 16px 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  border-bottom: 1px solid var(--border-color);
  padding-bottom: 8px;
}

.setting-item {
  margin-bottom: 16px;
}

.setting-label {
  display: block;
  font-size: 12px;
  font-weight: 500;
  color: var(--text-primary);
  margin-bottom: 6px;
}

.two-col-row {
  display: flex;
  gap: 12px;
}

.two-col-item {
  flex: 1;
}

.setting-description {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.45;
  margin-bottom: 10px;
}

.setting-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--text-primary);
  cursor: pointer;
  margin-bottom: 6px;
}

.setting-toggle input[type='checkbox'] {
  accent-color: var(--accent);
  width: 15px;
  height: 15px;
  cursor: pointer;
}

.cloud-storage-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background-color: var(--text-muted);
}

.cloud-storage-dot.is-ready {
  background-color: var(--success);
}
.cloud-storage-dot.is-warning {
  background-color: var(--warning);
}

/* AI Filtering — one unified panel (tabs + body, single border) */

.ai-panel {
  width: 100%;
  border: 1px solid var(--border-color);
  border-radius: 10px;
  overflow: hidden;
  background-color: var(--bg-elevated);
}

.ai-panel-tabs {
  display: flex;
  width: 100%;
  background-color: var(--bg-subtle);
  border-bottom: 1px solid var(--border-color);
}

.ai-panel-tab {
  flex: 1 1 0;
  min-width: 0;
  padding: 10px 8px;
  border: none;
  border-right: 1px solid var(--border-color);
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: color 0.15s, background-color 0.15s;
  white-space: nowrap;
}

.ai-panel-tab:last-child {
  border-right: none;
}

.ai-panel-tab:hover {
  color: var(--text-primary);
  background-color: var(--bg-hover);
}

.ai-panel-tab.active {
  background-color: var(--bg-elevated);
  color: var(--accent);
  font-weight: 600;
  box-shadow: inset 0 -2px 0 var(--accent);
}

.ai-panel-body {
  padding: 16px;
}

.ai-panel-body .text-input {
  width: 100%;
  display: block;
}

.ai-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ai-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ai-field .setting-label {
  margin-bottom: 0;
}

.ai-status-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.ai-status-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1;
}

.ai-status-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-status-sub {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.45;
}















.setting-hint {
  margin-top: 6px;
  font-size: 11px;
  color: var(--text-muted);
  line-height: 1.4;
}

.setting-hint--warning {
  color: var(--warning);
}

.setting-hint--error {
  color: var(--danger);
}

.data-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.data-actions-note {
  margin: 10px 0 0;
}

.data-file-input {
  display: none;
}

.btn-danger-outline {
  background: transparent;
  border-color: var(--danger);
  color: var(--danger);
}

.btn-danger-outline:hover:not(:disabled) {
  background: transparent;
  border-color: var(--danger-hover);
  color: var(--danger-hover);
}

@media (max-width: 600px) {
  .settings-body {
    padding: 16px 24px 28px;
  }
}
</style>
