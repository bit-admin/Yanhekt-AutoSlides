<template>
  <div ref="scroller" class="docs-page custom-scrollbar">
    <!-- Slim chrome, like the other standalone pages: the brand leads back
         to the web app, "Docs" to the catalogue. -->
    <header class="docs-topbar">
      <div class="docs-brand">
        <a class="docs-brand-home" href="/">
          <svg width="30" height="22" viewBox="0 0 30 22" fill="none" aria-hidden="true">
            <rect width="30" height="22" rx="5" fill="#FF0000" />
            <polygon points="12,6 20,11 12,16" fill="white" />
            <line x1="6" y1="18" x2="24" y2="18" stroke="white" stroke-width="1.5" stroke-linecap="round" />
          </svg>
          <span class="docs-brand-text">AutoSlides</span>
        </a>
        <RouterLink class="docs-brand-docs" :to="{ name: 'docs' }">{{ $t('docs.brand') }}</RouterLink>
      </div>

      <div class="docs-topbar-end">
        <div class="docs-lang" role="group" :aria-label="$t('docs.language')">
          <button
            v-for="opt in LANGS"
            :key="opt.value"
            type="button"
            class="docs-lang-option"
            :aria-pressed="locale === opt.value"
            @click="setLanguageMode(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
        <RouterLink class="docs-topbar-link" :to="{ name: 'apps' }">{{ $t('docs.linkApps') }}</RouterLink>
        <a class="docs-topbar-link docs-topbar-icon" :href="GITHUB_URL" target="_blank" rel="noopener noreferrer" aria-label="GitHub">
          <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path :d="GITHUB_PATH" />
          </svg>
        </a>
      </div>
    </header>

    <slot />

    <!-- GitHub Docs' footer, signed with the College IT Centre's crests
         (kept for old times' sake): the flat crest takes the place of the
         GitHub mark, and the full arms sit faintly in the corner. -->
    <footer class="docs-foot">
      <div class="docs-foot-top">
        <img class="docs-foot-mark" :src="crestFlat" alt="" width="815" height="615" loading="lazy" />
        <button type="button" class="docs-top-btn" @click="backToTop">
          <span>{{ $t('docs.backToTop') }}</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
        </button>
      </div>

      <div class="docs-foot-grid">
        <img class="docs-foot-seal" :src="crestFull" alt="" aria-hidden="true" width="986" height="692" loading="lazy" />
        <div class="docs-foot-cell">
          <h2 class="docs-foot-title">{{ $t('docs.helpTitle') }}</h2>
          <p class="docs-foot-text">{{ $t('docs.helpBody') }}</p>
          <a class="docs-foot-btn" :href="`${GITHUB_URL}/issues/new`" target="_blank" rel="noopener noreferrer">
            {{ $t('docs.helpAction') }}
          </a>
        </div>
        <div class="docs-foot-cell docs-foot-cell--links">
          <h2 class="docs-foot-kicker">{{ $t('docs.stillNeedHelp') }}</h2>
          <a :href="`${GITHUB_URL}/issues`" target="_blank" rel="noopener noreferrer">{{ $t('docs.linkIssues') }}</a>
          <RouterLink :to="{ name: 'apps' }">{{ $t('docs.linkApps') }}</RouterLink>
          <a href="/">{{ $t('docs.linkWeb') }}</a>
        </div>
      </div>

      <p class="docs-foot-legal">
        © {{ COPYRIGHT_YEAR }} bit-admin ·
        <RouterLink :to="{ name: 'terms' }">{{ $t('legal.terms') }}</RouterLink> ·
        <RouterLink :to="{ name: 'privacy' }">{{ $t('legal.privacy') }}</RouterLink>
      </p>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { setLanguageMode } from '../../stores/settingsStore'
import { COPYRIGHT_YEAR } from '../../legal/meta'
import { GITHUB_PATH } from '../apps/appsModel'
import crestFull from '../../assets/docs/crest-full.webp'
import crestFlat from '../../assets/docs/crest-flat.webp'

const { locale } = useI18n()

const GITHUB_URL = 'https://github.com/bit-admin/Yanhekt-AutoSlides'

const LANGS = [
  { value: 'en', label: 'English' },
  { value: 'zh', label: '中文' },
] as const

const scroller = ref<HTMLElement | null>(null)

const backToTop = () => scroller.value?.scrollTo({ top: 0, behavior: 'smooth' })

/** The page scrolls inside its own container; children scroll and spy through it. */
defineExpose({ scroller })
</script>

<style scoped>
.docs-page {
  height: 100vh;
  height: 100dvh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  background-color: var(--bg-page-alt);
  color: var(--text-primary);
}

.docs-page > :deep(main) {
  flex: 1 0 auto;
}

/* ---------- top bar ---------- */

.docs-topbar {
  position: sticky;
  top: 0;
  z-index: var(--z-sticky);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  height: var(--header-height);
  padding: 0 1.5rem;
  background-color: var(--bg-page-alt);
  border-bottom: 1px solid var(--text-primary);
}

.docs-brand {
  display: flex;
  align-items: center;
  height: 100%;
}

.docs-brand-home {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  color: var(--text-primary);
  text-decoration: none;
}

.docs-brand-text {
  font-size: 1.125rem;
  font-weight: 600;
  letter-spacing: -0.04em;
}

.docs-brand-docs {
  display: flex;
  align-items: center;
  height: 100%;
  margin-left: 0.75rem;
  padding-left: 0.75rem;
  border-left: 1px solid var(--border-color);
  color: var(--text-secondary);
  font-family: ui-serif, 'Iowan Old Style', Georgia, 'Times New Roman', serif;
  font-size: 1.125rem;
  text-decoration: none;
}

.docs-brand-docs:hover {
  color: var(--text-primary);
}

.docs-topbar-end {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.docs-lang {
  display: inline-flex;
  margin-right: 0.5rem;
  padding: 0.125rem;
  border: 1px solid var(--border-color);
  border-radius: 1rem;
}

.docs-lang-option {
  padding: 0.25rem 0.625rem;
  border: none;
  border-radius: 1rem;
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.75rem;
  cursor: pointer;
}

.docs-lang-option[aria-pressed='true'] {
  background-color: var(--bg-elevated);
  color: var(--text-primary);
  font-weight: 600;
}

.docs-topbar-link {
  display: inline-flex;
  align-items: center;
  padding: 0.4rem 0.75rem;
  border-radius: 1rem;
  color: var(--text-secondary);
  font-size: 0.8125rem;
  text-decoration: none;
  transition: background-color 0.15s, color 0.15s;
}

.docs-topbar-link:hover {
  background-color: var(--bg-hover);
  color: var(--text-primary);
}

.docs-topbar-icon {
  padding: 0.4rem;
}

/* ---------- footer ---------- */

.docs-foot {
  margin-top: 5rem;
  border-top: 1px solid var(--text-primary);
  background-color: var(--bg-page);
}

.docs-foot-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  /* Full width, on the cells' 2rem gutter: the mark lines up with the
     left cell's text, the button with the right edge. */
  padding: 1rem 2rem;
}

.docs-foot-mark {
  display: block;
  height: 2.75rem;
  width: auto;
}

.docs-top-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--border-input);
  border-radius: 0.5rem;
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
}

.docs-top-btn:hover {
  background-color: var(--bg-hover);
}

.docs-foot-grid {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
  overflow: hidden;
  border-top: 1px solid var(--border-color);
  border-bottom: 1px solid var(--border-color);
}

/* The full arms, debossed: grey, nearly invisible, cut off by the corner. */
.docs-foot-seal {
  position: absolute;
  right: -2.5rem;
  bottom: -3.5rem;
  width: 18rem;
  height: auto;
  opacity: 0.07;
  filter: grayscale(1);
  pointer-events: none;
  user-select: none;
}

html[data-theme='dark'] .docs-foot-seal {
  opacity: 0.06;
  filter: grayscale(1) invert(1);
}

.docs-foot-cell {
  position: relative;
  padding: 1.75rem 2rem;
}

.docs-foot-cell + .docs-foot-cell {
  border-left: 1px solid var(--border-color);
}

.docs-foot-title {
  margin: 0 0 0.75rem;
  font-size: 1rem;
  font-weight: 600;
}

.docs-foot-text {
  margin: 0 0 1rem;
  max-width: 52ch;
  color: var(--text-secondary);
  font-size: 0.875rem;
  line-height: 1.6;
}

.docs-foot-btn {
  display: inline-flex;
  padding: 0.45rem 0.875rem;
  border: 1px solid var(--border-input);
  border-radius: 0.5rem;
  background-color: var(--bg-surface);
  color: var(--text-primary);
  font-size: 0.8125rem;
  font-weight: 500;
  text-decoration: none;
}

.docs-foot-btn:hover {
  background-color: var(--bg-hover);
}

.docs-foot-cell--links {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.docs-foot-kicker {
  margin: 0 0 0.5rem;
  color: var(--text-secondary);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.75rem;
  font-weight: 500;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.docs-foot-cell--links a,
.docs-foot-legal a {
  color: var(--accent-deep);
  font-size: 0.875rem;
  text-decoration: none;
}

.docs-foot-cell--links a:hover,
.docs-foot-legal a:hover {
  text-decoration: underline;
}

.docs-foot-legal {
  margin: 0;
  padding: 1rem 2rem 1.5rem;
  color: var(--text-muted);
  font-size: 0.75rem;
  text-align: center;
}

.docs-foot-legal a {
  font-size: 0.75rem;
}

@media (max-width: 760px) {
  .docs-topbar {
    padding: 0 1rem;
  }

  .docs-topbar-link:not(.docs-topbar-icon) {
    display: none;
  }

  .docs-foot {
    margin-top: 3.5rem;
  }

  .docs-foot-top,
  .docs-foot-cell {
    padding-left: 1.25rem;
    padding-right: 1.25rem;
  }

  .docs-foot-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .docs-foot-cell + .docs-foot-cell {
    border-left: none;
    border-top: 1px solid var(--border-color);
  }
}
</style>
