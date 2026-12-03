<template>
  <div class="onboarding-overlay">
    <div ref="cardEl" v-dialog class="onboarding-card" :data-onboarding-kind="kind">
      <button
        v-if="isSignIn && !isLoggedIn"
        type="button"
        class="onboarding-close"
        :aria-label="$t('advanced.cancel')"
        @click="skipOnboarding"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <line x1="18" y1="6" x2="6" y2="18"/>
          <line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>
      <!-- Legal notice: opens every first-run and What's New. One way forward
           (agree). Skip Setup is offered on the steps after it. -->
      <template v-if="isLegal">
        <div class="legal-page">
          <h2 class="hero-title legal-title">{{ $t('onboarding.welcomeTitle') }}</h2>
          <p class="legal-lead">{{ $t(isWhatsNew ? 'onboarding.legal.whatsNewLead' : 'onboarding.legal.welcomeLead') }}</p>

          <section v-for="section in LEGAL_SECTIONS" :key="section.key" class="legal-section">
            <h3 class="legal-heading">
              <svg class="legal-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <template v-if="section.key === 'copyright'">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M14.83 14.83a4 4 0 1 1 0-5.66" />
                </template>
                <template v-else>
                  <!-- affiliation -->
                  <path d="M3 21h18" />
                  <path d="M5 21V10l7-5 7 5v11" />
                  <path d="M9 21v-6h6v6" />
                </template>
              </svg>
              {{ $t(`onboarding.legal.items.${section.key}.title`) }}
            </h3>
            <ul class="legal-points">
              <li v-for="point in section.points" :key="point">{{ $t(`onboarding.legal.items.${section.key}.${point}`) }}</li>
            </ul>
          </section>
        </div>

        <div class="onboarding-footer legal-footer">
          <div class="legal-footer-text">
            <p class="legal-agree">{{ $t('onboarding.legal.agree') }}</p>
            <div class="legal-links">
              <template v-for="(link, i) in LEGAL_LINKS" :key="link.key">
                <span v-if="i > 0" class="legal-dot" aria-hidden="true">•</span>
                <a class="legal-link" :href="link.url" @click.prevent="openLegal(link.url)">{{ $t(`onboarding.legal.${link.key}`) }}</a>
              </template>
            </div>
          </div>
          <button class="btn btn--primary legal-accept" @click="next">
            {{ $t('onboarding.legal.accept') }}
          </button>
        </div>
      </template>

      <!-- Configuration steps -->
      <template v-else-if="isConfig">
        <div class="onboarding-progress">
          <span
            v-for="(s, i) in configSteps"
            :key="s.id"
            class="progress-dot"
            :class="{ active: s.id === currentId, done: i < configIndex }"
          />
        </div>

        <div class="onboarding-body">
          <span class="step-label">{{ $t('onboarding.stepLabel', { current: configIndex + 1, total: configSteps.length }) }}</span>

          <!-- Output directory -->
          <template v-if="currentId === 'output'">
            <h3 class="step-title">{{ $t('onboarding.outputTitle') }}</h3>
            <p class="step-description">{{ $t('onboarding.outputDescription') }}</p>
            <div class="input-group">
              <input
                :value="outputDirectory"
                type="text"
                readonly
                class="text-input directory-input"
                :title="outputDirectory"
              />
              <button @click="selectOutputDirectory" class="btn btn--primary">{{ $t('settings.browse') }}</button>
            </div>
            <div v-if="outputDirectoryBusy" class="setting-description output-busy" role="alert">{{ $t('settings.outputDirectoryBusy') }}</div>
          </template>

          <!-- Connection mode -->
          <template v-else-if="currentId === 'connection'">
            <h3 class="step-title">{{ $t('onboarding.connectionTitle') }}</h3>
            <p class="step-description">{{ $t('onboarding.connectionDescription') }}</p>
            <div class="mode-toggle">
              <button
                @click="setConnectionMode('auto')"
                :class="['mode-btn', { active: connectionMode === 'auto' }]"
              >
                {{ $t('settings.autoNetwork') }}
              </button>
              <button
                @click="setConnectionMode('internal')"
                :class="['mode-btn', { active: connectionMode === 'internal' }]"
              >
                {{ $t('settings.internalNetwork') }}
              </button>
              <button
                @click="setConnectionMode('external')"
                :class="['mode-btn', { active: connectionMode === 'external' }]"
              >
                {{ $t('settings.externalNetwork') }}
              </button>
            </div>
            <!-- Proxy defaults: proxyCampusMode direct, proxyOtherMode system. -->
            <p class="step-note connection-proxy-note">{{ $t('onboarding.connectionProxyNote') }}</p>
          </template>

          <!-- Audio mode -->
          <template v-else-if="currentId === 'audio'">
            <h3 class="step-title">{{ $t('onboarding.audioTitle') }}</h3>
            <p class="step-description">{{ $t('onboarding.audioDescription') }}</p>
            <select v-model="muteMode" @change="setMuteMode" class="select-field">
              <option value="normal">{{ $t('settings.normal') }}</option>
              <option value="mute_all">{{ $t('settings.muteAll') }}</option>
              <option value="mute_live">{{ $t('settings.muteLive') }}</option>
              <option value="mute_recorded">{{ $t('settings.muteRecorded') }}</option>
            </select>
            <!-- Same setting as Settings → Playback → Mic Audio by Default. -->
            <div class="prevent-sleep-control audio-mic-control">
              <label class="checkbox-label">
                <input type="checkbox" :checked="preferMicAudio" @change="onPreferMicAudioChange" />
                {{ $t('advanced.enablePreferMicAudio') }}
              </label>
            </div>
          </template>

          <!-- GitHub Copilot AI filtering -->
          <template v-else-if="currentId === 'ai'">
            <h3 class="step-title">{{ $t(aiTitleKey) }}</h3>
            <p class="step-description">{{ $t(aiDescriptionKey) }}</p>

            <!-- Waiting for authorization -->
            <div v-if="isCopilotLoading && copilotUserCode" class="copilot-waiting">
              <button class="copilot-code" @click="copyUserCode" :title="$t('advanced.ai.copilotClickToCopy')">
                <span>{{ copilotUserCode }}</span>
                <span v-if="copilotCodeCopied" class="copilot-code-copied">{{ $t('advanced.ai.copilotCopied') }}</span>
              </button>
              <p class="copilot-hint">
                {{ $t('advanced.ai.copilotEnterCode') }}
                <a class="copilot-url" @click.prevent="openVerificationUrl" :title="copilotVerificationUri">{{ copilotVerificationUri }}</a>
              </p>
              <div class="copilot-status">
                <span class="copilot-spinner"></span>
                <span>{{ $t('advanced.ai.copilotWaitingForAuth') }}</span>
                <button class="copilot-cancel-link" @click="cancelCopilotOAuth">{{ $t('onboarding.cancel') }}</button>
              </div>
            </div>

            <template v-if="!(isCopilotLoading && copilotUserCode)">
              <button
                v-if="!isUsingGithubAi"
                class="copilot-oauth-btn"
                :disabled="isCopilotLoading"
                @click="hasGithubAccount ? useGithubForAi() : loginGithub()"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/>
                </svg>
                {{ $t(hasGithubAccount ? 'onboarding.aiUseGithubCta' : 'onboarding.loginGithub') }}
              </button>
              <button
                v-else
                class="btn btn--primary ai-continue-btn"
                @click="next"
              >
                {{ $t('onboarding.aiContinue') }}
              </button>
              <p v-if="copilotOAuthError" class="copilot-error-text selectable">{{ $t('onboarding.copilotError') }}</p>
            </template>

            <button v-if="!isUsingGithubAi && !isCopilotLoading" class="skip-link ai-configure-later" @click="proceed">
              {{ $t('onboarding.configureLater') }}
            </button>
          </template>

          <!-- Course Sync: asked before sign-in, whose first sync writes the notes -->
          <template v-else-if="currentId === 'courseSync'">
            <h3 class="step-title">{{ $t('onboarding.courseSyncTitle') }}</h3>
            <p class="step-description">{{ $t('onboarding.courseSyncDescription') }}</p>
            <div class="prevent-sleep-control">
              <label class="checkbox-label">
                <input type="checkbox" :checked="courseCloudSync" @change="onCourseCloudSyncChange" />
                {{ $t('advanced.courseSyncEnable') }}
              </label>
            </div>
            <p class="step-note">{{ $t('onboarding.courseSyncNote') }}</p>
          </template>

          <!-- Sign in -->
          <template v-else-if="currentId === 'signIn'">
            <h3 class="step-title">{{ signInTitle }}</h3>
            <p class="step-description">{{ signInDescription }}</p>
            <div v-if="isLoggedIn" class="signin-ready-row">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
              {{ $t('onboarding.signInReadyStatus', { name: userNickname }) }}
            </div>
            <SignInModal
              v-else
              embedded
              @browser-login="onSignInBrowserLogin"
            >
              <template #options>
                <div class="signin-options">
                  <label class="checkbox-label">
                    <input type="checkbox" :checked="rememberPassword" @change="onRememberPasswordChange" />
                    {{ $t('advanced.rememberPassword') }}
                  </label>
                  <label class="checkbox-label" :class="{ 'is-disabled': !rememberPassword }">
                    <input
                      type="checkbox"
                      :checked="rememberPassword && autoSignIn"
                      :disabled="!rememberPassword"
                      @change="onAutoSignInChange"
                    />
                    {{ $t('advanced.autoSignIn') }}
                  </label>
                </div>
              </template>
            </SignInModal>
          </template>

        </div>

        <div v-if="!(isSignIn && !isLoggedIn)" class="onboarding-footer">
          <button class="btn" :disabled="index === 0" @click="back">{{ $t('onboarding.back') }}</button>
          <button type="button" class="skip-link onboarding-skip" @click="finish">{{ $t('onboarding.legal.skipSetup') }}</button>
          <button class="btn btn--primary" @click="next">
            {{ $t('onboarding.next') }}
          </button>
        </div>
      </template>

      <template v-else-if="isDone">
        <div class="onboarding-hero allset-hero">
          <div class="allset-mark" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
          <h2 class="hero-title">{{ $t('onboarding.allSetTitle') }}</h2>
          <p class="hero-subtitle">{{ $t('onboarding.allSetDescription') }}</p>
        </div>

        <!-- Same footer as the steps: standard button, same place. -->
        <div class="onboarding-footer">
          <button class="btn" @click="back">{{ $t('onboarding.back') }}</button>
          <button class="btn btn--primary" @click="finish">
            {{ $t('onboarding.allSetCta') }}
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { COPYRIGHT_URL, DISCLOSURE_URL, TERMS_URL } from '@common/serviceUrls'
import { vDialog } from '@shared/ui/dialog'
import { createLogger } from '@shared/utils/logger';
const log = createLogger('OnboardingModal');
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSettings } from '@features/settings/useSettings'
import { useCopilotOAuth } from '@features/ai/useCopilotOAuth'
import { useAuth } from '@features/platform/useAuth'
import { configStore } from '@shared/services/configStore'
import {
  isConfigOnboardingStep,
  type OnboardingKind,
  type OnboardingStep,
} from '@common/onboarding'
import SignInModal from './SignInModal.vue'

const props = defineProps<{
  kind: OnboardingKind
  steps: OnboardingStep[]
}>()

const emit = defineEmits<{
  (e: 'finish'): void
}>()

const index = ref(0)
const currentId = computed(() => props.steps[index.value]?.id ?? '')
const { t } = useI18n()
const isWhatsNew = computed(() => props.kind === 'whats-new')
const isLegal = computed(() => currentId.value === 'legal')
const isSignIn = computed(() => currentId.value === 'signIn')
const isDone = computed(() => currentId.value === 'done')
const isConfig = computed(() => isConfigOnboardingStep(currentId.value))
// Numbered steps (progress dots).
const configSteps = computed(() => props.steps.filter(s => isConfigOnboardingStep(s.id)))
const configIndex = computed(() => configSteps.value.findIndex(s => s.id === currentId.value))

const LEGAL_SECTIONS = [
  { key: 'copyright', points: ['owners', 'entitled', 'personal'] },
  { key: 'affiliation', points: ['independent', 'views'] },
] as const
// Canonical legal docs live on the web service (same as Help → Legal Notices).
const LEGAL_LINKS = [
  { key: 'terms', url: TERMS_URL },
  { key: 'copyright', url: COPYRIGHT_URL },
  { key: 'disclosure', url: DISCLOSURE_URL },
] as const
const openLegal = (url: string) => {
  void window.electronAPI.shell.openExternal(url)
}

const settings = useSettings()
const {
  outputDirectory,
  outputDirectoryBusy,
  connectionMode,
  muteMode,
  selectOutputDirectory,
  setConnectionMode,
  setMuteMode,
} = settings

// AI filtering step (GitHub Copilot)
const {
  copilotGhoToken,
  copilotOAuthStep,
  copilotUserCode,
  copilotVerificationUri,
  copilotOAuthError,
  isCopilotLoading,
  startCopilotOAuth,
  cancelCopilotOAuth,
  applyLoadedConfig,
} = useCopilotOAuth()

const {
  isLoggedIn,
  userNickname,
  openBrowserLogin,
  smsChallenge,
  cancelSmsChallenge,
} = useAuth()

const signInTitle = computed(() => {
  if (smsChallenge.value) return t('auth.smsTitle')
  if (isLoggedIn.value) return t('onboarding.signInReadyTitle')
  return t('onboarding.signInTitle')
})
const signInDescription = computed(() => {
  if (smsChallenge.value?.phoneHint) return t('auth.smsSentTo', { phone: smsChallenge.value.phoneHint })
  if (smsChallenge.value) return t('auth.smsSentToBoundPhone')
  if (isLoggedIn.value) return t('onboarding.signInReadyDescription')
  return t('onboarding.signInSetupDescription')
})

// Same setting as Settings → General → Course Sync (default on).
const courseCloudSync = computed(() => configStore.courseCloudSync !== false)
const onCourseCloudSyncChange = (event: Event) => {
  void window.electronAPI.config.setCourseCloudSync((event.target as HTMLInputElement).checked)
}

const preferMicAudio = computed(() => configStore.preferMicAudioByDefault === true)
const onPreferMicAudioChange = (event: Event) => {
  void window.electronAPI.config.setPreferMicAudioByDefault((event.target as HTMLInputElement).checked)
}

// Same settings as Settings → General (both default on). Onboarding writes at
// once, like its other steps; turning Remember Password off also deletes any
// saved password (main), and Auto Sign In needs it.
const rememberPassword = computed(() => configStore.rememberPassword !== false)
const autoSignIn = computed(() => configStore.autoSignIn !== false)
const onRememberPasswordChange = (event: Event) => {
  void window.electronAPI.config.setRememberPassword((event.target as HTMLInputElement).checked)
}
const onAutoSignInChange = (event: Event) => {
  void window.electronAPI.config.setAutoSignIn((event.target as HTMLInputElement).checked)
}

const hasGithubAccount = computed(
  () => !!(copilotGhoToken.value || configStore.aiFiltering?.copilotGhoToken)
)
const isUsingGithubAi = computed(() => {
  const ai = configStore.aiFiltering
  return ai?.serviceType === 'copilot' && ai?.classifierMode === 'llm'
})
const aiTitleKey = computed(() => {
  if (isUsingGithubAi.value) return 'onboarding.aiReadyTitle'
  if (hasGithubAccount.value) return 'onboarding.aiHasTokenTitle'
  return 'onboarding.aiTitle'
})
const aiDescriptionKey = computed(() => {
  if (isUsingGithubAi.value) return 'onboarding.aiReadyDescription'
  if (hasGithubAccount.value) return 'onboarding.aiHasTokenDescription'
  return 'onboarding.aiDescription'
})
// Only switch the live AI provider when the user opts in this session
// (new GitHub sign-in, or "Use GitHub for AI filtering"). A stored token
// plus footer Next / skip must not flip serviceType on dismiss.
const adoptedGithubThisSession = ref(false)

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

const openVerificationUrl = () => {
  if (copilotVerificationUri.value) {
    window.electronAPI.shell.openExternal(copilotVerificationUri.value)
  }
}

const persistAiChoice = async () => {
  if (!adoptedGithubThisSession.value) return
  try {
    await window.electronAPI.config.setAIClassifierMode('llm')
    await window.electronAPI.config.setAIFilteringConfig({
      serviceType: 'copilot',
      copilotModelName: 'gpt-4.1',
    })
  } catch (error) {
    log.error('[onboarding] Failed to persist Copilot choice:', error)
  }
}

const loginGithub = async () => {
  await startCopilotOAuth()
  if (copilotOAuthStep.value !== 'success') return
  adoptedGithubThisSession.value = true
  await persistAiChoice()
}

const useGithubForAi = async () => {
  adoptedGithubThisSession.value = true
  await persistAiChoice()
}

onMounted(() => {
  settings.loadConfig()
  const ai = configStore.aiFiltering
  if (ai) void applyLoadedConfig(ai)
})

const next = () => {
  if (index.value + 1 < props.steps.length) index.value += 1
  else void finish()
}
const back = () => {
  if (index.value > 0) index.value -= 1
}
const finish = async () => {
  await persistAiChoice()
  emit('finish')
}
const skipOnboarding = () => {
  if (smsChallenge.value) cancelSmsChallenge()
  void finish()
}
const proceed = () => next()

// Each step replaces the card's content, including whatever had focus.
const cardEl = ref<HTMLElement | null>(null)
watch(index, () => {
  void nextTick(() => {
    cardEl.value?.scrollTo({ top: 0 })
    cardEl.value?.focus({ preventScroll: true })
  })
})

const onSignInBrowserLogin = () => {
  // Overlay would cover BrowserLoginView; App.vue v-shows us off while that
  // view is active. Close without a token skips remaining onboarding; a
  // successful token returns here on the signed-in step 7 state.
  openBrowserLogin()
}
</script>

<style scoped>
.output-busy {
  margin-top: 8px;
  color: var(--danger);
}

.onboarding-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-super-modal);
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: var(--overlay-dark);
  backdrop-filter: blur(2px);
}

.onboarding-card {
  position: relative;
  width: 460px;
  max-width: calc(100vw - 48px);
  min-height: min(360px, calc(100vh - 48px));
  max-height: calc(100vh - 48px);
  overflow-y: auto;
  box-sizing: border-box;
  background-color: var(--bg-modal);
  border: 1px solid var(--border-color);
  border-radius: 16px;
  box-shadow: 0 12px 48px var(--shadow-lg);
  padding: 28px 28px 22px;
  display: flex;
  flex-direction: column;
}

.onboarding-close {
  position: absolute;
  top: 14px;
  right: 14px;
  display: flex;
  padding: 4px;
  border: none;
  border-radius: 4px;
  background: none;
  color: var(--text-secondary);
  cursor: pointer;
  transition: background-color 0.2s;
}

.onboarding-close:hover {
  background-color: var(--bg-hover);
}

/* ── Legal notice (opening page) ──────────────────────── */
.legal-page {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.legal-title {
  margin: 0;
  font-size: 20px;
}

.legal-lead {
  margin: -8px 0 2px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.legal-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.legal-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}

.legal-icon {
  flex-shrink: 0;
  color: var(--text-secondary);
}

.legal-points {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding-left: 20px;
  font-size: 13px;
  line-height: 1.45;
  color: var(--text-primary);
}

.legal-points li::marker {
  color: var(--text-muted);
}

/* Layout from .onboarding-footer, so the hairline and button match the steps. */
.onboarding-footer.legal-footer {
  gap: 16px;
}

.legal-footer-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.legal-agree {
  margin: 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--text-secondary);
}

.legal-links {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11px;
}

.legal-link {
  color: var(--text-secondary);
  text-decoration: none;
  cursor: pointer;
}

.legal-link:hover {
  color: var(--text-primary);
  text-decoration: underline;
}

.legal-dot {
  color: var(--text-muted);
}

.legal-accept {
  flex-shrink: 0;
}

/* ── Hero (all-set page) ──────────────────────────────── */
.onboarding-hero {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 8px;
}

.hero-title {
  margin: 0 0 8px;
  font-size: 20px;
  font-weight: 700;
  color: var(--text-primary);
}

.hero-subtitle {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-secondary);
  max-width: 360px;
}

.allset-hero {
  gap: 0;
}

.allset-mark {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  margin-bottom: 16px;
  border-radius: 50%;
  background-color: var(--success-bg);
  border: 1px solid var(--success-border);
  color: var(--success);
}

/* ── Sign-in dedicated page ───────────────────────────── */
.skip-link {
  margin-top: 14px;
  background: none;
  border: none;
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
  transition: color 0.2s;
}

.skip-link:hover {
  color: var(--text-secondary);
  text-decoration: underline;
}

.signin-ready-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  margin-bottom: 10px;
  border: 1px solid var(--success-border);
  border-radius: 6px;
  background-color: var(--success-bg);
  color: var(--success);
  font-size: 12px;
  font-weight: 600;
}

/* ── Stepped configuration ────────────────────────────── */
.onboarding-progress {
  display: flex;
  justify-content: center;
  gap: 8px;
  margin-bottom: 22px;
}

.progress-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: var(--border-strong);
  transition: all 0.25s ease;
}

.progress-dot.active {
  width: 22px;
  border-radius: 4px;
  background-color: var(--accent);
}

.progress-dot.done {
  background-color: var(--accent);
}

.onboarding-body {
  flex: 1;
  display: flex;
  flex-direction: column;
}

.step-label {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-muted);
  margin-bottom: 10px;
}

.step-title {
  margin: 0 0 8px;
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
}

.step-description {
  margin: 0 0 20px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.directory-input {
  flex: 1;
  min-width: 0;
}

.step-note {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-muted);
}

.connection-proxy-note {
  margin-top: 14px;
}

/* ── Audio step ─────────────────────────────────────── */
.audio-mic-control {
  margin-top: 8px;
}

/* ── Sign-in step ─────────────────────────────────────── */
.signin-options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 20px;
  margin: -2px 0 14px;
}

.signin-options .checkbox-label {
  font-size: 12px;
  color: var(--text-secondary);
}

.signin-options input[type="checkbox"] {
  margin: 0;
  width: 14px;
  height: 14px;
  accent-color: var(--control-accent);
  cursor: pointer;
}

.signin-options .is-disabled {
  opacity: 0.5;
  cursor: default;
}

.signin-options .is-disabled input {
  cursor: default;
}

/* ── AI filtering step (matches Settings copilot UI) ──── */
.copilot-oauth-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  padding: 8px 14px;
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

.copilot-waiting {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin-top: -8px;
  text-align: center;
}

.copilot-code {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-family: 'Menlo', 'Monaco', 'Consolas', monospace;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: 3px;
  color: var(--text-primary);
  padding: 6px 16px;
  border: 1px dashed var(--border-strong);
  border-radius: 8px;
  background-color: var(--bg-card);
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}

.copilot-code:hover {
  border-color: var(--accent);
  background-color: var(--bg-hover);
}

.copilot-code-copied {
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0;
  color: var(--success);
}

.copilot-hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-secondary);
}

.copilot-url {
  color: var(--link-color);
  cursor: pointer;
  text-decoration: underline;
  word-break: break-all;
}

.copilot-url:hover {
  color: var(--accent-hover);
}

.copilot-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-secondary);
}

.copilot-spinner {
  width: 13px;
  height: 13px;
  border: 2px solid var(--border-color);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: onboarding-spin 1s linear infinite;
}

@keyframes onboarding-spin {
  to { transform: rotate(360deg); }
}

.copilot-cancel-link {
  background: none;
  border: none;
  color: var(--text-muted);
  font-size: 12px;
  cursor: pointer;
}

.copilot-cancel-link:hover {
  color: var(--text-secondary);
  text-decoration: underline;
}

.copilot-error-text {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--danger);
}

.ai-configure-later {
  align-self: center;
  margin-top: 14px;
}

.ai-continue-btn {
  width: 100%;
}

.onboarding-footer .onboarding-skip {
  margin: 0 auto 0 4px;
}

.onboarding-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-top: 24px;
  padding-top: 18px;
  border-top: 1px solid var(--border-color);
}
</style>
