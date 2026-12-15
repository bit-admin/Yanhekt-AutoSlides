<template>
  <div class="support-page custom-scrollbar">
    <!-- Slim chrome: opened in its own tab, so the only navigation it owes the
         reader is a way back into the web app. -->
    <header class="topbar">
      <a class="brand" href="/">
        <svg class="brand-mark" width="30" height="22" viewBox="0 0 30 22" fill="none" aria-hidden="true">
          <rect width="30" height="22" rx="5" fill="#FF0000" />
          <polygon points="12,6 20,11 12,16" fill="white" />
          <line x1="6" y1="18" x2="24" y2="18" stroke="white" stroke-width="1.5" stroke-linecap="round" />
        </svg>
        <span class="brand-text">AutoSlides</span>
      </a>
    </header>

    <main class="page-body">
      <div class="hero">
        <p class="eyebrow">{{ $t('support.eyebrow') }}</p>
        <h1 class="page-title">{{ $t('support.title') }}</h1>
        <p class="page-lead">{{ $t('support.lead') }}</p>
      </div>

      <!-- Checking who is writing. -->
      <section v-if="state === 'loading'" class="state-card" aria-live="polite">
        <span class="spinner" aria-hidden="true"></span>
        <p class="state-text">{{ $t('support.checking') }}</p>
      </section>

      <!-- Sent. -->
      <section v-else-if="state === 'sent'" class="state-card state-card--sent" aria-live="polite">
        <span class="state-icon state-icon--done" aria-hidden="true">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
        </span>
        <h2 class="state-title">{{ $t('support.sent.title') }}</h2>
        <p class="state-text">{{ $t('support.sent.text', { address: identity?.replyTo ?? '' }) }}</p>
        <p class="reference">
          <span class="reference-label">{{ $t('support.sent.reference') }}</span>
          <span class="reference-code selectable">{{ reference }}</span>
        </p>
        <div class="state-actions">
          <button type="button" class="btn" @click="writeAnother">{{ $t('support.sent.another') }}</button>
          <a class="btn btn--ghost" href="/">{{ $t('support.backToWeb') }}</a>
        </div>
      </section>

      <!-- Cannot write: not signed in, a dead desktop token, no mail service… -->
      <section v-else-if="blocked" class="state-card">
        <span class="state-icon" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <template v-if="state === 'signedOut' || state === 'expired'">
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </template>
            <template v-else>
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </template>
          </svg>
        </span>
        <h2 class="state-title">{{ $t(`support.blocked.${blocked}.title`) }}</h2>
        <p class="state-text">{{ $t(`support.blocked.${blocked}.text`) }}</p>
        <div class="state-actions">
          <button v-if="blocked === 'signedOut' || blocked === 'expired'" type="button" class="btn btn--primary" @click="goSignIn">
            {{ $t('support.signIn') }}
          </button>
          <button v-if="blocked === 'unreachable'" type="button" class="btn btn--primary" @click="start">
            {{ $t('support.tryAgain') }}
          </button>
          <a class="btn" :href="mailtoHref">{{ $t('support.emailInstead') }}</a>
        </div>
      </section>

      <div v-else-if="identity" class="layout">
        <form class="form" novalidate @submit.prevent="submit">
          <fieldset class="field">
            <legend class="field-title">{{ $t('support.productLabel') }}</legend>
            <div class="product-grid">
              <label
                v-for="option in productOptions"
                :key="option.id"
                class="product-card"
                :class="{ 'is-selected': product === option.id }"
              >
                <input v-model="product" class="sr-only" type="radio" name="product" :value="option.id" />
                <span class="product-icon" aria-hidden="true">
                  <svg v-if="option.id === 'web'" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="2" y1="12" x2="22" y2="12" />
                    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                  </svg>
                  <svg v-else width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="2" y="3" width="20" height="14" rx="2" />
                    <line x1="8" y1="21" x2="16" y2="21" />
                    <line x1="12" y1="17" x2="12" y2="21" />
                  </svg>
                </span>
                <span class="product-text">
                  <span class="product-name">{{ $t(`support.products.${option.id}`) }}</span>
                  <span class="product-desc">{{ $t(`support.products.${option.id}Desc`) }}</span>
                </span>
                <span class="product-tick" aria-hidden="true">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                </span>
              </label>
            </div>
          </fieldset>

          <fieldset class="field">
            <legend class="field-title">{{ $t('support.categoryLabel') }}</legend>
            <div class="chips">
              <label
                v-for="option in SUPPORT_CATEGORIES"
                :key="option"
                class="chip"
                :class="{ 'is-selected': category === option }"
              >
                <input v-model="category" class="sr-only" type="radio" name="category" :value="option" />
                {{ $t(`support.categories.${option}`) }}
              </label>
            </div>
          </fieldset>

          <div class="field">
            <div class="field-head">
              <label class="field-title" for="support-subject">{{ $t('support.subjectLabel') }}</label>
              <span class="counter" :class="{ 'is-over': subjectLength > SUBJECT_MAX }">{{ subjectLength }}/{{ SUBJECT_MAX }}</span>
            </div>
            <input
              id="support-subject"
              v-model="subject"
              class="input-field control"
              type="text"
              autocomplete="off"
              :placeholder="$t(`support.subjectPlaceholder.${category}`)"
            />
          </div>

          <div class="field">
            <div class="field-head">
              <label class="field-title" for="support-message">{{ $t('support.messageLabel') }}</label>
              <span class="counter" :class="{ 'is-over': messageLength > MESSAGE_MAX }">{{ messageLength }}/{{ MESSAGE_MAX }}</span>
            </div>
            <textarea
              id="support-message"
              v-model="message"
              class="input-field control control--area"
              rows="14"
              :placeholder="$t(`support.messagePlaceholder.${category}`)"
            ></textarea>
            <p v-if="product === 'desktop' && !launch.client.version" class="field-hint">{{ $t('support.versionHint') }}</p>
          </div>

          <p v-if="sendError" class="form-error selectable" role="alert">{{ sendError }}</p>

          <div class="form-actions">
            <button type="submit" class="btn btn--primary btn--lg" :disabled="!canSend">
              <span v-if="sending" class="spinner spinner--sm" aria-hidden="true"></span>
              {{ sending ? $t('support.sending') : $t('support.send') }}
            </button>
            <span class="form-actions-hint">{{ sendHint }}</span>
          </div>
        </form>

        <aside class="aside">
          <section class="card">
            <h2 class="card-title">{{ $t('support.sendingAs') }}</h2>
            <div class="who">
              <span class="avatar" aria-hidden="true">{{ initial }}</span>
              <span class="who-text">
                <span class="who-name">{{ identity.name || identity.badge }}</span>
                <span class="who-badge">{{ identity.badge }}</span>
              </span>
            </div>
            <p v-if="fromDesktop" class="pill">{{ $t('support.fromDesktop') }}</p>
            <i18n-t keypath="support.replyNotice" tag="p" class="card-text">
              <template #address>
                <strong class="selectable">{{ identity.replyTo }}</strong>
              </template>
              <template #activate>
                <a :href="CAMPUS_MAIL_URL" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">{{ $t('support.activateLink') }}</a>
              </template>
            </i18n-t>
          </section>

          <section class="card">
            <h2 class="card-title">{{ $t('support.included.title') }}</h2>
            <p class="card-text">{{ $t('support.included.lead') }}</p>
            <dl class="kv">
              <dt>{{ $t('support.included.account') }}</dt>
              <dd>{{ identity.name ? `${identity.name} · ${identity.badge}` : identity.badge }}</dd>
              <dt>{{ $t('support.included.app') }}</dt>
              <dd>{{ appSummary }}</dd>
              <template v-if="client.browser">
                <dt>{{ $t('support.included.browser') }}</dt>
                <dd class="kv-wrap">{{ client.browser }}</dd>
              </template>
              <template v-if="client.locale">
                <dt>{{ $t('support.included.language') }}</dt>
                <dd>{{ client.locale }}</dd>
              </template>
              <template v-if="client.timeZone">
                <dt>{{ $t('support.included.timeZone') }}</dt>
                <dd>{{ client.timeZone }}</dd>
              </template>
            </dl>
          </section>

          <section class="card">
            <h2 class="card-title">{{ $t('support.elsewhere.title') }}</h2>
            <ul class="links">
              <li>
                <a href="/docs" target="_blank" rel="noopener">{{ $t('support.elsewhere.docs') }}</a>
                <span>{{ $t('support.elsewhere.docsDesc') }}</span>
              </li>
              <li>
                <a :href="ISSUE_URL" target="_blank" rel="noopener noreferrer">{{ $t('support.elsewhere.issue') }}</a>
                <span>{{ $t('support.elsewhere.issueDesc') }}</span>
              </li>
              <li>
                <a :href="QQ_GROUP_URL" target="_blank" rel="noopener noreferrer">{{ $t('support.elsewhere.qq') }}</a>
                <span>{{ $t('support.elsewhere.qqDesc') }}</span>
              </li>
            </ul>
          </section>
        </aside>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { authStore } from '../../stores/authStore'
import { fetchSupportIdentity, sendSupportRequest, type SupportFailure } from '../../lib/supportApi'
import { takeSupportLaunch } from '../../lib/supportLaunch'
import { CONTACT_EMAIL, ISSUE_URL, QQ_GROUP_URL } from '../../lib/feedbackLinks'
import {
  CAMPUS_MAIL_URL,
  MESSAGE_MAX,
  MESSAGE_MIN,
  SUBJECT_MAX,
  SUPPORT_CATEGORIES,
  charLength,
  cleanMessage,
  oneLine,
  type SupportCategory,
  type SupportClientInfo,
  type SupportIdentity,
  type SupportProduct,
} from '../../../../shared/support'

defineOptions({ name: 'SupportPage' })

type PageState =
  | 'loading'
  | 'ready'
  | 'sent'
  /** No token: the browser is not signed in and no desktop token came. */
  | 'signedOut'
  /** The desktop app's token was refused. */
  | 'expired'
  /** Yanhekt could not be reached to check the token. */
  | 'unreachable'
  /** This deployment has no mail service. */
  | 'unavailable'
  /** The account's badge cannot make a reply address. */
  | 'unsupported'

const BLOCKED_STATES = ['signedOut', 'expired', 'unreachable', 'unavailable', 'unsupported'] as const
type BlockedState = (typeof BLOCKED_STATES)[number]

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

/** The desktop link's fields; its token is used here and nowhere else. */
const launch = takeSupportLaunch()
const fromDesktop = launch.token !== null

const state = ref<PageState>('loading')
const identity = ref<SupportIdentity | null>(null)
/** The token this page sends with: the desktop's one-off token, or the browser's own sign-in. */
let token: string | null = null

const productOptions: { id: SupportProduct }[] = [{ id: 'web' }, { id: 'desktop' }]
const product = ref<SupportProduct>(launch.product ?? 'web')
const category = ref<SupportCategory>('bug')
const subject = ref('')
const message = ref('')
const sending = ref(false)
const sendError = ref('')
const reference = ref('')

const blocked = computed<BlockedState | null>(() =>
  (BLOCKED_STATES as readonly string[]).includes(state.value) ? (state.value as BlockedState) : null,
)

const subjectLength = computed(() => charLength(oneLine(subject.value)))
const messageLength = computed(() => charLength(cleanMessage(message.value)))

const subjectOk = computed(() => subjectLength.value > 0 && subjectLength.value <= SUBJECT_MAX)
const messageOk = computed(() => messageLength.value >= MESSAGE_MIN && messageLength.value <= MESSAGE_MAX)
const canSend = computed(() => state.value === 'ready' && subjectOk.value && messageOk.value && !sending.value)

const sendHint = computed(() => {
  if (!subjectOk.value && subjectLength.value === 0) return t('support.hints.subject')
  if (messageLength.value < MESSAGE_MIN) return t('support.hints.messageShort', { min: MESSAGE_MIN })
  if (messageLength.value > MESSAGE_MAX || subjectLength.value > SUBJECT_MAX) return t('support.hints.tooLong')
  return t('support.hints.ready')
})

/** What the message says about the app, as the email will. */
const client = computed<SupportClientInfo>(() => {
  const info: SupportClientInfo = {}
  if (product.value === 'desktop') Object.assign(info, launch.client)
  else if (navigator.userAgent) info.browser = navigator.userAgent.slice(0, 400)
  const locale = navigator.language
  if (locale) info.locale = locale
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (timeZone) info.timeZone = timeZone
  return info
})

const OS_LABEL: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }

const appSummary = computed(() => {
  if (product.value === 'web') return 'AutoSlides Web'
  const c = launch.client
  if (!c.version) return `AutoSlides Desktop · ${t('support.included.versionMissing')}`
  return [
    `AutoSlides Desktop ${c.version}`,
    c.os ? (OS_LABEL[c.os] ?? c.os) : null,
    c.arch ?? null,
    c.electron ? `Electron ${c.electron}` : null,
  ].filter(Boolean).join(' · ')
})

const initial = computed(() => {
  const source = identity.value?.name || identity.value?.badge || '?'
  return [...source][0]?.toUpperCase() ?? '?'
})

const mailtoHref = computed(() => `mailto:${CONTACT_EMAIL}`)

/** Blocked state for a refused account check. */
function blockedFor(error: SupportFailure): BlockedState {
  switch (error) {
    case 'bad-token':
      return fromDesktop ? 'expired' : 'signedOut'
    case 'unavailable':
      return 'unavailable'
    case 'unsupported-account':
      return 'unsupported'
    default:
      return 'unreachable'
  }
}

async function start(): Promise<void> {
  state.value = 'loading'
  sendError.value = ''
  if (launch.token) {
    token = launch.token
  } else {
    await authStore.ensureStoredSession()
    token = authStore.isLoggedIn.value ? authStore.token.value : null
  }
  if (!token) {
    state.value = 'signedOut'
    return
  }
  const result = await fetchSupportIdentity(token)
  if (!result.ok) {
    state.value = blockedFor(result.error)
    return
  }
  identity.value = result.value
  state.value = 'ready'
}

async function submit(): Promise<void> {
  if (!canSend.value || !token) return
  sending.value = true
  sendError.value = ''
  const result = await sendSupportRequest(token, {
    product: product.value,
    category: category.value,
    subject: oneLine(subject.value),
    message: cleanMessage(message.value),
    client: client.value,
  })
  sending.value = false
  if (result.ok) {
    reference.value = result.value.reference
    state.value = 'sent'
    return
  }
  switch (result.error) {
    case 'bad-token':
    case 'unavailable':
    case 'unsupported-account':
      // Keep what they wrote in the fields: a sign-in or an email may still send it.
      state.value = blockedFor(result.error)
      return
    case 'rate-limited':
      sendError.value = t('support.errors.rateLimited')
      return
    case 'network':
      sendError.value = t('support.errors.network')
      return
    case 'upstream-unavailable':
      sendError.value = t('support.errors.upstream')
      return
    case 'bad-request':
      sendError.value = t('support.errors.badRequest')
      return
    default:
      sendError.value = t('support.errors.sendFailed', { email: CONTACT_EMAIL })
  }
}

function writeAnother(): void {
  subject.value = ''
  message.value = ''
  reference.value = ''
  sendError.value = ''
  state.value = 'ready'
}

function goSignIn(): void {
  // The desktop link's other fields ride along; its token is already gone.
  void router.push({ name: 'login', query: { redirect: route.fullPath } })
}

// An error answers the attempt that made it: editing clears it.
watch([subject, message, product, category], () => {
  if (sendError.value && !sending.value) sendError.value = ''
})

/** Unsent words are not lost to a stray close or reload without a prompt. */
function onBeforeUnload(event: BeforeUnloadEvent): void {
  if (state.value === 'sent' || sending.value) return
  if (!subject.value.trim() && !message.value.trim()) return
  event.preventDefault()
}

onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload)
  void start()
})
onUnmounted(() => window.removeEventListener('beforeunload', onBeforeUnload))
</script>

<style scoped>
.support-page {
  height: 100vh;
  height: 100dvh;
  overflow-y: auto;
  background-color: var(--bg-page);
  color: var(--text-primary);
}

.topbar {
  position: sticky;
  top: 0;
  z-index: var(--z-sticky);
  display: flex;
  align-items: center;
  height: var(--header-height);
  padding: 0 1.5rem;
  background-color: var(--bg-page);
  border-bottom: 1px solid var(--border-color);
}

.brand {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  text-decoration: none;
  color: var(--text-primary);
}

.brand-text {
  font-size: 1.125rem;
  font-weight: 600;
  letter-spacing: -0.04em;
}

.page-body {
  max-width: 80rem;
  margin: 0 auto;
  padding: 3rem 2rem 5rem;
}

/* ---- Hero ---------------------------------------------------------------- */

.hero {
  max-width: 40rem;
  margin-bottom: 2.25rem;
}

.eyebrow {
  margin: 0 0 0.5rem;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--text-muted);
}

.page-title {
  margin: 0 0 0.625rem;
  font-size: 2rem;
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.15;
}

.page-lead {
  margin: 0;
  font-size: 1rem;
  line-height: 1.6;
  color: var(--text-secondary);
}

/* ---- Two columns: the form, and what goes with it -------------------------- */

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 22rem;
  gap: 2.5rem;
  align-items: start;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 2rem;
  padding: 2.25rem;
  border: 1px solid var(--border-color);
  border-radius: 1rem;
  background-color: var(--bg-surface);
  box-shadow: 0 1px 2px var(--shadow-sm);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
}

.field-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 1rem;
}

.field-title {
  padding: 0;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--text-primary);
}

/* A legend is not a flex item, so the field's gap skips it: space it itself. */
legend.field-title {
  margin-bottom: 0.75rem;
}

.field-hint {
  margin: 0;
  font-size: 0.8125rem;
  line-height: 1.5;
  color: var(--text-secondary);
}

.counter {
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
}

.counter.is-over {
  color: var(--danger);
}

.control {
  width: 100%;
  min-height: 2.875rem;
  padding: 0.625rem 0.875rem;
  font-size: 1rem;
  font-family: inherit;
}

.control--area {
  min-height: 22rem;
  padding: 0.875rem 1rem;
  line-height: 1.65;
  resize: vertical;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
}

/* Product: two large choices. */
.product-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.75rem;
}

.product-card {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 0.875rem;
  padding: 1.125rem 1.25rem;
  border: 1px solid var(--border-color);
  border-radius: 0.75rem;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s, box-shadow 0.15s;
}

.product-card:hover {
  border-color: var(--border-strong);
}

.product-card.is-selected {
  border-color: var(--text-primary);
  box-shadow: 0 0 0 1px var(--text-primary);
}

.product-card:has(:focus-visible) {
  box-shadow: 0 0 0 3px var(--focus-ring);
}

.product-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 0.625rem;
  background-color: var(--bg-elevated);
  color: var(--text-primary);
}

.product-text {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  min-width: 0;
  padding-right: 1.25rem;
}

.product-name {
  font-size: 0.9375rem;
  font-weight: 600;
}

.product-desc {
  font-size: 0.8125rem;
  line-height: 1.45;
  color: var(--text-secondary);
}

.product-tick {
  position: absolute;
  top: 0.75rem;
  right: 0.75rem;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 1.125rem;
  height: 1.125rem;
  border: 1px solid var(--border-strong);
  border-radius: 50%;
  color: transparent;
  transition: background-color 0.15s, border-color 0.15s;
}

.product-card.is-selected .product-tick {
  border-color: var(--text-primary);
  background-color: var(--text-primary);
  color: var(--bg-page-alt);
}

/* Category: chips. */
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.chip {
  display: inline-flex;
  align-items: center;
  min-height: 2.25rem;
  padding: 0 1rem;
  border: 1px solid var(--border-color);
  border-radius: 999px;
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--text-secondary);
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s, color 0.15s;
}

.chip:hover {
  border-color: var(--border-strong);
  color: var(--text-primary);
}

.chip.is-selected {
  border-color: var(--text-primary);
  background-color: var(--text-primary);
  color: var(--bg-page-alt);
}

.chip:has(:focus-visible) {
  box-shadow: 0 0 0 3px var(--focus-ring);
}

.form-error {
  margin: 0;
  padding: 0.75rem 0.875rem;
  border: 1px solid var(--danger-border);
  border-radius: 0.625rem;
  background-color: var(--danger-bg);
  font-size: 0.875rem;
  line-height: 1.5;
  color: var(--danger);
}

.form-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem 1rem;
  padding-top: 1.25rem;
  border-top: 1px solid var(--border-color);
}

.form-actions-hint {
  font-size: 0.8125rem;
  color: var(--text-secondary);
}

/* ---- Aside ---------------------------------------------------------------- */

.aside {
  position: sticky;
  top: calc(var(--header-height) + 1.5rem);
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.card {
  padding: 1.125rem 1.25rem;
  border: 1px solid var(--border-color);
  border-radius: 0.875rem;
  background-color: var(--bg-surface);
}

.card-title {
  margin: 0 0 0.75rem;
  font-size: 0.8125rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text-secondary);
}

.card-text {
  margin: 0.75rem 0 0;
  font-size: 0.8125rem;
  line-height: 1.6;
  color: var(--text-secondary);
}

.card-text strong {
  font-weight: 600;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.card-text a,
.links a {
  color: var(--link-color);
  text-decoration: none;
}

.card-text a:hover,
.links a:hover {
  text-decoration: underline;
}

.who {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.avatar {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 50%;
  background-color: var(--text-primary);
  color: var(--bg-page-alt);
  font-size: 1rem;
  font-weight: 600;
}

.who-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.who-name {
  font-size: 0.9375rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.who-badge {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.8125rem;
  color: var(--text-secondary);
}

.pill {
  display: inline-block;
  margin: 0.75rem 0 0;
  padding: 0.125rem 0.5rem;
  border: 1px solid var(--border-color);
  border-radius: 999px;
  font-size: 0.75rem;
  color: var(--text-secondary);
}

.kv {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 0.375rem 0.875rem;
  margin: 0.75rem 0 0;
  font-size: 0.8125rem;
}

.kv dt {
  color: var(--text-muted);
}

.kv dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.kv-wrap {
  font-size: 0.75rem;
  line-height: 1.5;
  color: var(--text-secondary);
}

.links {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.links li {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  font-size: 0.875rem;
}

.links span {
  font-size: 0.8125rem;
  line-height: 1.45;
  color: var(--text-secondary);
}

/* ---- Whole-page states ------------------------------------------------------ */

.state-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  max-width: 34rem;
  margin: 0 auto;
  padding: 2.5rem 2rem;
  border: 1px solid var(--border-color);
  border-radius: 1rem;
  background-color: var(--bg-surface);
  text-align: center;
}

.state-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 3.25rem;
  height: 3.25rem;
  margin-bottom: 1rem;
  border-radius: 50%;
  background-color: var(--bg-elevated);
  color: var(--text-primary);
}

.state-icon--done {
  background-color: var(--success-bg);
  color: var(--success);
}

.state-title {
  margin: 0 0 0.5rem;
  font-size: 1.25rem;
  font-weight: 600;
}

.state-text {
  margin: 0;
  max-width: 28rem;
  font-size: 0.9375rem;
  line-height: 1.6;
  color: var(--text-secondary);
  text-wrap: balance;
}

.state-card > .spinner + .state-text {
  margin-top: 1rem;
}

.state-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.75rem;
  margin-top: 1.5rem;
}

.state-actions a.btn {
  text-decoration: none;
}

.reference {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  margin: 1.25rem 0 0;
  padding: 0.375rem 0.75rem;
  border: 1px dashed var(--border-strong);
  border-radius: 0.5rem;
  font-size: 0.8125rem;
}

.reference-label {
  color: var(--text-secondary);
}

.reference-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.selectable {
  user-select: text;
}

/* ---- Narrow screens ------------------------------------------------------- */

@media (max-width: 960px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .aside {
    position: static;
  }
}

@media (max-width: 560px) {
  .page-body {
    padding: 2rem 1rem 4rem;
  }

  .page-title {
    font-size: 1.625rem;
  }

  .form {
    padding: 1.25rem;
    border-radius: 0.875rem;
  }

  .control--area {
    min-height: 14rem;
  }

  .product-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
