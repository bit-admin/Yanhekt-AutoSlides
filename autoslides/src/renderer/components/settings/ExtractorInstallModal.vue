<template>
  <div v-if="visible" class="modal-overlay installer-modal-overlay" @click="onClose">
    <div v-dialog="{ close: onClose, busy: busy }" class="modal-content installer-modal extractor-install-modal" @click.stop>
      <div class="modal-header">
        <h3>{{ title }}</h3>
        <button @click="onClose" class="btn--icon" :disabled="busy">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"/>
            <line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>

      <div class="modal-body">
        <div v-if="loading" class="loading-section">
          {{ $t('extractorInstall.loadingRelease') }}
        </div>

        <div v-else-if="loadError" class="error-section">
          <p class="selectable">{{ $t('extractorInstall.loadError') }}: {{ loadError }}</p>
          <button class="btn action-btn" @click="loadRelease">{{ $t('extractorInstall.retry') }}</button>
        </div>

        <template v-else-if="release">
          <div class="version-header">
            <div class="badge badge--version">v{{ release.version }}</div>
            <div class="version-meta">
              <span v-if="metaLine" class="publish-date">{{ metaLine }}</span>
              <!-- Notes could not be read (GitHub API out of reach): link to the release page -->
              <a
                v-if="!hasNotes && release.releaseUrl"
                :href="release.releaseUrl"
                class="external-link release-link"
                @click.prevent="openExternal(release.releaseUrl)"
              >{{ $t('extractorInstall.releaseNotes') }}</a>
            </div>
          </div>

          <!-- This release has no helper for this platform -->
          <div v-if="!release.supported" class="build-from-source-section">
            <p>{{ $t('extractorInstall.noPlatformAsset') }}</p>
            <button class="btn action-btn" @click="openExternal(EXTRACTOR_RELEASES_URL)">{{ $t('extractorInstall.openReleases') }}</button>
          </div>

          <template v-else>
            <div v-if="mode === 'upToDate'" class="up-to-date-notice">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
                <polyline points="22 4 12 14.01 9 11.01"/>
              </svg>
              <span>{{ $t('extractorInstall.upToDateBanner', { currentVersion: props.currentVersion }) }}</span>
            </div>
            <p v-else-if="!installedVersion" class="lead">{{ lead }}</p>
          </template>

          <div v-if="hasNotes" class="release-notes-section">
            <h4>{{ $t('extractorInstall.releaseNotes') }}</h4>
            <div class="release-notes-scroll" @click="handleReleaseNotesClick">
              <div v-if="release.bodyHtml" class="markdown-body" v-html="release.bodyHtml"></div>
              <pre v-else class="release-body-plain">{{ release.body }}</pre>
            </div>
          </div>

          <template v-if="release.supported">
            <div class="download-section">
              <!-- Choose where to download from -->
              <div v-if="mode !== 'upToDate' && !busy && !installedVersion" class="download-assets">
                <div class="asset-actions">
                  <button class="download-btn" @click="install(false)">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/>
                    </svg>
                    {{ $t('extractorInstall.downloadFromGitHub') }}
                  </button>
                  <button class="download-btn secondary" @click="install(true)">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                      <polyline points="7,10 12,15 17,10"/>
                      <line x1="12" y1="15" x2="12" y2="3"/>
                    </svg>
                    {{ $t('extractorInstall.downloadWithProxy') }}
                  </button>
                </div>
                <p v-if="installError" class="install-error selectable">{{ $t('extractorInstall.installFailed', { error: installError }) }}</p>
              </div>

              <!-- Download, then unpack and check -->
              <div v-if="busy" class="download-progress-section">
                <div class="progress-header">
                  <span class="progress-label">
                    {{ progress.phase === 'install' ? $t('extractorInstall.installing') : $t('extractorInstall.downloading') }}
                  </span>
                  <span v-if="progress.phase === 'download'" class="progress-percent">{{ progress.percent }}%</span>
                </div>
                <div class="progress-bar">
                  <div class="progress-fill" :style="{ width: progress.percent + '%' }"></div>
                </div>
                <div v-if="progress.phase === 'download'" class="progress-footer">
                  <span class="progress-bytes">{{ formatBytes(progress.downloaded) }} / {{ formatBytes(progress.total) }}</span>
                  <button class="btn btn--sm" @click="cancelDownload">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <line x1="18" y1="6" x2="6" y2="18"/>
                      <line x1="6" y1="6" x2="18" y2="18"/>
                    </svg>
                    {{ $t('extractorInstall.cancelDownload') }}
                  </button>
                </div>
              </div>

              <div v-if="installedVersion && !busy" class="download-complete-section">
                <div class="complete-badge">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="20,6 9,17 4,12"/>
                  </svg>
                  <span>{{ $t('extractorInstall.installed', { version: installedVersion }) }}</span>
                </div>
              </div>
            </div>
          </template>

          <p class="app-note">
            {{ $t('extractorInstall.fullAppNote') }}
            <a :href="EXTRACTOR_RELEASES_URL" class="external-link" @click.prevent="openExternal(EXTRACTOR_RELEASES_URL)">{{ $t('extractorInstall.fullAppLink') }}</a>
          </p>
        </template>
      </div>

      <div class="modal-actions">
        <button v-if="props.autoCheck && !installedVersion" class="btn" :disabled="busy" @click="emit('skip')">{{ $t('titlebar.skipFor7Days') }}</button>
        <button class="btn btn--primary" :disabled="busy" @click="onClose">
          {{ props.autoCheck && !installedVersion ? $t('titlebar.remindMeLater') : $t('extractorInstall.close') }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { vDialog } from '@shared/ui/dialog'
import { createLogger } from '@shared/utils/logger';
const log = createLogger('ExtractorInstallModal');
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { localeTag } from '@shared/i18n'
import { compareSemver } from '@common/semver'
import '../../assets/github-markdown.css'
import { EXTRACTOR_RELEASES_URL } from '@common/serviceUrls'
import type { ExtractorSource } from '@features/settings/extractorUpdateCheck'

interface HelperRelease {
  supported: boolean
  version: string
  releaseUrl?: string
  formattedSize?: string
  body?: string
  bodyHtml?: string
  publishedAt?: string
}

const props = withDefaults(
  defineProps<{
    visible: boolean
    /** The extractor in use now; empty when there is none. */
    source?: ExtractorSource | ''
    currentVersion?: string
    /** Opened by the launch update check: offer Skip for 7 Days. */
    autoCheck?: boolean
  }>(),
  { source: '', currentVersion: '', autoCheck: false }
)
const emit = defineEmits<{ (e: 'close'): void; (e: 'skip'): void; (e: 'installed', version: string): void }>()

const { t: $t } = useI18n()

const loading = ref(false)
const loadError = ref<string | null>(null)
const release = ref<HelperRelease | null>(null)
const busy = ref(false)
const progress = ref<{ phase: 'download' | 'install'; downloaded: number; total: number; percent: number }>(
  { phase: 'download', downloaded: 0, total: 0, percent: 0 }
)
const installError = ref<string | null>(null)
/** Set once the helper was installed in this dialog. */
const installedVersion = ref<string | null>(null)

let cleanupProgress: (() => void) | null = null

/**
 * install  nothing in use
 * update   an older helper
 * upToDate the newest helper
 * switch   the desktop app or a picked executable: the helper replaces it
 */
const mode = computed<'install' | 'update' | 'upToDate' | 'switch'>(() => {
  if (!props.source) return 'install'
  if (props.source !== 'helper') return 'switch'
  const latest = release.value?.version
  if (latest && props.currentVersion && compareSemver(latest, props.currentVersion) <= 0) return 'upToDate'
  return 'update'
})

const title = computed(() => {
  switch (mode.value) {
    case 'install': return $t('extractorInstall.titleInstall')
    case 'switch': return $t('extractorInstall.titleSwitch')
    default: return $t('extractorInstall.titleUpdate')
  }
})

const currentLabel = computed(() =>
  props.currentVersion ? `v${props.currentVersion}` : $t('extractorInstall.unknownVersion'))

const lead = computed(() => {
  switch (mode.value) {
    case 'install': return $t('extractorInstall.leadInstall')
    case 'update': return $t('extractorInstall.leadUpdate', { current: currentLabel.value })
    case 'switch':
      return props.source === 'app'
        ? $t('extractorInstall.leadSwitchApp', { current: currentLabel.value })
        : $t('extractorInstall.leadSwitchCustom')
    default: return ''
  }
})

const hasNotes = computed(() => !!(release.value?.bodyHtml || release.value?.body))

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(localeTag())
  } catch {
    return iso
  }
}

/** Release date · download size, whichever are known. */
const metaLine = computed(() => [
  release.value?.publishedAt ? formatDate(release.value.publishedAt) : '',
  release.value?.supported ? release.value.formattedSize || '' : '',
].filter(Boolean).join(' · '))

function handleReleaseNotesClick(event: MouseEvent) {
  // Links inside the rendered notes open in the browser.
  const anchor = (event.target as HTMLElement | null)?.closest('a')
  const href = anchor?.getAttribute('href')
  if (!href) return
  event.preventDefault()
  openExternal(href)
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
}

async function loadRelease() {
  loading.value = true
  loadError.value = null
  try {
    const res = await window.electronAPI.extractorHelper.checkLatest()
    if (!res.success) {
      loadError.value = res.error || 'Unknown error'
      return
    }
    release.value = {
      supported: !!res.supported,
      version: res.version || '',
      releaseUrl: res.releaseUrl,
      formattedSize: res.formattedSize,
      body: res.body || '',
      bodyHtml: res.bodyHtml || '',
      publishedAt: res.publishedAt || '',
    }
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : String(err)
  } finally {
    loading.value = false
  }
}

async function install(viaProxy: boolean) {
  busy.value = true
  installError.value = null
  progress.value = { phase: 'download', downloaded: 0, total: 0, percent: 0 }
  try {
    const result = await window.electronAPI.extractorHelper.install(viaProxy)
    if (result.success && result.version) {
      installedVersion.value = result.version
      await refreshExtractorStatus()
      emit('installed', result.version)
    } else if (result.error && !/cancel/i.test(result.error)) {
      installError.value = result.error
    }
  } catch (err) {
    installError.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = false
  }
}

/** The extraction queue reads readiness from a cached status; give it the new one. */
async function refreshExtractorStatus() {
  try {
    const status = await window.electronAPI.qtExtractor.getStatus()
    const { ExtractionQueue } = await import('@shared/services/extractionQueueService')
    ExtractionQueue.applyExtractorStatus(status)
  } catch (err) {
    log.warn('Could not refresh the extractor status:', err)
  }
}

async function cancelDownload() {
  try {
    await window.electronAPI.extractorHelper.cancel()
  } catch (err) {
    log.warn('cancelDownload failed:', err)
  }
}

function openExternal(url: string) {
  void window.electronAPI.shell.openExternal(url)
}

function onClose() {
  if (busy.value) return
  emit('close')
}

watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      installedVersion.value = null
      installError.value = null
      busy.value = false
      progress.value = { phase: 'download', downloaded: 0, total: 0, percent: 0 }
      void loadRelease()
    }
  }
)

onMounted(() => {
  cleanupProgress = window.electronAPI.extractorHelper.onProgress((p) => {
    progress.value = p
  })
})

onBeforeUnmount(() => {
  cleanupProgress?.()
})
</script>

<style scoped>
/* Shared installer/update chrome lives in shared/styles/installerModal.css
   (namespaced under .installer-modal) so this dialog and UpdateManager.vue
   feel like one product. Only installer-specific extras here. */
.loading-section,
.error-section {
  padding: 16px 0;
  font-size: 13px;
  color: var(--text-secondary);
}

.error-section { color: var(--danger); }
.error-section p { margin: 0 0 8px 0; }

.up-to-date-notice {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 12px 0;
  padding: 8px 12px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--success) 12%, var(--bg-subtle));
  border: 1px solid color-mix(in srgb, var(--success) 35%, transparent);
  color: var(--success);
  font-size: 12px;
  font-weight: 500;
}

.lead,
.app-note {
  margin: 0 0 12px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-primary);
}

.app-note {
  margin: 16px 0 0;
  font-size: 12px;
  color: var(--text-secondary);
}

.release-link {
  font-size: 12px;
}

.release-body-plain {
  margin: 0;
  white-space: pre-wrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  color: var(--text-primary);
}

.install-error {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--danger);
  overflow-wrap: anywhere;
}

/* Build-from-source / no-asset notice */
.build-from-source-section {
  padding: 12px;
  background: var(--bg-elevated);
  border-radius: 6px;
  font-size: 13px;
  color: var(--text-primary);
}
.build-from-source-section p {
  margin: 0 0 10px 0;
}
</style>
