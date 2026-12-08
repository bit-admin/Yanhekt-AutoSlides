<template>
  <article class="readme-doc">
    <header class="doc-head">
      <p class="doc-kicker">{{ sectionTitle }}</p>
      <h1 class="doc-title">{{ pick(doc.title, locale) }}</h1>
      <p class="doc-lead">{{ pick(doc.summary, locale) }}</p>
      <div class="readme-actions">
        <RouterLink class="readme-action readme-action--primary" :to="{ name: 'apps' }">
          {{ $t('apps.download') }}
        </RouterLink>
        <a class="readme-action" :href="repoUrl" target="_blank" rel="noopener noreferrer">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path :d="GITHUB_PATH" />
          </svg>
          {{ $t('apps.viewOnGitHub') }}
        </a>
      </div>
      <p class="doc-meta">{{ $t('docs.readmeSource', { repo: doc.repo }) }}</p>
    </header>

    <div v-if="status === 'loading'" class="readme-state">
      <span class="spinner" aria-hidden="true" />
      <span>{{ $t('apps.loading') }}</span>
    </div>
    <div v-else-if="status === 'error'" class="readme-state readme-state--error">
      <p>{{ $t('docs.readmeError') }}</p>
      <div class="readme-state-actions">
        <button type="button" class="readme-action" @click="load">{{ $t('apps.retry') }}</button>
        <a class="readme-action" :href="repoUrl" target="_blank" rel="noopener noreferrer">{{ $t('apps.viewOnGitHub') }}</a>
      </div>
    </div>
    <!-- GitHub's own render, sanitised server-side, reshaped by shapeDoc. -->
    <div v-else class="doc-prose" @click="onProseClick" v-html="html" />
  </article>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { pick, type ReadmeDoc } from '../../docs'
import { loadReadme, type DocHeading } from '../../lib/githubDoc'
import { GITHUB_PATH } from '../apps/appsModel'
import './docProse.css'

const props = defineProps<{ doc: ReadmeDoc; sectionTitle: string }>()
const emit = defineEmits<{ headings: [DocHeading[]]; jump: [string] }>()

const { locale } = useI18n()

const repoUrl = computed(() => `https://github.com/${props.doc.owner}/${props.doc.repo}`)

const status = ref<'loading' | 'ready' | 'error'>('loading')
const html = ref('')

let generation = 0

async function load(): Promise<void> {
  const mine = ++generation
  status.value = 'loading'
  emit('headings', [])
  try {
    const body = await loadReadme({ owner: props.doc.owner, repo: props.doc.repo })
    if (mine !== generation) return
    html.value = body.html
    status.value = 'ready'
    emit('headings', body.headings)
  } catch {
    if (mine === generation) status.value = 'error'
  }
}

watch(() => props.doc.slug, load, { immediate: true })

/** In-README links (`#-快速开始`) scroll the page's own container. */
function onProseClick(event: MouseEvent): void {
  const link = (event.target as HTMLElement).closest('a')
  const href = link?.getAttribute('href')
  if (!href?.startsWith('#') || href.length < 2) return
  event.preventDefault()
  let id = href.slice(1)
  try {
    id = decodeURIComponent(id)
  } catch {
    /* keep it as written */
  }
  emit('jump', id)
}
</script>

<style scoped>
.readme-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 1.25rem;
}

.readme-action {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.45rem 0.9rem;
  border: 1px solid var(--border-input);
  border-radius: 0.5rem;
  background-color: var(--bg-surface);
  color: var(--text-primary);
  font-size: 0.8125rem;
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
}

.readme-action:hover {
  background-color: var(--bg-hover);
}

.readme-action--primary {
  border-color: var(--text-primary);
  background-color: var(--text-primary);
  color: var(--bg-page-alt);
}

.readme-action--primary:hover {
  background-color: var(--neutral-strong);
  border-color: var(--neutral-strong);
}

.readme-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 4rem 0;
  color: var(--text-muted);
  font-size: 0.875rem;
}

.readme-state--error {
  flex-direction: column;
  color: var(--text-secondary);
}

.readme-state--error p {
  margin: 0;
}

.readme-state-actions {
  display: flex;
  gap: 0.5rem;
}

.spinner {
  width: 0.875rem;
  height: 0.875rem;
  border: 2px solid var(--border-strong);
  border-top-color: var(--text-secondary);
  border-radius: 50%;
  animation: spin 0.7s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
