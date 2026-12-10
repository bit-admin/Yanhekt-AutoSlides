<template>
  <DocsLayout>
    <main class="docs-home">
      <!-- Framed bands, after docs.github.com: the hero and the catalogue sit
           in one column ruled off at both sides. -->
      <section class="band">
        <div class="frame hero">
          <h1 class="hero-title">{{ $t('docs.heroTitle') }}</h1>
          <p class="hero-lead">{{ $t('docs.heroLead') }}</p>
        </div>
      </section>

      <section class="band band--gap" aria-hidden="true">
        <div class="frame frame--spacer" />
      </section>

      <section class="band">
        <div class="frame catalogue">
          <h2 class="catalogue-title">{{ $t('docs.allDocs') }}</h2>
          <div class="columns" :style="{ '--columns': Math.min(DOC_SECTIONS.length + 1, 4) }">
            <div v-for="section in DOC_SECTIONS" :key="section.id" class="column">
              <h3 class="column-title">{{ pick(section.title, locale) }}</h3>
              <p class="column-blurb">{{ pick(section.blurb, locale) }}</p>
              <ul class="column-list">
                <li v-for="entry in section.entries" :key="entry.slug">
                  <RouterLink class="column-link" :to="{ name: 'docs-article', params: { slug: entry.slug } }">
                    {{ pick(entry.title, locale) }}
                  </RouterLink>
                  <p class="column-summary">{{ pick(entry.summary, locale) }}</p>
                </li>
              </ul>
            </div>

            <!-- Developer Docs: listed by docs/README.md on GitHub, titles only
                 (the summaries are many; each page shows its own). -->
            <div class="column">
              <h3 class="column-title">{{ $t('docs.devTitle') }}</h3>
              <p class="column-blurb">{{ $t('docs.devBlurb') }}</p>
              <p v-if="devStatus === 'loading'" class="column-state">{{ $t('apps.loading') }}</p>
              <p v-else-if="devStatus === 'error'" class="column-state">
                {{ $t('docs.devError') }}
                <button type="button" class="column-retry" @click="retryDev">{{ $t('apps.retry') }}</button>
              </p>
              <template v-else>
                <div v-for="g in devGroups" :key="g.title" class="column-group">
                  <p class="column-sub">{{ g.title }}</p>
                  <ul class="column-list column-list--tight">
                    <li v-for="e in g.entries" :key="e.path">
                      <RouterLink v-if="e.page" class="column-link" :to="`/docs/dev/${e.page}`" :title="e.summary">
                        {{ e.title }}
                      </RouterLink>
                      <a v-else class="column-link" :href="e.href" :title="e.summary" target="_blank" rel="noopener noreferrer">
                        {{ e.title }} ↗
                      </a>
                    </li>
                  </ul>
                </div>
              </template>
            </div>
          </div>
        </div>
      </section>
    </main>
  </DocsLayout>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import DocsLayout from './DocsLayout.vue'
import { DOC_SECTIONS, pick } from '../../docs'
import { useDevDocs } from './useDevDocs'

defineOptions({ name: 'DocsHome' })

const { locale } = useI18n()
const { status: devStatus, groups: devGroups, retry: retryDev } = useDevDocs()
</script>

<style scoped>
.band {
  border-bottom: 1px solid var(--border-color);
}

.band--gap {
  height: 4rem;
}

.frame {
  width: min(72rem, 100%);
  height: 100%;
  margin: 0 auto;
  border-left: 1px solid var(--border-color);
  border-right: 1px solid var(--border-color);
}

.hero {
  padding: 4.5rem 2rem 3rem;
}

.hero-title {
  margin: 0;
  font-family: ui-serif, 'Iowan Old Style', Georgia, 'Times New Roman', serif;
  font-size: clamp(2.75rem, 7vw, 4.5rem);
  font-weight: 600;
  letter-spacing: -0.03em;
  line-height: 1.05;
}

.hero-lead {
  margin: 1.25rem 0 0;
  max-width: 48ch;
  color: var(--text-secondary);
  font-size: 1.0625rem;
  line-height: 1.55;
}

.catalogue {
  padding: 3rem 0 0;
}

.catalogue-title {
  margin: 0;
  padding: 0 2rem 2rem;
  font-size: 1.75rem;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.columns {
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
}

.column {
  padding: 0 2rem 3rem;
}

.column + .column {
  border-left: 1px solid var(--border-color);
}

.column-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 600;
}

.column-blurb {
  margin: 0.375rem 0 1.5rem;
  color: var(--text-muted);
  font-size: 0.8125rem;
  line-height: 1.5;
}

.column-list {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.column-link {
  color: var(--accent-deep);
  font-size: 1rem;
  font-weight: 500;
  text-decoration: none;
}

.column-link:hover {
  text-decoration: underline;
  text-underline-offset: 0.15em;
}

.column-list--tight {
  gap: 0.375rem;
}

.column-group + .column-group {
  margin-top: 1.25rem;
}

.column-sub {
  margin: 0 0 0.5rem;
  color: var(--text-muted);
  font-size: 0.75rem;
  font-weight: 500;
}

.column-state {
  margin: 0;
  color: var(--text-muted);
  font-size: 0.8125rem;
  line-height: 1.55;
}

.column-retry {
  display: block;
  margin-top: 0.5rem;
  padding: 0.3rem 0.75rem;
  border: 1px solid var(--border-input);
  border-radius: 0.375rem;
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 0.75rem;
  cursor: pointer;
}

.column-summary {
  margin: 0.25rem 0 0;
  max-width: 44ch;
  color: var(--text-secondary);
  font-size: 0.8125rem;
  line-height: 1.55;
}

@media (max-width: 760px) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
  }

  .hero {
    padding: 3rem 1.25rem 2.25rem;
  }

  .band--gap {
    height: 2rem;
  }

  .catalogue-title {
    padding: 0 1.25rem 1.5rem;
  }

  .column {
    padding: 0 1.25rem 2.25rem;
  }

  .column + .column {
    border-left: none;
    border-top: 1px solid var(--border-color);
    padding-top: 2rem;
  }
}
</style>
