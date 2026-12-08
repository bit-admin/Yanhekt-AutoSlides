<template>
  <article class="dev-doc">
    <header class="doc-head">
      <p class="doc-kicker">{{ $t('docs.devTitle') }}<template v-if="entry"> · {{ group }}</template></p>
      <h1 class="doc-title">{{ title || entry?.title || page }}</h1>
      <p v-if="entry?.summary" class="doc-lead">{{ entry.summary }}</p>
      <p class="doc-meta">
        {{ $t('docs.devSource', { path }) }}
        <a class="dev-doc-source" :href="urls.blob" target="_blank" rel="noopener noreferrer">{{ $t('apps.viewOnGitHub') }}</a>
      </p>
    </header>

    <div v-if="status === 'loading'" class="dev-doc-state">
      <span class="spinner" aria-hidden="true" />
      <span>{{ $t('apps.loading') }}</span>
    </div>
    <div v-else-if="status === 'error'" class="dev-doc-state dev-doc-state--error">
      <p>{{ $t('docs.devError') }}</p>
      <div class="dev-doc-actions">
        <button type="button" class="dev-doc-btn" @click="load">{{ $t('apps.retry') }}</button>
        <a class="dev-doc-btn" :href="urls.blob" target="_blank" rel="noopener noreferrer">{{ $t('apps.viewOnGitHub') }}</a>
      </div>
    </div>
    <!-- GitHub's own render, sanitised server-side, reshaped by shapeDoc. -->
    <div v-else class="doc-prose" lang="en" @click="onProseClick" v-html="html" />
  </article>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { DEV_REPO, devPagePath, loadDevDoc, type DocHeading } from '../../lib/githubDoc'
import { repoFileUrls } from '../../lib/github'
import { useDevDocs } from './useDevDocs'
import './docProse.css'

const props = defineProps<{ page: string }>()
const emit = defineEmits<{ headings: [DocHeading[]]; jump: [string] }>()

const router = useRouter()
const { groups } = useDevDocs()

const path = computed(() => devPagePath(props.page))
const urls = computed(() => repoFileUrls(DEV_REPO, path.value))

/** Its row in docs/README.md, for the summary and group; absent until the index loads. */
const found = computed(() => {
  for (const g of groups.value) {
    const e = g.entries.find((x) => x.page === props.page)
    if (e) return { group: g.title, entry: e }
  }
  return null
})
const entry = computed(() => found.value?.entry ?? null)
const group = computed(() => found.value?.group ?? '')

const status = ref<'loading' | 'ready' | 'error'>('loading')
const html = ref('')
const title = ref('')

let generation = 0

async function load(): Promise<void> {
  const mine = ++generation
  status.value = 'loading'
  title.value = ''
  emit('headings', [])
  try {
    const doc = await loadDevDoc(props.page)
    if (mine !== generation) return
    html.value = doc.html
    title.value = doc.title
    status.value = 'ready'
    emit('headings', doc.headings)
  } catch {
    if (mine === generation) status.value = 'error'
  }
}

watch(() => props.page, load, { immediate: true })

/** Hash links scroll the page's own container; /docs links stay in the app. */
function onProseClick(event: MouseEvent): void {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return
  const link = (event.target as HTMLElement).closest('a')
  const href = link?.getAttribute('href')
  if (!href) return
  if (href.startsWith('#') && href.length > 1) {
    event.preventDefault()
    let id = href.slice(1)
    try {
      id = decodeURIComponent(id)
    } catch {
      /* keep it as written */
    }
    emit('jump', id)
  } else if (href === '/docs' || href.startsWith('/docs/') || href.startsWith('/docs#')) {
    event.preventDefault()
    router.push(href)
  }
}
</script>

<style scoped>
.dev-doc-source {
  margin-left: 0.5rem;
  color: var(--accent-deep);
  text-decoration: none;
}

.dev-doc-source:hover {
  text-decoration: underline;
}

.dev-doc-state {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  padding: 4rem 0;
  color: var(--text-muted);
  font-size: 0.875rem;
}

.dev-doc-state--error {
  flex-direction: column;
  color: var(--text-secondary);
}

.dev-doc-state--error p {
  margin: 0;
}

.dev-doc-actions {
  display: flex;
  gap: 0.5rem;
}

.dev-doc-btn {
  display: inline-flex;
  align-items: center;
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

.dev-doc-btn:hover {
  background-color: var(--bg-hover);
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
