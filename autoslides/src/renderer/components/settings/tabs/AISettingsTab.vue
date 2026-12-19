<template>
  <!-- Classifier Mode Toggle -->
  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.ai.ml.classifierMode') }}</h4>
    <div class="setting-item">
      <div class="setting-description">{{ $t('advanced.ai.ml.classifierModeDescription') }}</div>
      <div class="mode-toggle">
        <button
          @click="tempAiClassifierMode = 'llm'"
          :class="['mode-btn', { active: tempAiClassifierMode === 'llm' }]"
        >
          {{ $t('advanced.ai.ml.modeLlm') }}
        </button>
        <button
          @click="tempAiClassifierMode = 'ml'"
          :class="['mode-btn', { active: tempAiClassifierMode === 'ml' }]"
        >
          {{ $t('advanced.ai.ml.modeMl') }}
        </button>
      </div>
    </div>
  </div>

  <!-- Model files remain manageable in LLM mode (the Image Lab can use ML independently). -->
  <div v-if="showMlModel" class="advanced-setting-section">
    <h4>{{ $t('advanced.ai.ml.modelTitle') }}</h4>
    <div class="setting-item">
      <label class="setting-label">{{ $t('advanced.ai.ml.modelLabel') }}</label>
      <div class="setting-description">{{ $t('advanced.ai.ml.modelHint') }}</div>
      <div v-if="mlModelInfo" class="model-row ml-model-row">
        <div class="model-info" aria-live="polite">
          <template v-if="mlModelInfo.active === 'custom' && mlModelInfo.customExists">
            <strong>{{ $t('advanced.autoCrop.yolo.model.customLabel') }}:</strong>
            {{ mlModelInfo.customName || '—' }}
            <span v-if="mlModelInfo.customSizeBytes" class="model-size">
              ({{ formatCacheSize(mlModelInfo.customSizeBytes) }})
            </span>
          </template>
          <template v-else-if="mlModelInfo.builtinSource !== 'missing'">
            <strong>{{ $t(`advanced.ai.ml.modelSource.${mlModelInfo.builtinSource}`) }}:</strong>
            {{ mlModelInfo.builtinVersion }}
            <span v-if="mlModelInfo.builtinSizeBytes" class="model-size">
              ({{ formatCacheSize(mlModelInfo.builtinSizeBytes) }})
            </span>
          </template>
          <template v-else-if="mlModelInfo.downloadStatus === 'downloading'">
            {{ $t('advanced.ai.ml.modelDownloading') }}
            <span v-if="mlModelInfo.downloadPercent !== null" class="model-size model-progress">
              {{ mlModelInfo.downloadPercent }}%
            </span>
          </template>
          <template v-else>
            {{ $t('advanced.ai.ml.modelNotInstalled') }}
            <span v-if="mlModelInfo.canDownload" class="model-size">
              ({{ formatCacheSize(mlModelInfo.releaseSizeBytes) }})
            </span>
          </template>
        </div>
        <div class="model-actions">
          <button
            v-if="mlModelInfo.canDownload && !(mlModelInfo.active === 'custom' && mlModelInfo.customExists) && mlModelInfo.downloadStatus !== 'downloading'"
            type="button" class="secondary-btn" :disabled="mlModelActionBusy" @click="downloadDefaultMlModel"
          >
            {{ $t(mlModelInfo.downloadStatus === 'failed' ? 'advanced.ai.ml.modelRetry' : 'advanced.ai.ml.modelDownload') }}
          </button>
          <button type="button" class="secondary-btn" :disabled="mlModelActionBusy" @click="importCustomMlModel">
            {{ $t('advanced.autoCrop.yolo.model.selectButton') }}
          </button>
          <button
            v-if="mlModelInfo.customExists"
            type="button" class="secondary-btn" :disabled="mlModelActionBusy" @click="deleteCustomMlModel"
          >
            {{ $t('advanced.autoCrop.yolo.model.deleteButton') }}
          </button>
          <button
            v-if="mlModelInfo.downloadedSizeBytes !== null"
            type="button" class="secondary-btn"
            :disabled="mlModelActionBusy || mlModelInfo.downloadStatus === 'downloading'"
            @click="deleteDownloadedMlModel"
          >
            {{ $t('advanced.ai.ml.modelDeleteDownloaded') }}
          </button>
        </div>
      </div>
      <div v-if="mlModelActionFailed || mlModelInfo?.downloadStatus === 'failed'" class="setting-description ml-model-error selectable" role="status">
        {{ $t(mlModelActionFailed ? 'advanced.ai.ml.modelActionFailed' : 'advanced.ai.ml.modelDownloadFailed') }}
      </div>
    </div>
  </div>

  <template v-if="tempAiClassifierMode === 'ml'">
    <div class="advanced-setting-section">
      <h4>{{ $t('advanced.ai.ml.thresholdsTitle') }}</h4>
      <div class="setting-description">{{ $t('advanced.ai.ml.thresholdsHint') }}</div>
      <div class="setting-item">
        <MlThresholdSlider
          :trustLow="tempMlThresholds.trustLow"
          :trustHigh="tempMlThresholds.trustHigh"
          :slideCheckLow="tempMlThresholds.slideCheckLow"
          @update:trustLow="v => tempMlThresholds = { ...tempMlThresholds, trustLow: v }"
          @update:trustHigh="v => tempMlThresholds = { ...tempMlThresholds, trustHigh: v }"
          @update:slideCheckLow="v => tempMlThresholds = { ...tempMlThresholds, slideCheckLow: v }"
        />
      </div>
    </div>
  </template>

  <!-- LLM Service Settings (hidden in ML mode) -->
  <template v-if="tempAiClassifierMode === 'llm'">
  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.ai.serviceSettings') }}</h4>
    <div class="setting-item">
      <span id="settings-ai-service-type" class="setting-label">{{ $t('advanced.ai.serviceType') }}</span>
      <div class="setting-description">
        {{ $t('advanced.ai.serviceTypeDescription') }}
        <a href="#" @click.prevent="openCustomServiceDocs" class="external-link">{{ $t('advanced.ai.customServiceDocsLink') }}</a>
      </div>
      <div class="mode-toggle" role="group" aria-labelledby="settings-ai-service-type">
        <button
          @click="tempAiServiceType = 'builtin'"
          :class="['mode-btn', { active: tempAiServiceType === 'builtin' }]"
        >
          {{ $t('advanced.ai.builtin') }}
        </button>
        <button
          @click="tempAiServiceType = 'copilot'"
          :class="['mode-btn', { active: tempAiServiceType === 'copilot' }]"
        >
          {{ $t('advanced.ai.copilot') }}
        </button>
        <button
          @click="tempAiServiceType = 'custom'"
          :class="['mode-btn', { active: tempAiServiceType === 'custom' }]"
        >
          {{ $t('advanced.ai.custom') }}
        </button>
      </div>
    </div>

    <!-- Built-in Model Info (shown only when builtin is selected) -->
    <div v-if="tempAiServiceType === 'builtin'" class="builtin-model-info">
      <div class="setting-item">
        <label class="setting-label">{{ $t('advanced.ai.builtinModel') }}</label>
        <div class="builtin-model-display">
          <div v-if="accountBlocked" class="builtin-status is-unreachable" role="status" aria-live="polite">
            <span class="status-mark" aria-hidden="true"></span>
            <div class="status-text selectable">
              <span class="status-line" lang="en">Blocked by AutoSlides</span>
            </div>
          </div>
          <div v-else :class="['builtin-status', `is-${builtinStatus.state}`]" role="status" aria-live="polite">
            <div v-if="builtinStatus.state === 'checking'" class="loading-spinner-small" aria-hidden="true"></div>
            <span v-else class="status-mark" aria-hidden="true"></span>
            <div class="status-text selectable">
              <span v-if="builtinStatus.state === 'checking'" class="status-line">{{ $t('advanced.ai.loadingModel') }}</span>
              <span v-else-if="builtinStatus.state === 'available'" class="model-name">{{ builtinStatus.model || $t('advanced.ai.modelUnknown') }}</span>
              <template v-else-if="builtinStatus.state === 'paused'">
                <span class="status-line">{{ $t('advanced.ai.builtinStatusPaused') }}</span>
                <span v-if="builtinPausedNotice" class="status-notice">{{ builtinPausedNotice }}</span>
              </template>
              <span v-else class="status-line">{{ $t('advanced.ai.builtinStatusUnreachable') }}</span>
            </div>
          </div>
          <button
            @click="refreshBuiltinModel"
            class="btn--icon"
            :disabled="builtinStatus.state === 'checking'"
            :title="$t('advanced.ai.refreshModel')"
            :aria-label="$t('advanced.ai.refreshModel')"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
              <path d="M21 3v5h-5"/>
              <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
              <path d="M3 21v-5h5"/>
            </svg>
          </button>
        </div>
        <!-- A block or challenge page answered: likely a proxy or VPN -->
        <div v-if="!accountBlocked && builtinStatus.state === 'unreachable' && builtinStatus.blocked" class="cloudflare-hint">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="8" x2="12" y2="12"/>
            <line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <span>{{ $t('advanced.ai.cloudflareHint') }}</span>
        </div>
      </div>
      <!-- Built-in service disclaimer -->
      <div class="builtin-disclaimer">
        {{ $t('advanced.ai.builtinDisclaimer') }}
      </div>
    </div>

    <!-- Copilot Settings (shown only when copilot is selected) -->
    <div v-if="tempAiServiceType === 'copilot'" class="copilot-settings">
      <!-- Authenticated state -->
      <div v-if="copilotOAuthStep === 'success'" class="copilot-user-info">
        <div class="copilot-user-row">
          <img v-if="copilotAvatarUrl" :src="copilotAvatarUrl" class="copilot-avatar" alt="" />
          <span class="copilot-username">{{ copilotUsername }}</span>
          <button @click="disconnectCopilot" class="copilot-disconnect-btn">
            {{ $t('advanced.ai.copilotDisconnect') }}
          </button>
        </div>
      </div>

      <!-- Idle / Error state -->
      <div v-else-if="copilotOAuthStep === 'idle' || copilotOAuthStep === 'error'" class="copilot-auth-section">
        <button @click="startCopilotOAuth" class="copilot-oauth-btn" :disabled="isCopilotLoading">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/>
          </svg>
          {{ $t('advanced.ai.copilotSignInWithGitHub') }}
        </button>

        <div class="copilot-or-divider">
          <span>{{ $t('advanced.ai.or') }}</span>
        </div>

        <div class="copilot-manual-token">
          <div class="input-group">
            <input
              v-model="tempCopilotGhoToken"
              :type="showCopilotToken ? 'text' : 'password'"
              class="text-input api-key-input"
              :placeholder="$t('advanced.ai.copilotTokenPlaceholder')"
            />
            <button @click="showCopilotToken = !showCopilotToken" class="btn btn--adornment">
              <svg v-if="showCopilotToken" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
                <line x1="1" y1="1" x2="23" y2="23"/>
              </svg>
              <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                <circle cx="12" cy="12" r="3"/>
              </svg>
            </button>
            <button
              @click="validateCopilotToken(tempCopilotGhoToken)"
              class="btn btn--primary copilot-verify-btn"
              :disabled="!tempCopilotGhoToken || isCopilotLoading"
            >
              <div v-if="isCopilotLoading" class="loading-spinner-small"></div>
              <span v-else>{{ $t('advanced.ai.copilotAuth') }}</span>
            </button>
          </div>
        </div>

        <!-- Error messages -->
        <div v-if="copilotOAuthError" class="copilot-error selectable">
          <span v-if="copilotOAuthError === 'expired_token'">{{ $t('advanced.ai.copilotDeviceCodeExpired') }}</span>
          <span v-else-if="copilotOAuthError === 'access_denied'">{{ $t('advanced.ai.copilotAccessDenied') }}</span>
          <span v-else-if="copilotOAuthError === 'invalid_token'">{{ $t('advanced.ai.copilotInvalidToken') }}</span>
          <span v-else>{{ copilotOAuthError }}</span>
        </div>
      </div>

      <!-- Waiting / Polling state -->
      <div v-else-if="copilotOAuthStep === 'waiting' || copilotOAuthStep === 'polling'" class="copilot-waiting">
        <div class="copilot-enter-code-label">
          {{ $t('advanced.ai.copilotEnterCode') }}
          <a class="copilot-verification-url" @click.prevent="openCopilotVerificationUrl" :title="copilotVerificationUri">{{ copilotVerificationUri }}</a>
        </div>
        <div class="copilot-user-code" @click="copyUserCode" :title="$t('advanced.ai.copilotClickToCopy')">
          <span>{{ copilotUserCode }}</span>
          <span class="copilot-code-copied" v-if="copilotCodeCopied">{{ $t('advanced.ai.copilotCopied') }}</span>
        </div>
        <div class="copilot-waiting-status">
          <div class="loading-spinner-small"></div>
          <span>{{ $t('advanced.ai.copilotWaitingForAuth') }}</span>
          <button class="copilot-cancel-btn" @click="cancelCopilotOAuth" :title="$t('advanced.ai.copilotCancel')">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
      </div>

      <!-- Model name input (always visible in copilot mode) -->
      <div class="setting-item copilot-model-setting">
        <label for="settings-ai-advanced-ai-modelname" class="setting-label">{{ $t('advanced.ai.modelName') }}</label>
        <div class="input-group">
          <input id="settings-ai-advanced-ai-modelname"
            v-model="tempCopilotModelName"
            type="text"
            class="text-input model-name-input"
            :placeholder="$t('advanced.ai.copilotModelPlaceholder')"
          />
          <select v-model="selectedCopilotModelPreset" @change="onCopilotModelPresetChange" class="select-field model-preset-select">
            <option value="">{{ $t('advanced.ai.selectPreset') }}</option>
            <option v-for="preset in copilotModelPresets" :key="preset.name" :value="preset.name">
              {{ preset.label }}
            </option>
          </select>
        </div>
      </div>
    </div>

    <!-- Custom API Settings (shown only when custom is selected) -->
    <div v-if="tempAiServiceType === 'custom'" class="custom-api-settings">
      <div class="setting-item">
        <label for="settings-ai-advanced-ai-apibaseurl" class="setting-label">{{ $t('advanced.ai.apiBaseUrl') }}</label>
        <div class="input-group">
          <input id="settings-ai-advanced-ai-apibaseurl"
            v-model="tempAiCustomApiBaseUrl"
            type="text"
            class="text-input api-url-input"
            :placeholder="$t('advanced.ai.apiBaseUrlPlaceholder')"
          />
          <select v-model="selectedApiUrlPreset" @change="onApiUrlPresetChange" class="select-field api-url-preset-select">
            <option value="">{{ $t('advanced.ai.selectPreset') }}</option>
            <option v-for="preset in apiUrlPresets" :key="preset.url" :value="preset.url">
              {{ preset.label }}
            </option>
          </select>
        </div>
      </div>

      <div class="setting-item">
        <label for="settings-ai-advanced-ai-apikey" class="setting-label">{{ $t('advanced.ai.apiKey') }}</label>
        <div class="input-group">
          <input id="settings-ai-advanced-ai-apikey"
            v-model="tempAiCustomApiKey"
            :type="showApiKey ? 'text' : 'password'"
            class="text-input api-key-input"
            :placeholder="$t('advanced.ai.apiKeyPlaceholder')"
          />
          <button @click="showApiKey = !showApiKey" class="btn btn--adornment" :title="showApiKey ? $t('advanced.hideToken') : $t('advanced.showToken')">
            <svg v-if="showApiKey" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
              <line x1="1" y1="1" x2="23" y2="23"/>
            </svg>
            <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
              <circle cx="12" cy="12" r="3"/>
            </svg>
          </button>
        </div>
      </div>

      <div class="setting-item" v-if="currentCustomProvider !== 'modelscope'">
        <label for="settings-ai-advanced-ai-modelname-2" class="setting-label">{{ $t('advanced.ai.modelName') }}</label>
        <div class="input-group">
          <input id="settings-ai-advanced-ai-modelname-2"
            v-model="tempAiCustomModelName"
            type="text"
            class="text-input model-name-input"
            :placeholder="$t('advanced.ai.modelNamePlaceholder')"
          />
        </div>
      </div>

      <div class="setting-item" v-else>
        <label for="settings-ai-advanced-ai-modelchain" class="setting-label">{{ $t('advanced.ai.modelChain') }}</label>
        <div class="model-chain-hint">{{ $t('advanced.ai.modelChainHint') }}</div>

        <ul v-if="tempCustomModelChain.length > 0" class="model-chain-list">
          <li
            v-for="(model, idx) in tempCustomModelChain"
            :key="idx"
            class="model-chain-row"
            :class="{ 'is-exhausted': exhaustedModels.includes(model) }"
          >
            <div class="model-chain-index">{{ idx + 1 }}</div>
            <input id="settings-ai-advanced-ai-modelchain"
              type="text"
              class="model-chain-input"
              :value="model"
              @input="updateModelAt(idx, ($event.target as HTMLInputElement).value)"
            />
            <div class="model-chain-badges">
              <span v-if="idx === 0" class="model-chain-badge primary">
                {{ $t('advanced.ai.modelChainPrimary') }}
              </span>
              <span v-if="exhaustedModels.includes(model)" class="model-chain-badge exhausted">
                {{ $t('advanced.ai.modelChainExhausted') }}
              </span>
            </div>
            <div class="model-chain-actions">
              <button
                type="button"
                class="model-chain-move-btn"
                :disabled="idx === 0"
                @click="moveModelUp(idx)"
                :title="$t('advanced.ai.modelChainMoveUp')"
                aria-label="Move up"
              >↑</button>
              <button
                type="button"
                class="model-chain-move-btn"
                :disabled="idx >= tempCustomModelChain.length - 1"
                @click="moveModelDown(idx)"
                :title="$t('advanced.ai.modelChainMoveDown')"
                aria-label="Move down"
              >↓</button>
              <button
                type="button"
                class="model-chain-remove-btn"
                @click="removeModelAt(idx)"
                :title="$t('advanced.ai.modelChainRemove')"
                aria-label="Remove"
              >×</button>
            </div>
          </li>
        </ul>
        <div v-else class="model-chain-empty">{{ $t('advanced.ai.modelChainEmpty') }}</div>

        <div class="model-chain-add-row">
          <input
            v-model="newModelInput"
            type="text"
            class="model-chain-add-input"
            :placeholder="$t('advanced.ai.modelChainAddPlaceholder')"
            @keydown.enter.prevent="addPendingModel"
          />
          <select
            v-model="selectedAddPreset"
            @change="onAddPresetSelect"
            class="select-field model-chain-preset-select"
          >
            <option value="">{{ $t('advanced.ai.selectPreset') }}</option>
            <option
              v-for="preset in modelscopeModelPresets"
              :key="preset.name"
              :value="preset.name"
              :disabled="tempCustomModelChain.includes(preset.name)"
            >
              {{ preset.label }}
            </option>
          </select>
          <button
            type="button"
            class="model-chain-add-btn"
            :disabled="!newModelInput.trim()"
            @click="addPendingModel"
          >
            {{ $t('advanced.ai.modelChainAdd') }}
          </button>
        </div>
      </div>
    </div>
  </div>

  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.ai.requestSettings') }}</h4>
    <div v-if="tempAiServiceType === 'builtin'" class="rate-limit-hint">
      {{ $t('advanced.ai.rateLimitBuiltinHint') }}
    </div>
    <div v-else-if="tempAiServiceType === 'copilot'" class="rate-limit-hint">
      {{ $t('advanced.ai.rateLimitCopilotHint') }}
    </div>
    <div v-else class="rate-limit-hint">
      {{ $t('advanced.ai.rateLimitCustomHint') }}
    </div>

    <div class="setting-item">
      <div class="two-col-row">
        <!-- Rate Limit Setting -->
        <div class="two-col-item">
          <label for="settings-ai-advanced-ai-ratelimit" class="setting-label">{{ $t('advanced.ai.rateLimit') }}</label>
          <div class="slide-interval-group">
            <div class="slide-interval-input-wrapper">
              <input id="settings-ai-advanced-ai-ratelimit"
                v-model.number="tempAiRateLimit"
                type="number"
                min="1"
                :max="maxAiRateLimit"
                class="slide-interval-input"
                :disabled="tempAiServiceType === 'builtin'"
              />
              <span class="interval-unit">{{ $t('advanced.ai.rateLimitUnit') }}</span>
            </div>
          </div>
        </div>

        <!-- Max Concurrent Requests Setting -->
        <div class="two-col-item">
          <label for="settings-ai-advanced-ai-maxconcurrent" class="setting-label">{{ $t('advanced.ai.maxConcurrent') }}</label>
          <div class="slide-interval-group">
            <div class="slide-interval-input-wrapper">
              <input id="settings-ai-advanced-ai-maxconcurrent"
                v-model.number="tempAiMaxConcurrent"
                type="number"
                min="1"
                max="10"
                class="slide-interval-input"
                :disabled="tempAiServiceType === 'builtin'"
              />
              <span class="interval-unit">{{ $t('advanced.ai.maxConcurrentUnit') }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="setting-item">
      <div class="two-col-row">
        <!-- Min Time Between Requests Setting -->
        <div class="two-col-item">
          <label for="settings-ai-advanced-ai-mintime" class="setting-label">{{ $t('advanced.ai.minTime') }}</label>
          <div class="slide-interval-group">
            <div class="slide-interval-input-wrapper">
              <input id="settings-ai-advanced-ai-mintime"
                v-model.number="tempAiMinTime"
                type="number"
                min="0"
                max="60000"
                step="100"
                class="slide-interval-input"
                :disabled="tempAiServiceType === 'builtin'"
              />
              <span class="interval-unit">{{ $t('advanced.ai.minTimeUnit') }}</span>
            </div>
          </div>
        </div>

        <!-- Batch Size Setting -->
        <div class="two-col-item">
          <label for="settings-ai-advanced-ai-batchsize" class="setting-label">{{ $t('advanced.ai.batchSize') }}</label>
          <div class="slide-interval-group">
            <div class="slide-interval-input-wrapper">
              <input id="settings-ai-advanced-ai-batchsize"
                v-model.number="tempAiBatchSize"
                type="number"
                min="1"
                max="10"
                class="slide-interval-input"
                :disabled="tempAiServiceType === 'builtin'"
                @change="updateAiBatchSize"
              />
              <span class="interval-unit">{{ $t('advanced.ai.batchSizeUnit') }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Image Resize Setting -->
    <div class="setting-item">
      <label class="setting-label">{{ $t('advanced.ai.imageResize') }}</label>
      <div class="downsampling-controls">
        <div class="downsampling-control">
          <div class="downsampling-presets no-border-top">
            <button
              v-for="preset in imageResizePresets"
              :key="preset.key"
              @click="selectedImageResizePreset = preset.key; onImageResizePresetChange()"
              :class="['preset-btn', { active: selectedImageResizePreset === preset.key }]"
            >
              {{ preset.label }}
            </button>
          </div>
        </div>
      </div>
      <div class="setting-description">{{ $t('advanced.ai.requestSettingsHint') }}</div>
    </div>

    <!-- Completion body parameters (omit key when Send is unchecked) -->
    <div class="setting-item completion-params">
      <label class="setting-label">{{ $t('advanced.ai.completionParams') }}</label>
      <div class="setting-description">{{ $t('advanced.ai.completionParamsHint') }}</div>

      <table class="completion-params-table">
        <thead>
          <tr>
            <th class="col-send" scope="col">{{ $t('advanced.ai.sendParam') }}</th>
            <th class="col-param" scope="col">{{ $t('advanced.ai.paramName') }}</th>
            <th class="col-value" scope="col">{{ $t('advanced.ai.paramValue') }}</th>
            <th class="col-note" scope="col">{{ $t('advanced.ai.paramNote') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr :class="{ 'row-omitted': !tempRequestBodySend.maxTokens }">
            <td class="col-send">
              <input
                type="checkbox"
                v-model="tempRequestBodySend.maxTokens"
                :disabled="tempAiServiceType === 'builtin'"
                :aria-label="$t('advanced.ai.sendParam')"
              />
            </td>
            <td class="col-param"><code>max_tokens</code></td>
            <td class="col-value">
              <input
                v-model.number="tempRequestBodyValues.maxTokens"
                type="number"
                min="1"
                max="8192"
                class="completion-value-input"
                :disabled="tempAiServiceType === 'builtin' || !tempRequestBodySend.maxTokens"
              />
            </td>
            <td class="col-note">{{ $t('advanced.ai.maxTokensNote') }}</td>
          </tr>

          <tr :class="{ 'row-omitted': !tempRequestBodySend.temperature }">
            <td class="col-send">
              <input
                type="checkbox"
                v-model="tempRequestBodySend.temperature"
                :disabled="tempAiServiceType === 'builtin'"
                :aria-label="$t('advanced.ai.sendParam')"
              />
            </td>
            <td class="col-param"><code>temperature</code></td>
            <td class="col-value">
              <input
                v-model.number="tempRequestBodyValues.temperature"
                type="number"
                min="0"
                max="2"
                step="0.1"
                class="completion-value-input"
                :disabled="tempAiServiceType === 'builtin' || !tempRequestBodySend.temperature"
              />
            </td>
            <td class="col-note">{{ $t('advanced.ai.temperatureNote') }}</td>
          </tr>

          <tr :class="{ 'row-omitted': !tempRequestBodySend.topP }">
            <td class="col-send">
              <input
                type="checkbox"
                v-model="tempRequestBodySend.topP"
                :disabled="tempAiServiceType === 'builtin'"
                :aria-label="$t('advanced.ai.sendParam')"
              />
            </td>
            <td class="col-param"><code>top_p</code></td>
            <td class="col-value">
              <input
                v-model.number="tempRequestBodyValues.topP"
                type="number"
                min="0"
                max="1"
                step="0.05"
                class="completion-value-input"
                :disabled="tempAiServiceType === 'builtin' || !tempRequestBodySend.topP"
              />
            </td>
            <td class="col-note">{{ $t('advanced.ai.topPNote') }}</td>
          </tr>

          <tr class="row-fixed">
            <td class="col-send">
              <input
                type="checkbox"
                :checked="true"
                disabled
                :aria-label="$t('advanced.ai.sendParam')"
              />
            </td>
            <td class="col-param"><code>stream</code></td>
            <td class="col-value">
              <label class="bool-toggle disabled">
                <input type="checkbox" :checked="false" disabled />
                <span>{{ $t('advanced.ai.streamOff') }}</span>
              </label>
            </td>
            <td class="col-note">{{ $t('advanced.ai.streamNote') }}</td>
          </tr>

          <tr
            :class="{
              'row-fixed': tempAiServiceType === 'copilot' || tempAiServiceType === 'builtin',
              'row-omitted': tempAiServiceType !== 'copilot' && tempAiServiceType !== 'builtin' && !tempRequestBodySend.enableThinking
            }"
          >
            <td class="col-send">
              <input
                v-if="tempAiServiceType === 'copilot'"
                type="checkbox"
                :checked="false"
                disabled
                :aria-label="$t('advanced.ai.sendParam')"
              />
              <input
                v-else
                type="checkbox"
                v-model="tempRequestBodySend.enableThinking"
                :disabled="tempAiServiceType === 'builtin'"
                :aria-label="$t('advanced.ai.sendParam')"
              />
            </td>
            <td class="col-param">
              <select
                class="param-key-select"
                v-model="tempRequestBodyValues.thinkingKey"
                :disabled="tempAiServiceType === 'copilot' || tempAiServiceType === 'builtin' || !tempRequestBodySend.enableThinking"
                :aria-label="$t('advanced.ai.thinkingKeyLabel')"
              >
                <option value="enable_thinking">enable_thinking</option>
                <option value="thinking">thinking</option>
              </select>
            </td>
            <td class="col-value">
              <label
                class="bool-toggle"
                :class="{
                  disabled: tempAiServiceType === 'copilot' || tempAiServiceType === 'builtin' || !tempRequestBodySend.enableThinking
                }"
              >
                <input
                  v-if="tempAiServiceType === 'copilot'"
                  type="checkbox"
                  :checked="false"
                  disabled
                />
                <input
                  v-else
                  type="checkbox"
                  v-model="tempRequestBodyValues.enableThinking"
                  :disabled="tempAiServiceType === 'builtin' || !tempRequestBodySend.enableThinking"
                />
                <span>{{
                  tempAiServiceType === 'copilot'
                    ? $t('advanced.ai.thinkingOff')
                    : (tempRequestBodyValues.enableThinking
                      ? $t('advanced.ai.thinkingOn')
                      : $t('advanced.ai.thinkingOff'))
                }}</span>
              </label>
            </td>
            <td class="col-note">{{
              tempAiServiceType === 'copilot'
                ? $t('advanced.ai.thinkingCopilotNote')
                : $t('advanced.ai.enableThinkingHint')
            }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
  </template>

  <div class="advanced-setting-section">
    <h4>{{ $t('advanced.aiBehaviour.title') }}</h4>
    <div class="setting-item">
      <label class="setting-label">{{ $t('advanced.aiBehaviour.distinguishLabel') }}</label>
      <div class="setting-description">{{ $t('advanced.aiBehaviour.distinguishDescription') }}</div>
      <div class="prevent-sleep-control">
        <label class="checkbox-label">
          <input type="checkbox" v-model="tempDistinguishMaybeSlide" />
          {{ $t('advanced.aiBehaviour.distinguishToggle') }}
        </label>
      </div>
    </div>
  </div>

  <div v-if="tempAiClassifierMode === 'llm'" class="advanced-setting-section">
    <h4>{{ $t('advanced.ai.prompts') }}</h4>
    <div class="setting-description ai-prompts-variant-hint">
      {{ tempDistinguishMaybeSlide
        ? $t('advanced.ai.variantDistinguishHint')
        : $t('advanced.ai.variantSimpleHint') }}
    </div>
    <!-- Which variant is being edited is only worth saying as the contract the
         model has to answer with, so spell the classes out instead of tagging
         the heading with a name the user then has to decode. -->
    <div class="setting-description ai-prompts-contract">
      <span>{{ $t('advanced.ai.responsesMustBe') }}</span>
      <code v-for="name in promptClassNames" :key="name" class="json-example">{{ name }}</code>
    </div>

    <!-- Simple variant: slide / not_slide -->
    <template v-if="!tempDistinguishMaybeSlide">
      <div class="setting-item">
        <div class="setting-label-with-reset">
          <label for="settings-ai-prompt-live-simple" class="setting-label">{{ $t('advanced.ai.promptLive') }}</label>
          <button @click="resetAiPrompt('live', 'simple')" class="reset-btn" :title="$t('settings.resetToDefault')">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
              <path d="M21 3v5h-5"/>
              <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
              <path d="M3 21v-5h5"/>
            </svg>
          </button>
        </div>
        <div class="setting-description">
          {{ $t('advanced.ai.promptLiveDescription') }}
          <code class="json-example">{"classification": "slide"}</code> {{ $t('advanced.ai.or') }} <code class="json-example">{"classification": "not_slide"}</code>
        </div>
        <textarea id="settings-ai-prompt-live-simple"
          v-model="tempAiPromptLive"
          class="ai-prompt-textarea"
          :aria-invalid="promptMissingFormats['live.simple'].length > 0"
          :aria-describedby="promptMissingFormats['live.simple'].length > 0 ? 'settings-ai-prompt-live-simple-error' : undefined"
          rows="6"
          :placeholder="$t('advanced.ai.promptPlaceholder')"
        ></textarea>
        <div v-if="promptMissingFormats['live.simple'].length > 0" id="settings-ai-prompt-live-simple-error" class="ai-prompt-error selectable" role="alert">
          <span>{{ $t('advanced.ai.promptMissingFormat') }}</span>
          <code v-for="example in promptMissingFormats['live.simple']" :key="example" class="json-example">{{ example }}</code>
        </div>
      </div>

      <div class="setting-item">
        <div class="setting-label-with-reset">
          <label for="settings-ai-prompt-recorded-simple" class="setting-label">{{ $t('advanced.ai.promptRecorded') }}</label>
          <button @click="resetAiPrompt('recorded', 'simple')" class="reset-btn" :title="$t('settings.resetToDefault')">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
              <path d="M21 3v5h-5"/>
              <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
              <path d="M3 21v-5h5"/>
            </svg>
          </button>
        </div>
        <div class="setting-description">
          {{ $t('advanced.ai.promptRecordedDescription') }}
          <code class="json-example">{"image_0": "slide", "image_1": "not_slide", ...}</code>
        </div>
        <textarea id="settings-ai-prompt-recorded-simple"
          v-model="tempAiPromptRecorded"
          class="ai-prompt-textarea"
          :aria-invalid="promptMissingFormats['recorded.simple'].length > 0"
          :aria-describedby="promptMissingFormats['recorded.simple'].length > 0 ? 'settings-ai-prompt-recorded-simple-error' : undefined"
          rows="6"
          :placeholder="$t('advanced.ai.promptPlaceholder')"
        ></textarea>
        <div v-if="promptMissingFormats['recorded.simple'].length > 0" id="settings-ai-prompt-recorded-simple-error" class="ai-prompt-error selectable" role="alert">
          <span>{{ $t('advanced.ai.promptMissingFormat') }}</span>
          <code v-for="example in promptMissingFormats['recorded.simple']" :key="example" class="json-example">{{ example }}</code>
        </div>
      </div>
    </template>

    <!-- Distinguish variant: slide / not_slide / may_be_slide_edit -->
    <template v-else>
      <div class="setting-item">
        <div class="setting-label-with-reset">
          <label for="settings-ai-prompt-live-distinguish" class="setting-label">{{ $t('advanced.ai.promptLive') }}</label>
          <button @click="resetAiPrompt('live', 'distinguish')" class="reset-btn" :title="$t('settings.resetToDefault')">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
              <path d="M21 3v5h-5"/>
              <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
              <path d="M3 21v-5h5"/>
            </svg>
          </button>
        </div>
        <div class="setting-description">
          {{ $t('advanced.ai.promptLiveDescription') }}
          <code class="json-example">{"classification": "slide"}</code>,
          <code class="json-example">{"classification": "not_slide"}</code> {{ $t('advanced.ai.or') }}
          <code class="json-example">{"classification": "may_be_slide_edit"}</code>
        </div>
        <textarea id="settings-ai-prompt-live-distinguish"
          v-model="tempAiPromptLiveDistinguish"
          class="ai-prompt-textarea"
          :aria-invalid="promptMissingFormats['live.distinguish'].length > 0"
          :aria-describedby="promptMissingFormats['live.distinguish'].length > 0 ? 'settings-ai-prompt-live-distinguish-error' : undefined"
          rows="6"
          :placeholder="$t('advanced.ai.promptPlaceholder')"
        ></textarea>
        <div v-if="promptMissingFormats['live.distinguish'].length > 0" id="settings-ai-prompt-live-distinguish-error" class="ai-prompt-error selectable" role="alert">
          <span>{{ $t('advanced.ai.promptMissingFormat') }}</span>
          <code v-for="example in promptMissingFormats['live.distinguish']" :key="example" class="json-example">{{ example }}</code>
        </div>
      </div>

      <div class="setting-item">
        <div class="setting-label-with-reset">
          <label for="settings-ai-prompt-recorded-distinguish" class="setting-label">{{ $t('advanced.ai.promptRecorded') }}</label>
          <button @click="resetAiPrompt('recorded', 'distinguish')" class="reset-btn" :title="$t('settings.resetToDefault')">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>
              <path d="M21 3v5h-5"/>
              <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>
              <path d="M3 21v-5h5"/>
            </svg>
          </button>
        </div>
        <div class="setting-description">
          {{ $t('advanced.ai.promptRecordedDescription') }}
          <code class="json-example">{"image_0": "slide", "image_1": "not_slide", "image_2": "may_be_slide_edit", ...}</code>
        </div>
        <textarea id="settings-ai-prompt-recorded-distinguish"
          v-model="tempAiPromptRecordedDistinguish"
          class="ai-prompt-textarea"
          :aria-invalid="promptMissingFormats['recorded.distinguish'].length > 0"
          :aria-describedby="promptMissingFormats['recorded.distinguish'].length > 0 ? 'settings-ai-prompt-recorded-distinguish-error' : undefined"
          rows="6"
          :placeholder="$t('advanced.ai.promptPlaceholder')"
        ></textarea>
        <div v-if="promptMissingFormats['recorded.distinguish'].length > 0" id="settings-ai-prompt-recorded-distinguish-error" class="ai-prompt-error selectable" role="alert">
          <span>{{ $t('advanced.ai.promptMissingFormat') }}</span>
          <code v-for="example in promptMissingFormats['recorded.distinguish']" :key="example" class="json-example">{{ example }}</code>
        </div>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { builtinNoticeText } from '@common/aiRequestSettings'
import { useSettingsContext } from '@features/settings/settingsContext'
import { useAccountBlocked } from '@shared/services/accountBlocked'
import MlThresholdSlider from '../MlThresholdSlider.vue'

const { advanced, cache, ai } = useSettingsContext()
const accountBlocked = useAccountBlocked()

const { tempDistinguishMaybeSlide } = advanced.imageProcessing

// The classification literals the prompts must produce. Not translated —
// they are API values the model echoes back verbatim.
const promptClassNames = computed(() =>
  tempDistinguishMaybeSlide.value
    ? ['slide', 'not_slide', 'may_be_slide_edit']
    : ['slide', 'not_slide']
)
const { formatCacheSize } = cache

const {
  tempAiServiceType,
  tempAiCustomApiBaseUrl,
  tempAiCustomApiKey,
  tempAiCustomModelName,
  showApiKey,
  tempAiRateLimit,
  tempAiBatchSize,
  maxAiRateLimit,
  tempAiMaxConcurrent,
  tempAiMinTime,
  tempRequestBodyValues,
  tempRequestBodySend,
  selectedImageResizePreset,
  imageResizePresets,
  onImageResizePresetChange,
  tempAiPromptLive,
  tempAiPromptRecorded,
  tempAiPromptLiveDistinguish,
  tempAiPromptRecordedDistinguish,
  promptMissingFormats,
  builtinStatus,
  apiUrlPresets,
  modelscopeModelPresets,
  selectedApiUrlPreset,
  currentCustomProvider,
  tempCustomModelChain,
  exhaustedModels,
  moveModelUp,
  moveModelDown,
  updateModelAt,
  removeModelAt,
  newModelInput,
  selectedAddPreset,
  onAddPresetSelect,
  addPendingModel,
  refreshBuiltinModel,
  onApiUrlPresetChange,
  resetAiPrompt,
  updateAiBatchSize,
  openCustomServiceDocs,
  // Copilot
  tempCopilotGhoToken,
  tempCopilotModelName,
  copilotUsername,
  copilotAvatarUrl,
  showCopilotToken,
  copilotOAuthStep,
  copilotUserCode,
  copilotVerificationUri,
  copilotOAuthError,
  isCopilotLoading,
  copilotModelPresets,
  selectedCopilotModelPreset,
  startCopilotOAuth,
  validateCopilotToken,
  cancelCopilotOAuth,
  disconnectCopilot,
  onCopilotModelPresetChange,
  // ML classifier
  tempAiClassifierMode,
  tempMlThresholds,
  mlModelInfo,
  watchMlModelInfo,
  mlModelActionBusy,
  mlModelActionFailed,
  importCustomMlModel,
  deleteCustomMlModel,
  downloadDefaultMlModel,
  deleteDownloadedMlModel,
} = ai

const { locale } = useI18n()
// The service's notice in the UI language (Chinese for zh, English otherwise).
const builtinPausedNotice = computed(() => builtinNoticeText(builtinStatus.value.notice, String(locale.value)))

const showMlModel = computed(() => tempAiClassifierMode.value === 'ml' || (
  mlModelInfo.value && (mlModelInfo.value.customExists || mlModelInfo.value.downloadedSizeBytes !== null || mlModelInfo.value.downloadStatus !== 'idle')
))
let stopWatchingMlModel: (() => void) | undefined
onMounted(() => { stopWatchingMlModel = watchMlModelInfo() })
onUnmounted(() => stopWatchingMlModel?.())

const copilotCodeCopied = ref(false)
const copyUserCode = async () => {
  if (!copilotUserCode.value) return
  try {
    await navigator.clipboard.writeText(copilotUserCode.value)
    copilotCodeCopied.value = true
    setTimeout(() => { copilotCodeCopied.value = false }, 2000)
  } catch {
    // Clipboard API may not be available
  }
}

const openCopilotVerificationUrl = () => {
  if (copilotVerificationUri.value) {
    window.electronAPI.shell.openExternal(copilotVerificationUri.value)
  }
}
</script>

<style scoped>
.ml-model-row {
  flex-wrap: wrap;
}

.ml-model-row .model-info {
  flex-basis: 12rem;
}

.ml-model-row .model-actions {
  flex-wrap: wrap;
  flex-shrink: 1;
}

.model-progress {
  font-variant-numeric: tabular-nums;
}

.ml-model-error {
  margin-top: 6px;
  color: var(--danger);
}

.completion-params {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border-color);
}

.completion-params-table {
  width: 100%;
  margin-top: 10px;
  border-collapse: collapse;
  font-size: 12px;
  border: 1px solid var(--border-color);
  border-radius: 6px;
  overflow: hidden;
  background: var(--bg-surface);
}

.completion-params-table thead th {
  text-align: left;
  font-weight: 600;
  font-size: 11px;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: var(--text-secondary);
  background: var(--bg-subtle);
  border-bottom: 1px solid var(--border-color);
  padding: 8px 10px;
  white-space: nowrap;
}

.completion-params-table tbody td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--border-color);
  vertical-align: middle;
  color: var(--text-primary);
}

.completion-params-table tbody tr:last-child td {
  border-bottom: none;
}

.completion-params-table tbody tr:hover {
  background: var(--bg-hover);
}

.completion-params-table tbody tr.row-omitted {
  opacity: 0.55;
}

.completion-params-table tbody tr.row-fixed {
  opacity: 0.6;
}

.completion-params-table tbody tr.row-fixed:hover {
  background: transparent;
}

.completion-params-table .col-send {
  width: 56px;
  text-align: center;
}

.completion-params-table thead th.col-send {
  text-align: center;
}

.completion-params-table .col-param {
  width: 34%;
  min-width: 150px;
}

.completion-params-table .col-param code {
  display: inline-block;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-color);
  color: var(--text-primary);
}

.param-key-select {
  display: block;
  width: 100%;
  max-width: 180px;
  box-sizing: border-box;
  padding: 4px 8px;
  border: 1px solid var(--border-input);
  border-radius: 4px;
  background: var(--bg-input);
  color: var(--text-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  line-height: 1.3;
  cursor: pointer;
}

.param-key-select:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.param-key-select:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--focus-ring);
}

.completion-params-table .col-value {
  width: 140px;
  white-space: nowrap;
}

.completion-params-table .col-note {
  color: var(--text-muted);
  font-size: 11px;
  line-height: 1.35;
}

.completion-value-input {
  width: 100%;
  max-width: 120px;
  box-sizing: border-box;
  padding: 4px 8px;
  border: 1px solid var(--border-input);
  border-radius: 4px;
  background: var(--bg-input);
  color: var(--text-primary);
  font-size: 12px;
}

.completion-value-input:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.completion-value-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--focus-ring);
}

.bool-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
  cursor: pointer;
  user-select: none;
}

.bool-toggle.disabled {
  cursor: not-allowed;
}

.custom-api-settings {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--border-color);
}

/* Copilot settings */
.copilot-settings {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--border-color);
}

.copilot-user-info {
  margin-bottom: 12px;
}

.copilot-user-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background-color: var(--success-bg);
  border: 1px solid var(--success-border);
  border-radius: 4px;
}

.copilot-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
}

.copilot-username {
  flex: 1;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
}

.copilot-disconnect-btn {
  padding: 4px 10px;
  border: 1px solid var(--danger);
  background-color: transparent;
  color: var(--danger);
  font-size: 11px;
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.2s;
}

.copilot-disconnect-btn:hover {
  background-color: var(--danger);
  color: var(--text-on-fill);
}

.copilot-auth-section {
  margin-bottom: 12px;
}

.copilot-oauth-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  padding: 7px 14px;
  border: 1px solid var(--brand-github);
  background-color: var(--brand-github);
  color: var(--text-on-fill);
  font-size: 12px;
  font-weight: 500;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.2s;
}

.copilot-oauth-btn:hover:not(:disabled) {
  background-color: #3b434b;
}

.copilot-oauth-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.copilot-or-divider {
  display: flex;
  align-items: center;
  margin: 12px 0;
  gap: 8px;
}

.copilot-or-divider::before,
.copilot-or-divider::after {
  content: '';
  flex: 1;
  border-top: 1px solid var(--border-input);
}

.copilot-or-divider span {
  font-size: 11px;
  color: var(--text-muted);
  text-transform: uppercase;
}

.copilot-verify-btn {
  flex: 0 0 auto;
  min-width: 60px;
}

.copilot-error {
  margin-top: 8px;
  padding: 8px 10px;
  background-color: var(--danger-bg);
  border: 1px solid var(--danger-border);
  border-radius: 4px;
  font-size: 12px;
  color: var(--danger);
}

.copilot-waiting {
  text-align: center;
  padding: 16px 0;
}

.copilot-enter-code-label {
  font-size: 12px;
  color: var(--text-secondary);
  margin-bottom: 8px;
}

.copilot-user-code {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 24px;
  font-weight: 700;
  font-family: 'Menlo', 'Monaco', 'Consolas', monospace;
  letter-spacing: 4px;
  color: var(--text-primary);
  padding: 12px;
  background-color: var(--bg-card);
  border: 2px dashed var(--border-strong);
  border-radius: 8px;
  margin-bottom: 12px;
  cursor: pointer;
  position: relative;
  transition: background-color 0.15s, border-color 0.15s;
}

.copilot-user-code:hover {
  background-color: var(--bg-hover);
  border-color: var(--accent);
}

.copilot-code-copied {
  position: absolute;
  right: 10px;
  font-size: 11px;
  font-weight: 400;
  letter-spacing: 0;
  color: var(--success);
}

.copilot-waiting-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-secondary);
}

.copilot-verification-url {
  color: var(--link-color);
  cursor: pointer;
  text-decoration: underline;
  word-break: break-all;
}

.copilot-verification-url:hover {
  color: var(--accent-hover);
}

.copilot-cancel-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: none;
  background: none;
  color: var(--text-secondary);
  cursor: pointer;
  border-radius: 4px;
  padding: 0;
  flex-shrink: 0;
}

.copilot-cancel-btn:hover {
  background-color: var(--bg-hover);
  color: var(--danger);
}

.copilot-model-setting {
  margin-top: 12px;
}

/* Token/key/url rows: shared .input-group, with top spacing under the label */
.input-group {
  margin-top: 8px;
}

.api-url-input,
.api-key-input,
.model-name-input {
  flex: 1;
  min-width: 0;
}

/* Compact auto-width preset selects (inline in a row, not full width) */
.api-url-preset-select,
.model-preset-select {
  flex: 0 0 auto;
  width: auto;
  min-width: 130px;
}

.model-chain-hint {
  font-size: 11px;
  color: var(--text-secondary);
  line-height: 1.4;
  margin-bottom: 8px;
}

.model-chain-list {
  list-style: none;
  margin: 0;
  padding: 0;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: var(--bg-subtle);
}

.model-chain-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px 6px 4px;
  border-bottom: 1px solid var(--border-color);
}

.model-chain-row:last-child {
  border-bottom: none;
}

.model-chain-row.is-exhausted .model-chain-input {
  opacity: 0.6;
}

.model-chain-index {
  flex: 0 0 auto;
  min-width: 14px;
  text-align: center;
  font-size: 11px;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.model-chain-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--border-input);
  border-radius: 4px;
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  background: var(--bg-input);
  color: var(--text-primary);
}

.model-chain-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--focus-ring);
}

.model-chain-badges {
  flex: 0 0 auto;
  display: flex;
  gap: 4px;
}

.model-chain-badge {
  display: inline-block;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 500;
  white-space: nowrap;
}

.model-chain-badge.primary {
  background: var(--badge-active-bg);
  color: var(--badge-active-text);
}

.model-chain-badge.exhausted {
  background: var(--warning-bg);
  color: var(--warning);
}

.model-chain-actions {
  flex: 0 0 auto;
  display: flex;
  gap: 2px;
}

.model-chain-move-btn,
.model-chain-remove-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--border-input);
  border-radius: 4px;
  background: var(--bg-card);
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 12px;
}

.model-chain-move-btn:hover:not(:disabled),
.model-chain-remove-btn:hover:not(:disabled) {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.model-chain-remove-btn {
  font-size: 16px;
  line-height: 1;
  color: var(--text-muted);
}

.model-chain-remove-btn:hover:not(:disabled) {
  background: var(--danger-bg);
  color: var(--danger);
  border-color: var(--danger-border);
}

.model-chain-move-btn:disabled,
.model-chain-remove-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.model-chain-empty {
  padding: 10px;
  font-size: 11px;
  color: var(--text-muted);
  text-align: center;
  border: 1px dashed var(--border-input);
  border-radius: 4px;
  background: var(--bg-subtle);
}

.model-chain-add-row {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}

.model-chain-add-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--border-input);
  border-radius: 4px;
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  background: var(--bg-input);
  color: var(--text-primary);
}

.model-chain-add-input:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--focus-ring);
}

/* .select-field provides the look; this only constrains the width so the
   preset select sits inline next to the model-chain add input. */
.model-chain-preset-select {
  flex: 0 0 auto;
  width: auto;
  min-width: 130px;
}

.model-chain-add-btn {
  flex: 0 0 auto;
  padding: 6px 12px;
  border: 1px solid var(--accent);
  border-radius: 4px;
  background: var(--accent);
  color: var(--text-on-accent);
  font-size: 12px;
  cursor: pointer;
}

.model-chain-add-btn:hover:not(:disabled) {
  background: var(--accent-hover);
  border-color: var(--accent-hover);
}

.model-chain-add-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.rate-limit-hint {
  font-size: 11px;
  color: var(--warning);
  line-height: 1.4;
  margin-bottom: 16px;
}

.ai-prompts-variant-hint {
  margin-bottom: 6px;
}

/* The classes the model must answer with — the useful half of the variant
   badge this replaced, read as content rather than as a colored tag. */
.ai-prompts-contract {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 14px;
}

.ai-prompt-textarea {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border-input);
  border-radius: 4px;
  font-size: 12px;
  font-family: 'Menlo', 'Monaco', 'Consolas', monospace;
  background-color: var(--bg-input);
  color: var(--text-primary);
  resize: vertical;
  min-height: 100px;
  margin-top: 8px;
  line-height: 1.5;
}

.ai-prompt-textarea:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--focus-ring);
}

.ai-prompt-textarea::placeholder {
  color: var(--text-muted);
}

.ai-prompt-textarea[aria-invalid='true'] {
  border-color: var(--danger);
}

.ai-prompt-error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--danger);
}

.setting-description .json-example,
.ai-prompt-error .json-example {
  font-family: 'SF Mono', 'Monaco', 'Menlo', 'Consolas', monospace;
  font-size: 10px;
  background-color: var(--hover-tint);
  padding: 2px 5px;
  border-radius: 3px;
  color: var(--text-primary);
  white-space: nowrap;
}

/* Built-in model display styles */
.builtin-model-info {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--border-color);
}

.builtin-model-display {
  display: flex;
  align-items: center;
  margin-top: 8px;
  padding: 10px 12px;
  background-color: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 4px;
  min-height: 20px;
  gap: 8px;
}

.builtin-status {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  flex: 1;
  min-width: 0;
  font-size: 13px;
  /* Fixed line box so the 8px mark centres on the first line whatever the font
     (the model name is monospace, the status lines are the UI font). */
  line-height: 20px;
  color: var(--text-primary);
}

.status-mark {
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  margin-top: 6px;
  border-radius: 50%;
  box-sizing: border-box;
  background-color: var(--text-primary);
}

.builtin-status.is-paused .status-mark {
  background-color: transparent;
  border: 1.5px solid var(--text-secondary);
}

.builtin-status.is-unreachable {
  color: var(--danger);
}

.builtin-status.is-unreachable .status-mark {
  background-color: var(--danger);
}

.builtin-status.is-checking {
  color: var(--text-secondary);
  align-items: center;
}

.status-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.status-notice {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.4;
}

.loading-spinner-small {
  flex-shrink: 0;
  width: 14px;
  height: 14px;
  border: 2px solid var(--border-color);
  border-top: 2px solid var(--accent);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

.model-name {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
  font-family: 'Menlo', 'Monaco', 'Consolas', monospace;
}

.cloudflare-hint {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-top: 10px;
  padding: 10px 12px;
  background-color: var(--warning-bg);
  border: 1px solid var(--warning-border);
  border-radius: 4px;
  font-size: 12px;
  color: var(--warning);
  line-height: 1.4;
}

.cloudflare-hint svg {
  flex-shrink: 0;
  margin-top: 1px;
}

.builtin-disclaimer {
  margin-top: 12px;
  padding: 10px 12px;
  font-size: 10px;
  color: var(--text-muted);
  line-height: 1.5;
  background-color: var(--hover-tint);
  border-radius: 4px;
}

</style>
