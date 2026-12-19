<template>
  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.tabs.general') }}</h4>
    <div class="setting-item">
      <label for="settings-general-settings-outputdirectory" class="setting-label">{{ $t('settings.outputDirectory') }}</label>
      <div class="input-group">
        <input id="settings-general-settings-outputdirectory"
          :value="outputDirectory"
          type="text"
          readonly
          class="text-input directory-input"
          :title="outputDirectory"
        />
        <button @click="selectOutputDirectory" class="btn">{{ $t('settings.browse') }}</button>
      </div>
      <div v-if="outputDirectoryBusy" class="setting-description output-busy" role="alert">{{ $t('settings.outputDirectoryBusy') }}</div>
    </div>

    <div class="setting-item">
      <span id="settings-general-connection-mode" class="setting-label">{{ $t('settings.connectionMode') }}</span>
      <div class="setting-description">{{ $t('settings.connectionModeDescription') }}</div>
      <div class="mode-toggle" role="group" aria-labelledby="settings-general-connection-mode">
        <button
          @click="tempConnectionMode = 'auto'"
          :class="['mode-btn', { active: tempConnectionMode === 'auto' }]"
        >
          {{ $t('settings.autoNetwork') }}
        </button>
        <button
          @click="tempConnectionMode = 'internal'"
          :class="['mode-btn', { active: tempConnectionMode === 'internal' }]"
        >
          {{ $t('settings.internalNetwork') }}
        </button>
        <button
          @click="tempConnectionMode = 'external'"
          :class="['mode-btn', { active: tempConnectionMode === 'external' }]"
        >
          {{ $t('settings.externalNetwork') }}
        </button>
      </div>
    </div>

    <div class="setting-item">
      <div class="two-col-row">
        <div class="two-col-item">
          <label for="settings-general-settings-audiomode" class="setting-label">{{ $t('settings.audioMode') }}</label>
          <select id="settings-general-settings-audiomode" v-model="tempMuteMode" class="select-field">
            <option value="normal">{{ $t('settings.normal') }}</option>
            <option value="mute_all">{{ $t('settings.muteAll') }}</option>
            <option value="mute_live">{{ $t('settings.muteLive') }}</option>
            <option value="mute_recorded">{{ $t('settings.muteRecorded') }}</option>
          </select>
        </div>
        <div class="two-col-item">
          <label for="settings-general-settings-taskspeed" class="setting-label">{{ $t('settings.taskSpeed') }}</label>
          <select id="settings-general-settings-taskspeed" v-model="tempTaskSpeed" class="select-field">
            <option v-for="n in 16" :key="n" :value="n">{{ n }}x</option>
          </select>
        </div>
      </div>
    </div>

    <div class="setting-item">
      <div class="two-col-row">
        <div class="two-col-item">
          <label for="settings-general-settings-paralleltasks" class="setting-label">{{ $t('settings.parallelTasks') }}</label>
          <select id="settings-general-settings-paralleltasks" v-model.number="tempParallelTasks" class="select-field">
            <option v-for="n in 5" :key="n" :value="n">{{ n }}</option>
          </select>
          <div class="setting-description">{{ $t('settings.parallelTasksDescription') }}</div>
        </div>
        <div class="two-col-item">
          <label for="settings-general-settings-maxmanualtabs" class="setting-label">{{ $t('settings.maxManualTabs') }}</label>
          <select id="settings-general-settings-maxmanualtabs" v-model.number="tempMaxManualTabs" class="select-field">
            <option v-for="n in 5" :key="n" :value="n">{{ n }}</option>
          </select>
          <div class="setting-description">{{ $t('settings.maxManualTabsDescription') }}</div>
        </div>
      </div>
    </div>
  </div>

  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.search') }}</h4>
    <div class="setting-item">
      <div class="two-col-row">
        <div class="two-col-item">
          <label class="setting-label" for="current-term-source">{{ $t('advanced.currentTermSource') }}</label>
          <div class="setting-description">{{ $t(CURRENT_SOURCE_DESCRIPTION[tempCurrentTermSearchSource], { host: INDEX_HOST }) }}</div>
          <select id="current-term-source" v-model="tempCurrentTermSearchSource" class="select-field">
            <option value="yanhekt">{{ $t('advanced.searchSourceYanhekt') }}</option>
            <option value="local">{{ $t('advanced.searchSourceLocal') }}</option>
            <option value="online">{{ $t('advanced.searchSourceOnline') }}</option>
          </select>
        </div>
        <div class="two-col-item">
          <label class="setting-label" for="earlier-term-source">{{ $t('advanced.earlierTermSource') }}</label>
          <div class="setting-description">{{ $t(EARLIER_SOURCE_DESCRIPTION[tempEarlierTermSearchSource]) }}</div>
          <select id="earlier-term-source" v-model="tempEarlierTermSearchSource" class="select-field">
            <option value="local-then-online">{{ $t('advanced.searchSourceLocalThenOnline') }}</option>
            <option value="online">{{ $t('advanced.searchSourceOnlineOnly') }}</option>
          </select>
        </div>
      </div>
    </div>
    <div class="setting-item">
      <div class="setting-description">{{ $t('advanced.courseIndexAutoUpdateDescription') }}</div>
      <div class="prevent-sleep-control">
        <label class="checkbox-label">
          <input type="checkbox" v-model="tempCourseIndexAutoUpdate" />
          {{ $t('advanced.courseIndexAutoUpdate') }}
        </label>
      </div>
      <div v-if="!tempCourseIndexAutoUpdate && tempCurrentTermSearchSource === 'local'" class="setting-description course-index-warning">
        {{ $t('advanced.currentTermLocalNeedsUpdates') }}
      </div>
      <div v-if="courseIndexStatus" class="setting-description course-index-status">
        <span>{{ courseIndexStatusText }}</span>
        <button
          v-if="courseIndexStatus.hasKey"
          type="button"
          class="external-link log-link"
          :disabled="courseIndexStatus.checking || courseIndexChecking"
          @click="checkCourseIndexNow"
        >
          {{ courseIndexStatus.checking || courseIndexChecking ? $t('advanced.courseIndexChecking') : $t('advanced.courseIndexCheckNow') }}
        </button>
      </div>
    </div>
  </div>

  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.courseSyncTitle') }}</h4>
    <div class="setting-item">
      <div class="setting-description">{{ $t('advanced.courseSyncDescription') }}</div>
      <div class="prevent-sleep-control">
        <label class="checkbox-label">
          <input type="checkbox" v-model="tempCourseCloudSync" />
          {{ $t('advanced.courseSyncEnable') }}
        </label>
      </div>
    </div>
  </div>

  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.authentication') }}</h4>
    <div v-if="isLoggedIn && accountBlocked" class="setting-item">
      <div class="setting-description account-blocked" role="status" lang="en">
        Our automated systems have flagged this account, so AutoSlides has blocked this account from its service. You can continue to use the rest of AutoSlides.
      </div>
    </div>
    <div class="setting-item">
      <div class="setting-description">{{ $t('advanced.rememberPasswordDescription') }}</div>
      <div class="prevent-sleep-control">
        <label class="checkbox-label">
          <input type="checkbox" v-model="tempRememberPassword" />
          {{ $t('advanced.rememberPassword') }}
        </label>
      </div>
    </div>
    <div class="setting-item">
      <div class="setting-description">{{ $t('advanced.autoSignInDescription') }}</div>
      <div class="prevent-sleep-control">
        <label class="checkbox-label">
          <input type="checkbox" v-model="tempAutoSignIn" :disabled="!tempRememberPassword" />
          {{ $t('advanced.autoSignIn') }}
        </label>
      </div>
    </div>
    <div class="setting-item">
      <div class="setting-description">{{ $t('advanced.yanhe2SignInWithMainDescription') }}</div>
      <div class="prevent-sleep-control">
        <label class="checkbox-label">
          <input type="checkbox" v-model="tempYanhe2SignInWithMain" />
          {{ $t('advanced.yanhe2SignInWithMain') }}
        </label>
      </div>
    </div>
    <div v-if="isLoggedIn && rememberPassword" class="setting-item">
      <label for="settings-general-advanced-password" class="setting-label">{{ $t('advanced.password') }}</label>
      <div class="setting-description">
        {{ accountPasswordUsername
          ? $t('advanced.passwordDescriptionFor', { username: accountPasswordUsername })
          : $t('advanced.passwordDescription') }}
      </div>
      <div class="input-group">
        <input id="settings-general-advanced-password"
          v-model="accountPassword"
          :type="showAccountPassword ? 'text' : 'password'"
          autocomplete="off"
          :placeholder="$t('advanced.passwordPlaceholder')"
          class="text-input password-input"
          @input="accountPasswordStatus = null"
        />
        <button
          type="button"
          class="btn btn--adornment"
          :title="showAccountPassword ? $t('advanced.hidePassword') : $t('advanced.showPassword')"
          @click="showAccountPassword = !showAccountPassword"
        >
          <svg v-if="showAccountPassword" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
            <line x1="1" y1="1" x2="23" y2="23"/>
          </svg>
          <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
        </button>
        <button
          type="button"
          class="btn"
          :disabled="isSavingAccountPassword || !accountPassword"
          @click="saveAccountPassword"
        >
          {{ $t('advanced.savePassword') }}
        </button>
        <button
          v-if="hadSavedPassword"
          type="button"
          class="btn"
          :disabled="isSavingAccountPassword"
          @click="forgetAccountPassword"
        >
          {{ $t('advanced.clearPassword') }}
        </button>
      </div>
      <div v-if="accountPasswordStatus" :class="['token-status', accountPasswordStatus.type]">
        {{ $t(accountPasswordStatus.message) }}
      </div>
    </div>
    <div class="setting-item">
      <label for="settings-general-advanced-token" class="setting-label">{{ $t('advanced.token') }}</label>
      <div class="setting-description">{{ $t('advanced.tokenDescription') }}</div>
      <div class="input-group">
        <input id="settings-general-advanced-token"
          v-model="manualToken"
          :type="showToken ? 'text' : 'password'"
          autocomplete="off"
          :placeholder="$t('advanced.tokenPlaceholder')"
          class="text-input token-input"
          @input="onTokenInput"
        />
        <button @click="toggleTokenVisibility" class="btn btn--adornment" :title="showToken ? $t('advanced.hideToken') : $t('advanced.showToken')">
          <svg v-if="showToken" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
            <line x1="1" y1="1" x2="23" y2="23"/>
          </svg>
          <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
        </button>
        <button @click="verifyManualToken" :disabled="!manualToken || isVerifyingManualToken" class="btn">
          {{ isVerifyingManualToken ? $t('advanced.verifying') : $t('advanced.verify') }}
        </button>
      </div>
      <div v-if="tokenVerificationStatus" :class="['token-status', tokenVerificationStatus.type]">
        {{ $t(tokenVerificationStatus.message, tokenVerificationStatus.params ?? {}) }}
      </div>
    </div>
    <!-- The pasted session is attached to the signed-in account, so it needs one. -->
    <div v-if="isLoggedIn" class="setting-item">
      <label for="settings-general-advanced-yanhe2cookies" class="setting-label">{{ $t('advanced.yanhe2Cookies') }}</label>
      <div class="setting-description">{{ $t('advanced.yanhe2CookiesDescription') }}</div>
      <div class="input-group">
        <input id="settings-general-advanced-yanhe2cookies"
          v-model="yanhe2Cookies"
          :type="yanhe2CookiesVisible ? 'text' : 'password'"
          autocomplete="off"
          spellcheck="false"
          :placeholder="$t('advanced.yanhe2CookiesPlaceholder')"
          class="text-input yanhe2-cookies-input"
          @input="onYanhe2CookiesInput"
        />
        <button
          type="button"
          class="btn btn--adornment"
          :title="yanhe2CookiesVisible ? $t('advanced.hideYanhe2Cookies') : $t('advanced.showYanhe2Cookies')"
          @click="yanhe2CookiesVisible = !yanhe2CookiesVisible"
        >
          <svg v-if="yanhe2CookiesVisible" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
            <line x1="1" y1="1" x2="23" y2="23"/>
          </svg>
          <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
        </button>
        <button
          type="button"
          class="btn"
          :disabled="!yanhe2Cookies.trim() || yanhe2Verifying"
          @click="verifyYanhe2Cookies"
        >
          {{ yanhe2Verifying ? $t('advanced.verifying') : $t('advanced.verify') }}
        </button>
      </div>
      <div v-if="yanhe2VerifyStatus" :class="['token-status', yanhe2VerifyStatus.type]">
        {{ yanhe2VerifyStatus.message }}
      </div>
    </div>
  </div>

  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.appearance') }}</h4>
    <div class="setting-item">
      <div class="two-col-row">
        <div class="two-col-item">
          <label for="settings-general-settings-theme" class="setting-label">{{ $t('settings.theme') }}</label>
          <div class="theme-selector">
            <select id="settings-general-settings-theme" v-model="tempThemeMode" class="select-field">
              <option value="system">{{ $t('settings.followSystem') }}</option>
              <option value="light">{{ $t('settings.light') }}</option>
              <option value="dark">{{ $t('settings.dark') }}</option>
            </select>
          </div>
        </div>
        <div class="two-col-item">
          <label for="settings-general-settings-language" class="setting-label">{{ $t('settings.language') }}</label>
          <div class="language-selector">
            <select id="settings-general-settings-language" v-model="tempLanguageMode" class="select-field">
              <option value="system">{{ $t('settings.followSystem') }}</option>
              <option value="en">{{ $t('settings.english') }}</option>
              <option value="zh">{{ $t('settings.chinese') }}</option>
              <option value="ja">{{ $t('settings.japanese') }}</option>
              <option value="ko">{{ $t('settings.korean') }}</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  </div>

  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.cacheManagement') }}</h4>
    <div class="setting-item">
      <div class="setting-description">{{ $t('advanced.cacheManagementDescription') }}</div>
      <div class="cache-stats">
        <div class="cache-stat-item">
          <span class="cache-stat-label">{{ $t('advanced.cacheSize') }}</span>
          <span class="cache-stat-value">{{ formatCacheSize(cacheStats.totalSize) }}</span>
        </div>
        <div class="cache-stat-item">
          <span class="cache-stat-label">{{ $t('advanced.totalFiles') }}</span>
          <span class="cache-stat-value">{{ cacheStats.tempFiles }}</span>
        </div>
      </div>
      <div class="cache-actions">
        <button
          @click="refreshCacheStats"
          :disabled="isRefreshingCache"
          class="btn"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
            <path d="M21 3v5h-5"/>
            <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
            <path d="M3 21v-5h5"/>
          </svg>
          {{ isRefreshingCache ? $t('advanced.refreshing') : $t('advanced.refresh') }}
        </button>
        <button
          @click="clearCache"
          :disabled="isClearingCache || cacheStats.totalSize === 0"
          class="btn"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3,6 5,6 21,6"/>
            <path d="m19,6v14a2,2 0 0,1 -2,2H7a2,2 0 0,1 -2,-2V6m3,0V4a2,2 0 0,1 2,-2h4a2,2 0 0,1 2,2v2"/>
            <line x1="10" y1="11" x2="10" y2="17"/>
            <line x1="14" y1="11" x2="14" y2="17"/>
          </svg>
          {{ isClearingCache ? $t('advanced.clearing') : $t('advanced.clearCache') }}
        </button>
        <button
          @click="resetAllData"
          :disabled="isResettingData"
          class="btn btn--danger-outline"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 2L2 7l10 5 10-5-10-5z"/>
            <path d="m2 17 10 5 10-5"/>
            <path d="m2 12 10 5 10-5"/>
          </svg>
          {{ isResettingData ? $t('advanced.resetting') : $t('advanced.resetAllData') }}
        </button>
      </div>
      <div v-if="cacheOperationStatus" :class="['cache-status', cacheOperationStatus.type]">
        {{ cacheOperationStatus.message }}
      </div>
    </div>
  </div>

  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.developerMode') }}</h4>
    <div class="setting-item">
      <div class="prevent-sleep-control">
        <label class="checkbox-label">
          <input type="checkbox" v-model="tempDeveloperMode" />
          {{ $t('advanced.enableDeveloperMode') }}
        </label>
      </div>
      <div v-if="tempDeveloperMode" class="prevent-sleep-control developer-catalog">
        <label class="checkbox-label">
          <input type="checkbox" v-model="tempLogYanhektCatalog" />
          {{ $t('advanced.logYanhektCatalog') }}
        </label>
      </div>
      <div class="developer-note">
        <div class="setting-description">{{ $t('advanced.developerModeDescription') }}</div>
        <button
          v-if="logDir"
          type="button"
          class="external-link log-link"
          @click="openLogFolder"
        >
          {{ $t('advanced.openLogFolder') }}
        </button>
      </div>
    </div>

  </div>
</template>

<script setup lang="ts">
import { INDEX_HOST } from '@common/serviceUrls'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { localeTag } from '@shared/i18n'
import type { CurrentTermSearchSource, EarlierTermSearchSource } from '@common/searchSources'
import type { CourseIndexStatus } from '@common/courseIndexTypes'
import { useSettingsContext } from '@features/settings/settingsContext'
import { useAccountBlocked } from '@shared/services/accountBlocked'
import {
  onYanhe2CookiesInput,
  verifyYanhe2Cookies,
  yanhe2Cookies,
  yanhe2CookiesVisible,
  yanhe2Verifying,
  yanhe2VerifyStatus,
} from '@features/platform/yanhe2AccountUi'

const { t } = useI18n()
const { auth, settings, advanced, cache } = useSettingsContext()

const {
  outputDirectory,
  outputDirectoryBusy,
  selectOutputDirectory,
  rememberPassword,
} = settings

const {
  isLoggedIn,
  userId,
  manualToken,
  showToken,
  isVerifyingManualToken,
  tokenVerificationStatus,
  toggleTokenVisibility,
  onTokenInput,
  verifyManualToken,
  loadManualToken,
  accountPassword,
  showAccountPassword,
  isSavingAccountPassword,
  hadSavedPassword,
  accountPasswordUsername,
  accountPasswordStatus,
  loadAccountPassword,
  saveAccountPassword,
  forgetAccountPassword,
} = auth

const {
  tempThemeMode,
  tempLanguageMode,
  tempConnectionMode,
  tempMuteMode,
  tempTaskSpeed,
  tempParallelTasks,
  tempMaxManualTabs,
  tempDeveloperMode,
  tempLogYanhektCatalog,
  tempRememberPassword,
  tempAutoSignIn,
  tempCurrentTermSearchSource,
  tempEarlierTermSearchSource,
  tempCourseIndexAutoUpdate,
  tempCourseCloudSync,
  tempYanhe2SignInWithMain,
} = advanced.general

// A sign-in or account switch while Settings is already open should fill the
// field for that account. Entering the page loads it from App.vue. Turning
// Remember Password off deletes the saved passwords, so reload after that too.
watch([isLoggedIn, userId, rememberPassword], () => {
  void loadAccountPassword()
})
const accountBlocked = useAccountBlocked()

// The token field is a draft of the current account's token.
watch([isLoggedIn, userId], () => loadManualToken())

const {
  cacheStats,
  isRefreshingCache,
  isClearingCache,
  isResettingData,
  cacheOperationStatus,
  refreshCacheStats,
  clearCache,
  resetAllData,
  formatCacheSize,
} = cache

const logDir = ref<string | null>(null)

onMounted(async () => {
  try {
    logDir.value = await window.electronAPI.app.getLogDir()
  } catch {
    logDir.value = null
  }
})

const CURRENT_SOURCE_DESCRIPTION: Record<CurrentTermSearchSource, string> = {
  yanhekt: 'advanced.searchSourceYanhektDescription',
  local: 'advanced.searchSourceLocalDescription',
  online: 'advanced.searchSourceOnlineDescription',
}
const EARLIER_SOURCE_DESCRIPTION: Record<EarlierTermSearchSource, string> = {
  'local-then-online': 'advanced.searchSourceLocalThenOnlineDescription',
  online: 'advanced.searchSourceOnlineOnlyDescription',
}

// What the course index on this computer holds (read when the page opens).
const courseIndexStatus = ref<CourseIndexStatus | null>(null)
const courseIndexChecking = ref(false)

async function loadCourseIndexStatus(): Promise<void> {
  try {
    courseIndexStatus.value = await window.electronAPI.api.getCourseIndexStatus()
  } catch {
    courseIndexStatus.value = null
  }
}

async function checkCourseIndexNow(): Promise<void> {
  courseIndexChecking.value = true
  try {
    courseIndexStatus.value = await window.electronAPI.api.updateCourseIndex()
  } catch {
    // The status line keeps what it said; the next load shows the error.
  } finally {
    courseIndexChecking.value = false
  }
}

const courseIndexStatusText = computed(() => {
  const status = courseIndexStatus.value
  if (!status) return ''
  if (!status.hasKey) return t('advanced.courseIndexNoKey')
  const parts: string[] = []
  const tag = localeTag()
  if (status.terms.length === 0 || !status.generatedAt) parts.push(t('advanced.courseIndexNone'))
  else {
    const date = new Date(status.generatedAt).toLocaleDateString(tag)
    parts.push(t('advanced.courseIndexHeld', { count: status.terms.length, date }))
  }
  if (status.lastError) parts.push(t('advanced.courseIndexCheckFailed', { error: status.lastError }))
  else if (status.checkedAt) parts.push(t('advanced.courseIndexChecked', { time: new Date(status.checkedAt).toLocaleString(tag) }))
  return parts.join(' ')
})

onMounted(() => {
  void loadCourseIndexStatus()
})

function openLogFolder(): void {
  void window.electronAPI.app.openLogFolder()
}
</script>

<style scoped>
.setting-item .account-blocked {
  margin-bottom: 0;
  color: var(--danger);
}

.output-busy {
  margin-top: 6px;
  color: var(--danger);
}

.developer-catalog {
  margin-top: 8px;
}

.developer-note {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-top: 8px;
}

.developer-note .setting-description {
  margin: 0;
}

.course-index-status {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  margin-top: 8px;
}

.course-index-warning {
  margin-top: 6px;
  color: var(--warning);
}

.log-link {
  flex-shrink: 0;
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  font-size: 12px;
}

.directory-input {
  flex: 1;
  min-width: 0;
}

.two-col-row {
  display: flex;
  gap: 12px;
}

.two-col-item {
  flex: 1;
}

.two-col-item .setting-label {
  margin-bottom: 6px;
}

.theme-selector,
.language-selector {
  width: 100%;
}

.token-input,
.yanhe2-cookies-input {
  flex: 1;
  font-family: ui-monospace, Menlo, monospace;
}

.password-input {
  flex: 1;
}

.token-status {
  margin-top: 8px;
  padding: 6px 8px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
}

.token-status.success {
  background-color: var(--success-bg);
  color: var(--success);
  border: 1px solid var(--success-border);
}

.token-status.error {
  background-color: var(--danger-bg);
  color: var(--danger);
  border: 1px solid var(--danger-border);
}

.cache-stats {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 12px;
  padding: 12px;
  background-color: var(--bg-elevated);
  border: 1px solid var(--border-color);
  border-radius: 6px;
}

.cache-stat-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
}

.cache-stat-label {
  color: var(--text-secondary);
  font-weight: 500;
}

.cache-stat-value {
  color: var(--text-primary);
  font-weight: 600;
  font-family: ui-monospace, Menlo, monospace;
}

.cache-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.cache-actions .btn {
  flex: 1;
  min-width: 0;
}

.cache-status {
  margin-top: 8px;
  padding: 8px 12px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
}

.cache-status.success {
  background-color: var(--success-bg);
  color: var(--success);
  border: 1px solid var(--success-border);
}

.cache-status.error {
  background-color: var(--danger-bg);
  color: var(--danger);
  border: 1px solid var(--danger-border);
}

.cache-status.warning {
  background-color: var(--warning-bg);
  color: var(--warning);
  border: 1px solid var(--warning-border);
}
</style>
