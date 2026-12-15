<template>
  <div class="connection-page custom-scrollbar">
    <!-- Slim chrome: this page opens in its own tab, so the only navigation
         it owes the reader is a way back into the web app. -->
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
      <h1 class="page-title">{{ $t('connection.title') }}</h1>
      <p class="page-lead">{{ $t('connection.lead') }}</p>

      <p v-if="state === 'loading'" class="hint">{{ $t('connection.checking') }}</p>
      <p v-else-if="state === 'failed'" class="hint">{{ $t('connection.traceFailed') }}</p>

      <template v-else>
        <p class="summary">
          {{ $t('connection.summary.you', { country: countryLabel, city: edgeLabel }) }}
          {{ workerSentence }}
        </p>

        <section class="card">
          <h2 class="card-title">Cloudflare</h2>
          <p class="hint">{{ $t('connection.cloudflareHint') }}</p>
          <dl class="kv">
            <dt>{{ $t('connection.rows.you') }}</dt>
            <dd>{{ loc ? `${countryLabel} (${loc})` : $t('connection.unknown') }}</dd>
            <dt>{{ $t('connection.rows.edge') }}</dt>
            <dd>{{ colo ? `${edgeCity} (${colo})` : $t('connection.unknown') }}</dd>
            <dt>{{ $t('connection.rows.worker') }}</dt>
            <dd>
              <template v-if="worker.kind === 'unavailable'">{{ $t('connection.unavailable') }}</template>
              <template v-else-if="worker.kind === 'sameAsEdge'">{{ $t('connection.sameAsEdge') }}</template>
              <template v-else-if="worker.kind === 'edge'">
                {{ worker.label }} <span class="pill">{{ $t('connection.notPinned') }}</span>
              </template>
              <template v-else-if="worker.kind === 'pinnedRegion'">
                <code>{{ worker.region }}</code> <span class="pill">{{ $t('connection.pinned') }}</span>
              </template>
              <template v-else>
                {{ worker.label }} <code>{{ worker.region }}</code> <span class="pill">{{ $t('connection.pinned') }}</span>
              </template>
            </dd>
            <dt>{{ $t('connection.rows.ip') }}</dt>
            <dd class="mono">{{ trace.ip || '—' }}</dd>
            <template v-if="protocol">
              <dt>{{ $t('connection.rows.protocol') }}</dt>
              <dd>{{ protocol }}</dd>
            </template>
          </dl>
          <p class="hint">
            <template v-if="placement">
              {{ $t(placement.origin.address ? 'connection.origin' : 'connection.originNoAddress', {
                host: placement.origin.host,
                address: placement.origin.address,
              }) }}
            </template>
            {{ $t(`connection.${pinNote.key}`, pinNote.params ?? {}) }}
          </p>
          <div class="verdict" :class="`verdict--${verdict.tone}`">
            {{ $t(`connection.${verdict.key}`, verdict.params ?? {}) }}
          </div>
          <details class="raw">
            <summary>{{ $t('connection.rawTrace') }}</summary>
            <pre>{{ rawTrace }}</pre>
          </details>
        </section>

        <section class="card">
          <h2 class="card-title">{{ $t('connection.access.title') }}</h2>
          <i18n-t keypath="connection.access.allowlist" tag="p" class="hint">
            <template #email>
              <a :href="`mailto:${SUPPORT_EMAIL}`">{{ SUPPORT_EMAIL }}</a>
            </template>
          </i18n-t>
          <p class="hint">{{ $t('connection.access.notConfirmed') }}</p>
        </section>

        <details class="explain">
          <summary>{{ $t('connection.explain.title') }}</summary>
          <div class="explain-body">
            <p>{{ $t('connection.explain.noMainland') }}</p>
            <p>{{ $t('connection.explain.carrier') }}</p>
            <p>{{ $t('connection.explain.pinning', { closest: closestCity }) }}</p>
            <p>{{ $t('connection.explain.route') }}</p>
            <p>{{ $t('connection.explain.players') }}</p>
          </div>
        </details>

        <section class="card">
          <h2 class="card-title">{{ rdap?.rir ?? 'APNIC' }}</h2>
          <p class="hint">
            {{ $t('connection.rdap.hint') }}
            <a v-if="trace.ip" :href="`https://browserleaks.com/ip/${encodeURIComponent(trace.ip)}`" target="_blank" rel="noopener noreferrer">
              {{ $t('connection.rdap.browserLeaks') }} ↗
            </a>
          </p>
          <p v-if="rdapState === 'loading'" class="hint">{{ $t('connection.rdap.loading') }}</p>
          <p v-else-if="rdapState === 'failed' || !rdap" class="hint">{{ $t('connection.rdap.failed') }}</p>
          <template v-else>
            <dl v-if="rdap.rows.length" class="kv">
              <template v-for="row in rdap.rows" :key="row.label">
                <dt>{{ $t(`connection.rdap.${row.label}`) }}</dt>
                <dd :class="{ mono: row.code }">
                  <span v-for="(value, i) in row.values" :key="i" class="line">
                    <a v-if="value.href" :href="value.href">{{ value.text }}</a>
                    <template v-else>{{ value.text }}</template>
                  </span>
                </dd>
              </template>
            </dl>
            <p v-else class="hint">{{ $t('connection.rdap.empty') }}</p>
            <template v-if="rdap.contacts.length">
              <h3 class="sub-title">{{ $t('connection.rdap.contacts') }}</h3>
              <ul class="contacts">
                <li v-for="(contact, ci) in rdap.contacts" :key="ci" class="contact">
                  <dl class="kv">
                    <template v-for="(row, ri) in contact" :key="ri">
                      <dt>{{ $t(`connection.rdap.${row.label}`) }}</dt>
                      <dd :class="{ mono: row.code }">
                        <span v-for="(value, i) in row.values" :key="i" class="line">
                          <a v-if="value.href" :href="value.href">{{ value.text }}</a>
                          <template v-else>{{ value.text }}</template>
                        </span>
                      </dd>
                    </template>
                  </dl>
                </li>
              </ul>
            </template>
            <details class="raw">
              <summary>{{ $t('connection.rdap.raw', { rir: rdap.rir }) }}</summary>
              <pre>{{ rdap.raw }}</pre>
            </details>
          </template>
        </section>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
/**
 * Connection: how this browser reaches the site, and the path a recording
 * takes from Beijing back to it. Everything here is read without a Worker
 * request: `/cdn-cgi/trace` is answered by Cloudflare's edge, the Worker's
 * placement is compiled in at build time, and the registry record comes
 * straight from APNIC.
 */
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  closestCityOf,
  coloCity,
  normalizePlacement,
  parseTrace,
  pathVerdict,
  placementNote,
  pinCityOf,
  prettyHttp,
  workerRow,
} from '../lib/connection/connectionReport'
import { buildPlacement } from '../lib/connection/buildPlacement'
import { loadRdap, readRdap, type RdapRecord } from '../lib/connection/rdap'

defineOptions({ name: 'ConnectionPage' })

const SUPPORT_EMAIL = 'support@yanhekt.org'

const { t, locale } = useI18n()

const state = ref<'loading' | 'ready' | 'failed'>('loading')
const rawTrace = ref('')
const trace = ref<Record<string, string>>({})
const rdapState = ref<'loading' | 'ready' | 'failed'>('loading')
const rdapJson = ref<Record<string, unknown> | null>(null)

const placement = normalizePlacement(buildPlacement())

const colo = computed(() => (trace.value.colo || '').toUpperCase())
const loc = computed(() => (trace.value.loc || '').toUpperCase())

function countryName(code: string): string {
  if (!code) return ''
  try {
    return new Intl.DisplayNames([locale.value], { type: 'region' }).of(code) || code
  } catch {
    return code
  }
}

const countryLabel = computed(() => (loc.value ? countryName(loc.value) : t('connection.unknownCountry')))
const edgeCity = computed(() => coloCity(colo.value))
const edgeLabel = computed(() =>
  colo.value ? `${edgeCity.value} (${colo.value})` : t('connection.unknownCity'),
)
const closestCity = computed(() => closestCityOf(placement))
const worker = computed(() => workerRow(placement, colo.value))
const pinNote = computed(() => placementNote(placement))
const verdict = computed(() =>
  pathVerdict(loc.value, colo.value, placement, { country: countryLabel.value, host: window.location.hostname }),
)

const workerSentence = computed(() => {
  const pin = pinCityOf(placement)
  if (pin && placement?.colo) return t('connection.summary.worker', { city: `${pin} (${placement.colo})` })
  if (placement && !placement.pinned) return t('connection.summary.unpinned')
  return t('connection.summary.unknownWorker')
})

const protocol = computed(() => {
  const http = prettyHttp(trace.value.http)
  const tls = trace.value.tls || ''
  return [http, tls].filter(Boolean).join(' · ')
})

const ROLE_KEYS: Record<string, string> = {
  abuse: 'roleAbuse',
  administrative: 'roleAdministrative',
  technical: 'roleTechnical',
  registrant: 'roleRegistrant',
  billing: 'roleBilling',
  noc: 'roleNoc',
}

const rdap = computed<RdapRecord | null>(() =>
  rdapJson.value
    ? readRdap(rdapJson.value, locale.value, (role) => t(`connection.rdap.${ROLE_KEYS[role]}`), countryName)
    : null,
)

onMounted(async () => {
  try {
    const res = await fetch('/cdn-cgi/trace', { cache: 'no-store' })
    if (!res.ok) throw new Error(`trace ${res.status}`)
    const raw = await res.text()
    rawTrace.value = raw.trim()
    trace.value = parseTrace(raw)
  } catch {
    state.value = 'failed'
    return
  }
  state.value = 'ready'
  const json = await loadRdap(trace.value.ip || '')
  rdapJson.value = json
  rdapState.value = json ? 'ready' : 'failed'
})
</script>

<style scoped>
.connection-page {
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
  max-width: 47rem;
  margin: 0 auto;
  padding: 2.5rem 1.25rem 4rem;
}

.page-title {
  margin: 0 0 0.25rem;
  font-size: 1.5rem;
  font-weight: 600;
}

.page-lead {
  margin: 0 0 1.75rem;
  color: var(--text-secondary);
}

.summary {
  margin: 0 0 1.25rem;
  line-height: 1.6;
}

.card {
  margin: 0 0 1.25rem;
  padding: 1rem 1.25rem;
  border: 1px solid var(--border-color);
  border-radius: 0.75rem;
  background-color: var(--bg-card);
}

.card-title {
  margin: 0 0 0.25rem;
  font-size: 1rem;
  font-weight: 600;
}

.sub-title {
  margin: 1rem 0 0.5rem;
  font-size: 0.875rem;
  font-weight: 600;
}

.hint {
  margin: 0.5rem 0;
  font-size: 0.875rem;
  line-height: 1.55;
  color: var(--text-secondary);
}

.hint a,
.kv a {
  color: var(--link-color);
}

.kv {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.35rem 1.25rem;
  margin: 0.75rem 0;
  font-size: 0.875rem;
}

.kv dt {
  color: var(--text-secondary);
}

.kv dd {
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
}

.line {
  display: block;
}

.mono,
code,
pre {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

code {
  font-size: 0.8125rem;
}

.pill {
  display: inline-block;
  margin-left: 0.25rem;
  padding: 0 0.5rem;
  border: 1px solid var(--border-color);
  border-radius: 999px;
  font-size: 0.75rem;
  color: var(--text-secondary);
}

.verdict {
  margin: 0.75rem 0;
  padding: 0.625rem 0.875rem;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  line-height: 1.55;
}

.verdict--ok {
  background-color: var(--success-bg);
  border: 1px solid var(--success-border);
}

.verdict--warn {
  background-color: var(--warning-bg);
  border: 1px solid var(--warning-border);
}

.verdict--muted {
  background-color: var(--bg-subtle);
  border: 1px solid var(--border-color);
}

.raw,
.explain {
  margin-top: 0.75rem;
  font-size: 0.875rem;
}

.raw summary,
.explain summary {
  cursor: pointer;
  color: var(--text-secondary);
}

.raw pre {
  max-height: 20rem;
  overflow: auto;
  margin: 0.5rem 0 0;
  padding: 0.75rem;
  border-radius: 0.5rem;
  background-color: var(--bg-subtle);
  font-size: 0.75rem;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.explain {
  margin: 0 0 1.25rem;
}

.explain-body p {
  margin: 0.5rem 0;
  line-height: 1.6;
  color: var(--text-secondary);
}

.contacts {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.5rem;
}

.contact {
  padding: 0.25rem 0.875rem;
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
}

@media (max-width: 560px) {
  .kv {
    grid-template-columns: 1fr;
    gap: 0.1rem;
  }

  .kv dd {
    margin-bottom: 0.4rem;
  }
}
</style>
