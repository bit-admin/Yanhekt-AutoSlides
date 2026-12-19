<template>
  <div class="download-content">
    <div class="section-header">
      <h3>{{ $t('downloads.downloadList') }}</h3>
      <div class="queue-controls">
        <button @click="cancelAllDownloads" class="btn btn--sm btn--danger-outline cancel-all-btn" :title="$t('downloads.cancelAll')">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="6" x2="6" y2="18"/>
            <line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
          {{ $t('downloads.cancelAll') }}
        </button>
        <button @click="clearCompleted" class="btn btn--sm clear-btn" :title="$t('downloads.clear')">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3,6 5,6 21,6"/>
            <path d="M19,6v14a2,2 0 0,1-2,2H7a2,2 0 0,1-2-2V6m3,0V4a2,2 0 0,1,2-2h4a2,2 0 0,1,2,2v2"/>
          </svg>
          {{ $t('downloads.clear') }}
        </button>
      </div>
    </div>

    <QueueAiStatusLine v-if="hasExtractionItems" :jobs="postProcessJobs" />

    <div class="download-queue" v-if="downloadItems.length > 0">
      <div
        v-for="item in downloadItems"
        :key="item.id"
        class="download-item-wrapper"
        :class="{ 'row-highlight': highlightedDownloadId === item.id }"
        :data-download-id="item.id"
      >
        <div
          class="download-item"
          :class="[`status-${item.status}`]"
        >
          <div class="item-status">
            <div :class="['status-indicator', `status-${item.status}`]">
              <svg v-if="item.status === 'queued'" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10"/>
                <polyline points="12,6 12,12 16,14"/>
              </svg>
              <svg v-else-if="item.status === 'downloading'" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7,10 12,15 17,10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              <svg v-else-if="item.status === 'processing'" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="3"/>
                <path d="M12 1v6m0 6v6m11-7h-6m-6 0H1"/>
              </svg>
              <svg v-else-if="item.status === 'completed'" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="20,6 9,17 4,12"/>
              </svg>
              <svg v-else-if="item.status === 'error'" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="10"/>
                <line x1="15" y1="9" x2="9" y2="15"/>
                <line x1="9" y1="9" x2="15" y2="15"/>
              </svg>
            </div>
          </div>

          <div class="item-info">
            <div class="item-name" :title="item.name">
              {{ item.name }}
            </div>
            <div class="item-progress">
              <div class="progress-bar">
                <div class="progress-fill" :style="{ width: `${item.progress}%` }"></div>
              </div>
              <div class="progress-text">
                <span v-if="item.status === 'queued'">{{ $t('downloads.queued') }}</span>
                <span v-else-if="item.status === 'downloading'">{{ $t('downloads.downloading') }} {{ item.progress }}%</span>
                <span v-else-if="item.status === 'processing'">{{ $t('downloads.processing') }} {{ item.progress }}%</span>
                <span v-else-if="item.status === 'completed'">{{ $t('downloads.completed') }}</span>
                <span v-else-if="item.status === 'error'" class="selectable">{{ queueErrorText(item.error) || $t('downloads.error') }}</span>
              </div>
            </div>
          </div>

          <div class="item-actions">
            <button
              @click="retryDownload(item.id)"
              class="btn--icon retry-item-btn"
              :title="$t('playback.retry')" :aria-label="`${$t('playback.retry')}: ${item.name}`"
              v-if="item.status === 'error'"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M1 4v6h6"/>
                <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
              </svg>
            </button>
            <button
              @click="cancelDownload(item.id)"
              class="btn--icon cancel-item-btn"
              :title="$t('advanced.cancel')" :aria-label="`${$t('advanced.cancel')}: ${item.name}`"
              v-if="item.status !== 'completed' && item.status !== 'error'"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
        </div>

        <div
          v-if="item.extractionStatus && item.extractionStatus !== 'none' && !(item.extractionStatus === 'pending' && item.status === 'error')"
          class="extraction-affiliated-panel"
          :class="[`ext-status-${item.extractionStatus}`]"
        >
          <div class="ext-row">
            <span class="ext-name">
              <span v-if="item.extractionStatus === 'pending' && item.status !== 'completed'">{{ $t('downloads.extraction.waitingForDownload') }}</span>
              <span v-else-if="item.extractionStatus === 'pending'">{{ $t('downloads.extraction.waiting') }}</span>
              <span v-else-if="item.extractionStatus === 'extracting'">{{ $t('downloads.extraction.extracting') }} {{ item.extractionProgress || 0 }}%</span>
              <span v-else-if="item.extractionStatus === 'normalizing'">{{ $t('downloads.extraction.normalizing') }}</span>
              <span v-else-if="item.extractionStatus === 'post_processing'">{{ $t('downloads.extraction.completed') }}</span>
              <span v-else-if="item.extractionStatus === 'completed'">{{ $t('downloads.extraction.completed') }}</span>
              <span v-else-if="item.extractionStatus === 'error'" class="selectable" :title="queueErrorText(item.extractionError)">{{ queueErrorText(item.extractionError) || $t('downloads.extraction.error') }}</span>
              <span v-else-if="item.extractionStatus === 'cancelled'">{{ $t('downloads.extraction.cancelled') }}</span>
            </span>
            <button
              v-if="item.extractionStatus === 'pending' || item.extractionStatus === 'extracting' || item.extractionStatus === 'normalizing'"
              class="btn--icon cancel-item-btn"
              :title="$t('downloads.extraction.cancel')"
              @click="cancelExtraction(item.id)"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" y1="6" x2="6" y2="18"/>
                <line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          </div>
          <div class="ext-bar">
            <div
              class="ext-fill"
              :class="{
                active: item.extractionStatus === 'extracting' || item.extractionStatus === 'normalizing',
                completed: item.extractionStatus === 'completed' || item.extractionStatus === 'post_processing',
                errored: item.extractionStatus === 'error' || item.extractionStatus === 'cancelled'
              }"
              :style="{ width: extractionBarWidth(item) + '%' }"
            ></div>
          </div>
        </div>

        <div
          v-if="getDownloadPostProcessJob(item.id)"
          class="post-process-affiliated-panel"
          :class="[`pp-status-${getDownloadPostProcessJob(item.id)?.status}`]"
        >
          <div class="pp-panel-content">
            <PostProcessingProgressBar
              :state="fromJobProgress(getDownloadPostProcessJob(item.id)!)"
              :cancellable="getDownloadPostProcessJob(item.id)?.classifierMode === 'llm' && getDownloadPostProcessJob(item.id)?.status === 'processing'"
              :cancelling="getDownloadPostProcessJob(item.id)?.cancelRequested === true"
              @cancel="cancelPostProcessing(item.id)"
            />
          </div>
        </div>
      </div>
    </div>

    <div v-else class="empty-queue">
      <div class="empty-icon">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7,10 12,15 17,10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
      </div>
      <p>{{ $t('downloads.noDownloads') }}</p>
    </div>

    <form class="session-download" @submit.prevent="submitSessionDownload">
      <div class="session-download-row">
        <input
          v-model="sessionInput"
          class="text-input session-download-input"
          type="text"
          spellcheck="false"
          :placeholder="$t('downloads.bySession.placeholder')"
          :aria-label="$t('downloads.bySession.placeholder')"
        />
        <select
          v-model="sessionVideoType"
          class="select-field session-download-type"
          :aria-label="$t('downloads.bySession.type')"
        >
          <option value="camera">{{ $t('downloads.bySession.camera') }}</option>
          <option value="screen">{{ $t('downloads.bySession.screen') }}</option>
          <option value="audio">{{ $t('downloads.bySession.audio') }}</option>
        </select>
        <button
          type="submit"
          class="btn btn--sm session-download-btn"
          :disabled="sessionBusy || !sessionInput.trim()"
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7,10 12,15 17,10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          {{ sessionBusy ? $t('downloads.bySession.resolving') : $t('downloads.bySession.download') }}
        </button>
      </div>
    </form>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { DownloadService, type DownloadItem } from '@shared/services/downloadService'
import { ExtractionQueue } from '@shared/services/extractionQueueService'
import { PostProcessingService, type PostProcessJob } from '@shared/services/postProcessingService'
import { fromJobProgress } from '@shared/postProcessing/displayAdapter'
import PostProcessingProgressBar from '@renderer/components/video/PostProcessingProgressBar.vue'
import QueueAiStatusLine from './QueueAiStatusLine.vue'
import { useSessionIdDownload } from '@features/download/useSessionIdDownload'
import { queueErrorText } from '@common/recordingProblems'

defineProps<{
  highlightedDownloadId: string | null
  autoPostProcessing: boolean
}>()

const downloadItems = computed(() => DownloadService.downloadItems)

/** Only a download that extracts slides runs AI filtering. */
const hasExtractionItems = computed(() =>
  downloadItems.value.some(item => !!item.extractionStatus && item.extractionStatus !== 'none')
)

const {
  input: sessionInput,
  videoType: sessionVideoType,
  busy: sessionBusy,
  submit: submitSessionDownload,
} = useSessionIdDownload()

// The extraction queue passes the download item's id as the post-processing
// job's taskId, so a reverse lookup by taskId works.
const getDownloadPostProcessJob = (itemId: string): PostProcessJob | undefined =>
  PostProcessingService.getJobByTaskId(itemId)

const postProcessJobs = computed(() =>
  downloadItems.value.map(item => getDownloadPostProcessJob(item.id)).filter(job => job !== undefined)
)

const cancelPostProcessing = (itemId: string) => {
  const job = getDownloadPostProcessJob(itemId)
  if (job) PostProcessingService.cancelJob(job.id)
}

const cancelAllDownloads = () => DownloadService.cancelAll()
const clearCompleted = () => DownloadService.clearCompleted()
const cancelDownload = (id: string) => DownloadService.removeFromQueue(id)
const retryDownload = (id: string) => DownloadService.retryDownload(id)

const cancelExtraction = (id: string) => {
  void ExtractionQueue.cancelExtraction(id)
}

const extractionBarWidth = (item: DownloadItem): number => {
  const status = item.extractionStatus
  if (status === 'pending') return 0
  if (status === 'extracting') return Math.max(0, Math.min(100, item.extractionProgress || 0))
  if (status === 'normalizing') return 100
  if (status === 'post_processing') return 100
  if (status === 'completed') return 100
  if (status === 'error' || status === 'cancelled') return 100
  return 0
}
</script>

<style scoped>
.download-content {
  padding: 16px 16px 0;
  box-sizing: border-box;
  min-height: 100%;
  display: flex;
  flex-direction: column;
}

/* Center the empty state in the space below the header, biased slightly up
   for better optical balance */
.empty-queue {
  flex: 1;
  justify-content: center;
  padding-bottom: 30%;
}

.queue-controls {
  display: flex;
  gap: 8px;
}

/* Cancel All is the shared .btn--danger-outline; Clear is a plain .btn. */

.download-queue {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
}

.download-item-wrapper {
  display: flex;
  flex-direction: column;
  gap: 0;
}

.download-item-wrapper:has(.post-process-affiliated-panel) .download-item {
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
}

.download-item-wrapper:has(.post-process-affiliated-panel) .extraction-affiliated-panel {
  border-radius: 0;
}

.download-item-wrapper:has(.extraction-affiliated-panel) .download-item {
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
}

.download-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  transition: all 0.2s;
}

.download-item-wrapper.row-highlight .download-item,
.download-item:hover {
  border-color: var(--border-strong);
  box-shadow: 0 1px 3px var(--shadow-sm);
}

.item-status {
  flex-shrink: 0;
}

/* .status-indicator base + queued/completed/error variants are shared
   (components.css). The downloading (pulse) + processing (spin) variants below
   are specific to the download queue. */
.status-indicator.status-downloading {
  color: var(--text-primary);
  background-color: var(--bg-selected);
  animation: pulse 2s infinite;
}

.status-indicator.status-processing {
  color: var(--warning);
  background-color: var(--warning-bg);
  animation: spin 2s linear infinite;
}

.item-info {
  flex: 1;
  min-width: 0;
}

.item-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
  margin-bottom: 6px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-progress {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.progress-text {
  font-size: 11px;
  color: var(--text-secondary);
}

/* .post-process-affiliated-panel + .pp-panel-content are shared (components.css). */

.extraction-affiliated-panel {
  width: 100%;
  background-color: var(--bg-surface);
  border: 1px solid var(--border-color);
  border-top: none;
  border-radius: 0 0 8px 8px;
  padding: 3px 8px;
}

.ext-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  margin-bottom: 2px;
}

.ext-name {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text-primary);
}

.ext-row .cancel-item-btn {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
}

.ext-bar {
  height: 3px;
  background-color: var(--border-color);
  border-radius: 2px;
  overflow: hidden;
}

.ext-fill {
  height: 100%;
  background-color: var(--border-color);
  transition: width 0.3s ease;
}

.ext-fill.active {
  background-color: var(--accent);
}

.ext-fill.completed {
  background-color: var(--success);
}

.ext-fill.errored {
  background-color: var(--danger);
}

.ext-status-pending .ext-name { color: var(--text-muted); }
.ext-status-completed .ext-name { color: var(--success); }
.ext-status-error .ext-name,
.ext-status-cancelled .ext-name { color: var(--danger); }

.item-actions {
  flex-shrink: 0;
}

.cancel-item-btn {
  width: 24px;
  height: 24px;
  color: var(--danger);
}

.cancel-item-btn:hover {
  background-color: var(--danger-bg);
}

.retry-item-btn {
  width: 24px;
  height: 24px;
  color: var(--success);
  margin-right: 4px;
}

.retry-item-btn:hover {
  background-color: var(--success-bg);
}

/* .empty-queue / .empty-icon / .empty-queue p are shared (components.css). */

/* Download by session id/URL. Sticky so it stays reachable under a long queue;
   the panel grows with the list (min-height) so sticky has room to work. */
.session-download {
  position: sticky;
  bottom: 0;
  margin-top: auto;
  padding: 12px 0 16px;
  border-top: 1px solid var(--border-color);
  background-color: var(--bg-page-alt);
}

.session-download-row {
  display: flex;
  align-items: stretch;
  gap: 6px;
  height: 24px;
}

/* Sized to the header's .btn--sm (Cancel All / Clear): 24px tall, 11px text.
   The shared field classes default to the 30px --control-height. */
.session-download-input,
.session-download-type {
  min-height: 0;
  height: 100%;
  font-size: 11px;
}

.session-download-input {
  flex: 1;
  min-width: 0;
  padding: 0 8px;
}

.session-download-type {
  flex: 0 0 auto;
  width: auto;
  padding: 0 4px;
}

.session-download-btn {
  flex: 0 0 auto;
}



</style>
