<template>
  <DocsLayout ref="layout">
    <main class="docs-article">
      <!-- Left: every doc, grouped as on the home page. -->
      <nav class="docs-nav" :aria-label="$t('docs.navLabel')">
        <RouterLink class="docs-nav-home" :to="{ name: 'docs' }">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
          {{ $t('docs.allDocs') }}
        </RouterLink>
        <div v-for="section in DOC_SECTIONS" :key="section.id" class="docs-nav-group">
          <p class="docs-nav-title">{{ pick(section.title, locale) }}</p>
          <RouterLink
            v-for="entry in section.entries"
            :key="entry.slug"
            class="docs-nav-link"
            :class="{ 'docs-nav-link--active': entry.slug === slug }"
            :aria-current="entry.slug === slug ? 'page' : undefined"
            :to="{ name: 'docs-article', params: { slug: entry.slug } }"
          >
            {{ pick(entry.title, locale) }}
          </RouterLink>
        </div>
        <div v-if="devGroups.length" class="docs-nav-group">
          <p class="docs-nav-title">{{ $t('docs.devTitle') }}</p>
          <template v-for="g in devGroups" :key="g.title">
            <p class="docs-nav-sub">{{ g.title }}</p>
            <template v-for="e in g.entries" :key="e.path">
              <RouterLink
                v-if="e.page"
                class="docs-nav-link"
                :class="{ 'docs-nav-link--active': e.page === page }"
                :aria-current="e.page === page ? 'page' : undefined"
                :to="`/docs/dev/${e.page}`"
              >
                {{ e.title }}
              </RouterLink>
              <a v-else class="docs-nav-link" :href="e.href" target="_blank" rel="noopener noreferrer">{{ e.title }} ↗</a>
            </template>
          </template>
        </div>
      </nav>

      <div class="docs-main">
        <DevDocArticle v-if="page !== undefined && isDevPageId(page)" :page="page" @headings="headings = $event" @jump="jumpTo" />
        <template v-else-if="doc && section">
          <GuideArticle
            v-if="doc.kind === 'guide'"
            :doc="doc"
            :section-title="pick(section.title, locale)"
            @headings="headings = $event"
          />
          <ReadmeArticle
            v-else
            :doc="doc"
            :section-title="pick(section.title, locale)"
            @headings="headings = $event"
            @jump="jumpTo"
          />
        </template>
        <div v-else class="docs-missing">
          <p>{{ $t('docs.notFound') }}</p>
          <RouterLink class="docs-missing-link" :to="{ name: 'docs' }">{{ $t('docs.allDocs') }}</RouterLink>
        </div>
      </div>

      <!-- Right: this article's headings, following the scroll. -->
      <aside v-if="headings.length" class="docs-toc">
        <p class="docs-toc-title">{{ $t('docs.onThisPage') }}</p>
        <a
          v-for="h in headings"
          :key="h.id"
          class="docs-toc-link"
          :class="{ 'docs-toc-link--active': h.id === activeId }"
          :href="`#${h.id}`"
          @click.prevent="jumpTo(h.id)"
        >
          {{ h.text }}
        </a>
      </aside>
    </main>
  </DocsLayout>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import DocsLayout from './DocsLayout.vue'
import GuideArticle from './GuideArticle.vue'
import ReadmeArticle from './ReadmeArticle.vue'
import DevDocArticle from './DevDocArticle.vue'
import { useDevDocs } from './useDevDocs'
import { isDevPageId } from '../../lib/githubDoc'
import { DOC_SECTIONS, docBySlug, pick, sectionOf } from '../../docs'

defineOptions({ name: 'DocsArticlePage' })

/** `slug` for a guide or User Guide (/docs/:slug); `page` for a Developer Docs page (/docs/dev/:page). */
const props = defineProps<{ slug?: string; page?: string }>()

const { locale, t } = useI18n()

const doc = computed(() => (props.slug ? docBySlug(props.slug) : undefined))
const section = computed(() => (props.slug ? sectionOf(props.slug) : undefined))

const { groups: devGroups } = useDevDocs()

/** A Developer Docs page's name from the index (the article's H1 arrives with it). */
const devTitle = computed(() => {
  if (!props.page) return ''
  for (const g of devGroups.value) {
    const e = g.entries.find((x) => x.page === props.page)
    if (e) return e.title
  }
  return props.page
})

const layout = ref<InstanceType<typeof DocsLayout> | null>(null)
const scroller = () => layout.value?.scroller ?? null

const headings = ref<{ id: string; text: string }[]>([])
const activeId = ref('')

/** The route has no titleKey: the tab names the article. Runs after the router's own title. */
watch(
  [doc, devTitle, locale],
  () => {
    const title = props.page ? devTitle.value : doc.value ? pick(doc.value.title, locale.value) : t('docs.pageTitle')
    document.title = `${title} - ${t('docs.heroTitle')}`
  },
  { immediate: true, flush: 'post' },
)

function jumpTo(id: string): void {
  const target = document.getElementById(id)
  if (!target) return
  target.scrollIntoView({ behavior: 'smooth', block: 'start' })
  history.replaceState(history.state, '', `#${encodeURIComponent(id)}`)
  activeId.value = id
}

/** The last heading whose top has passed under the sticky bar. */
function updateActive(): void {
  const box = scroller()
  if (!box || !headings.value.length) return
  const limit = box.getBoundingClientRect().top + 96
  let current = headings.value[0].id
  for (const h of headings.value) {
    const el = document.getElementById(h.id)
    if (el && el.getBoundingClientRect().top <= limit) current = h.id
  }
  activeId.value = current
}

let frame = 0
const onScroll = () => {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(updateActive)
}

onMounted(() => scroller()?.addEventListener('scroll', onScroll, { passive: true }))
onBeforeUnmount(() => {
  scroller()?.removeEventListener('scroll', onScroll)
  cancelAnimationFrame(frame)
})

// A fresh article starts at the top; a README's headings arrive after its
// fetch, so a #hash in the address is honoured once they exist.
watch(
  () => [props.slug, props.page],
  () => {
    scroller()?.scrollTo(0, 0)
    activeId.value = ''
  },
)

watch(headings, async (list) => {
  await nextTick()
  const hash = window.location.hash.slice(1)
  if (hash && list.length) {
    let id = hash
    try {
      id = decodeURIComponent(hash)
    } catch {
      /* keep it as written */
    }
    document.getElementById(id)?.scrollIntoView()
  }
  updateActive()
})
</script>

<style scoped>
.docs-article {
  display: grid;
  grid-template-columns: 15rem minmax(0, 1fr) 14rem;
  gap: 3rem;
  width: min(80rem, 100%);
  margin: 0 auto;
  padding: 0 1.5rem;
}

/* ---------- left nav ---------- */

.docs-nav {
  position: sticky;
  top: var(--header-height);
  align-self: start;
  max-height: calc(100dvh - var(--header-height));
  overflow-y: auto;
  padding: 2rem 0;
  border-right: 1px solid var(--border-color);
  padding-right: 1rem;
}

.docs-nav-home {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  margin-bottom: 1.5rem;
  color: var(--text-secondary);
  font-size: 0.8125rem;
  text-decoration: none;
}

.docs-nav-home:hover {
  color: var(--text-primary);
}

.docs-nav-group + .docs-nav-group {
  margin-top: 1.5rem;
}

.docs-nav-title {
  margin: 0 0 0.375rem;
  padding: 0 0.625rem;
  font-size: 0.8125rem;
  font-weight: 600;
}

.docs-nav-sub {
  margin: 0.75rem 0 0.25rem;
  padding: 0 0.625rem;
  color: var(--text-muted);
  font-size: 0.75rem;
}

.docs-nav-link {
  display: block;
  padding: 0.375rem 0.625rem;
  border-radius: 0.375rem;
  color: var(--text-secondary);
  font-size: 0.875rem;
  line-height: 1.4;
  text-decoration: none;
}

.docs-nav-link:hover {
  background-color: var(--bg-hover);
  color: var(--text-primary);
}

.docs-nav-link--active {
  background-color: var(--bg-elevated);
  color: var(--text-primary);
  font-weight: 600;
}

/* ---------- article ---------- */

.docs-main {
  min-width: 0;
  max-width: 46rem;
  padding: 2.5rem 0 1rem;
}

.docs-main :deep(.doc-head) {
  margin-bottom: 2rem;
}

.docs-main :deep(.doc-kicker) {
  margin: 0 0 0.5rem;
  color: var(--text-muted);
  font-size: 0.8125rem;
  font-weight: 500;
}

.docs-main :deep(.doc-title) {
  margin: 0;
  font-family: ui-serif, 'Iowan Old Style', Georgia, 'Times New Roman', serif;
  font-size: clamp(2rem, 4.5vw, 2.75rem);
  font-weight: 600;
  letter-spacing: -0.02em;
  line-height: 1.12;
}

.docs-main :deep(.doc-lead) {
  margin: 1rem 0 0;
  color: var(--text-secondary);
  font-size: 1.125rem;
  line-height: 1.55;
}

.docs-main :deep(.doc-meta) {
  margin: 1rem 0 0;
  color: var(--text-muted);
  font-size: 0.8125rem;
}

.docs-missing {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 3rem 0;
  color: var(--text-secondary);
}

.docs-missing p {
  margin: 0;
}

.docs-missing-link {
  color: var(--accent-deep);
  text-decoration: none;
}

/* ---------- right TOC ---------- */

.docs-toc {
  position: sticky;
  top: var(--header-height);
  align-self: start;
  max-height: calc(100dvh - var(--header-height));
  overflow-y: auto;
  padding: 2.5rem 0 2rem;
}

.docs-toc-title {
  margin: 0 0 0.75rem;
  font-size: 0.8125rem;
  font-weight: 600;
}

.docs-toc-link {
  display: block;
  padding: 0.25rem 0 0.25rem 0.75rem;
  border-left: 1px solid var(--border-color);
  color: var(--text-secondary);
  font-size: 0.8125rem;
  line-height: 1.45;
  text-decoration: none;
}

.docs-toc-link:hover {
  color: var(--text-primary);
}

.docs-toc-link--active {
  border-left-color: var(--text-primary);
  color: var(--text-primary);
  font-weight: 500;
}

/* ---------- responsive ---------- */

@media (max-width: 1100px) {
  .docs-article {
    grid-template-columns: 14rem minmax(0, 1fr);
    gap: 2.5rem;
  }

  .docs-toc {
    display: none;
  }
}

@media (max-width: 760px) {
  .docs-article {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
    padding: 0 1.25rem;
  }

  .docs-nav {
    position: static;
    max-height: none;
    padding: 1.25rem 0 1rem;
    border-right: none;
    border-bottom: 1px solid var(--border-color);
  }

  .docs-nav-group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem;
  }

  .docs-nav-group + .docs-nav-group {
    margin-top: 0.5rem;
  }

  .docs-nav-title,
  .docs-nav-sub {
    width: 100%;
    margin: 0;
  }

  .docs-nav-home {
    margin-bottom: 0.75rem;
  }

  .docs-main {
    padding-top: 1.75rem;
  }
}
</style>
