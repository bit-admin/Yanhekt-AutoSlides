<template>
  <div class="webvpn-page custom-scrollbar">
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
      <p v-if="state === 'opening'" class="opening" role="status">{{ $t('webvpn.opening') }}</p>

      <template v-else>
        <h1 class="page-title">{{ $t('webvpn.title') }}</h1>
        <p class="page-lead">{{ $t('webvpn.lead') }}</p>
        <p class="page-lead">{{ $t('webvpn.cause') }}</p>

        <section class="card">
          <h2 class="card-title">{{ $t('webvpn.desktop.title') }}</h2>
          <p class="hint">{{ $t('webvpn.desktop.body') }}</p>
          <p class="hint">
            <RouterLink :to="{ name: 'apps' }" target="_blank">{{ $t('webvpn.desktop.link') }}</RouterLink>
          </p>
        </section>

        <section class="card">
          <h2 class="card-title">{{ $t('webvpn.network.title') }}</h2>
          <p class="hint">{{ $t('webvpn.network.body') }}</p>
        </section>

        <details class="card advanced">
          <summary class="card-title">{{ $t('webvpn.advanced.title') }}</summary>
          <p class="hint">{{ $t('webvpn.advanced.body') }}</p>
          <pre>{{ PROXY_CONFIG }}</pre>
          <p class="hint">{{ $t('webvpn.advanced.order') }}</p>
          <p class="hint">{{ $t('webvpn.advanced.other') }}</p>
        </details>

        <div class="actions">
          <button class="btn btn--primary" type="button" :disabled="state === 'retrying'" @click="open('retrying')">
            {{ $t(state === 'retrying' ? 'webvpn.checking' : 'webvpn.retry') }}
          </button>
          <a v-if="address" class="btn anyway" :href="address">{{ $t('webvpn.openAnyway') }}</a>
        </div>
        <p class="hint">{{ $t('webvpn.restart') }}</p>
      </template>
    </main>
  </div>
</template>

<script setup lang="ts">
/**
 * `/vpn`, the short link to the WebVPN edition: goes there when this browser can
 * open WebVPN, and otherwise says what to do instead. It has to be a page of
 * the main site, since the edition itself is behind the address that fails.
 */
import { onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { canReachWebvpn, editionAddress } from '../lib/webvpn/reach'

defineOptions({ name: 'WebvpnPage' })

const route = useRoute()
const state = ref<'opening' | 'retrying' | 'failed'>('opening')
const address = ref('')
let left = false

// WebVPN's name is asked of public DNS only, the other school names of the campus
// servers too (the last entry answers off campus). The public servers are
// addresses: looking up their names takes plain DNS, which the campus network
// blocks to the usual ones.
const PROXY_CONFIG = `dns:
  nameserver-policy:
    "webvpn.bit.edu.cn":
      - https://223.5.5.5/dns-query
      - https://1.12.12.12/dns-query
    "+.bit.edu.cn":
      - 10.0.32.33
      - 10.0.32.32
      - https://223.5.5.5/dns-query

rules:
  - DOMAIN-SUFFIX,bit.edu.cn,DIRECT`

const open = async (as: 'opening' | 'retrying') => {
  state.value = as
  const reachable = await canReachWebvpn()
  if (left) return
  // replace: Back should not land here and be sent on again.
  if (reachable && address.value) window.location.replace(address.value)
  else state.value = 'failed'
}

onMounted(async () => {
  address.value = await editionAddress(window.location.origin, route.hash).catch(() => '')
  await open('opening')
})
onUnmounted(() => { left = true })
</script>

<style scoped>
.webvpn-page {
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
  max-width: 40rem;
  margin: 0 auto;
  padding: 2.5rem 1.25rem 4rem;
}

.opening {
  margin: 4rem 0;
  text-align: center;
  color: var(--text-secondary);
}

.page-title {
  margin: 0 0 0.75rem;
  font-size: 1.5rem;
  font-weight: 600;
}

.page-lead {
  margin: 0 0 0.75rem;
  line-height: 1.6;
  color: var(--text-secondary);
}

.card {
  margin: 1.25rem 0 0;
  padding: 1rem 1.25rem;
  border: 1px solid var(--border-color);
  border-radius: 0.75rem;
  background-color: var(--bg-card);
}

.card-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
}

.hint {
  margin: 0.5rem 0 0;
  font-size: 0.875rem;
  line-height: 1.6;
  color: var(--text-secondary);
}

.hint a {
  color: var(--link-color);
}

.advanced summary {
  cursor: pointer;
}

pre {
  margin: 0.75rem 0 0;
  padding: 0.75rem;
  overflow-x: auto;
  border-radius: 0.5rem;
  background-color: var(--bg-subtle);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.8125rem;
  line-height: 1.5;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 1.5rem;
}

.anyway {
  text-decoration: none;
}
</style>
