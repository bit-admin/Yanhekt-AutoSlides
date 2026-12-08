<template>
  <article class="guide">
    <header class="doc-head">
      <p class="doc-kicker">{{ sectionTitle }}</p>
      <h1 class="doc-title">{{ pick(doc.title, locale) }}</h1>
      <p class="doc-lead">{{ pick(doc.summary, locale) }}</p>
      <p class="doc-meta">
        {{ $t('docs.updated', { date: formatDate(doc.updated) }) }}
        <span aria-hidden="true">·</span>
        {{ $t('docs.minutes', { n: doc.minutes }) }}
      </p>
    </header>

    <p class="guide-intro">{{ pick(doc.intro, locale) }}</p>

    <aside v-if="doc.notice" class="guide-notice">
      <p class="guide-notice-title">{{ pick(doc.notice.title, locale) }}</p>
      <p class="guide-notice-text">{{ pick(doc.notice.text, locale) }}</p>
    </aside>

    <ol class="steps">
      <li v-for="(step, i) in doc.steps" :id="stepId(i)" :key="i" class="step">
        <div class="step-num" role="img" :aria-label="$t('docs.step', { n: i + 1 })">{{ i + 1 }}</div>
        <div class="step-body">
          <p v-if="step.tag" class="step-label">
            <span class="step-tag" :class="`step-tag--${step.tag}`">
              {{ step.tag === 'proxy-on' ? $t('docs.proxyOn') : $t('docs.proxyOff') }}
            </span>
          </p>
          <h2 class="step-title">{{ pick(step.title, locale) }}</h2>
          <p v-for="(para, j) in step.paras" :key="j" class="step-para">{{ pick(para, locale) }}</p>

          <div v-if="step.template" class="template">
            <div class="template-bar">
              <span v-if="step.template.note" class="template-note">{{ pick(step.template.note, locale) }}</span>
              <button type="button" class="template-copy" @click="copy(step.template.text, i)">
                {{ copiedStep === i ? $t('docs.copied') : $t('docs.copy') }}
              </button>
            </div>
            <pre class="template-text">{{ step.template.text }}</pre>
          </div>

          <ul v-if="step.list" class="step-list">
            <li v-for="(item, j) in step.list" :key="j">{{ pick(item, locale) }}</li>
          </ul>

          <figure
            v-for="image in step.images ?? []"
            :key="image.src"
            class="shot"
            :class="{ 'shot--narrow': image.narrow }"
          >
            <img :src="image.src" :width="image.width" :height="image.height" :alt="pick(image.caption, locale)" loading="lazy" />
            <figcaption>{{ pick(image.caption, locale) }}</figcaption>
          </figure>

          <div v-if="step.links?.length" class="step-links">
            <template v-for="link in step.links" :key="link.href">
              <RouterLink v-if="isInApp(link.href)" class="step-link" :to="link.href">
                {{ pick(link.label, locale) }}
              </RouterLink>
              <a v-else class="step-link" :href="link.href" target="_blank" rel="noopener noreferrer">
                {{ pick(link.label, locale) }}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M15 3h6v6" /><path d="M10 14L21 3" /><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                </svg>
              </a>
            </template>
          </div>
        </div>
      </li>
    </ol>

    <p v-if="doc.closing" class="guide-closing">{{ pick(doc.closing, locale) }}</p>

    <section v-if="doc.credits" class="guide-credits">
      <h2 class="guide-credits-title">{{ $t('docs.credits') }}</h2>
      <p>{{ pick(doc.credits, locale) }}</p>
    </section>
  </article>
</template>

<script setup lang="ts">
import { ref, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { localeTag, type AppLocale } from '../../i18n'
import { pick, type GuideDoc } from '../../docs'

const props = defineProps<{ doc: GuideDoc; sectionTitle: string }>()
const emit = defineEmits<{ headings: [{ id: string; text: string }[]] }>()

const { locale } = useI18n()

const stepId = (i: number) => `step-${i + 1}`

watchEffect(() => {
  emit(
    'headings',
    props.doc.steps.map((step, i) => ({ id: stepId(i), text: pick(step.title, locale.value) })),
  )
})

const isInApp = (href: string) => href.startsWith('/')

const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(localeTag(locale.value as AppLocale), {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })

const copiedStep = ref<number | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined

async function copy(text: string, step: number): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    return
  }
  copiedStep.value = step
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copiedStep.value = null), 1600)
}
</script>

<style scoped>
.guide-intro {
  margin: 0 0 1.5rem;
  font-size: 1.0625rem;
  line-height: 1.7;
}

.guide-notice {
  margin: 0 0 2.5rem;
  padding: 1rem 1.25rem;
  border: 1px solid var(--border-color);
  border-radius: 0.75rem;
  background-color: var(--bg-elevated);
}

.guide-notice-title {
  margin: 0 0 0.375rem;
  font-size: 0.875rem;
  font-weight: 600;
}

.guide-notice-text {
  margin: 0;
  color: var(--text-secondary);
  font-size: 0.9375rem;
  line-height: 1.65;
}

/* ---------- steps ---------- */

.steps {
  margin: 0;
  padding: 0;
  list-style: none;
}

.step {
  display: grid;
  grid-template-columns: 3rem minmax(0, 1fr);
  gap: 1.25rem;
  padding: 2rem 0;
  border-top: 1px solid var(--border-color);
  scroll-margin-top: calc(var(--header-height) + 1rem);
}

/* The step number in the same serif as the page titles: the steps read as
   a numbered manual rather than a list of cards. */
.step-num {
  padding-top: 0.125rem;
  font-family: ui-serif, 'Iowan Old Style', Georgia, 'Times New Roman', serif;
  font-size: 2.25rem;
  font-weight: 600;
  line-height: 1;
  color: var(--text-muted);
  font-variant-numeric: lining-nums;
}

.step-label {
  margin: 0 0 0.5rem;
}

.step-tag {
  display: inline-block;
  padding: 0.125rem 0.5rem;
  border-radius: 1rem;
  font-size: 0.75rem;
  font-weight: 500;
}

.step-tag--proxy-on {
  background-color: var(--bg-elevated);
  color: var(--text-secondary);
}

.step-tag--proxy-off {
  background-color: var(--warning-bg);
  color: var(--text-warning);
}

.step-title {
  margin: 0 0 0.75rem;
  font-size: 1.25rem;
  font-weight: 600;
  letter-spacing: -0.015em;
}

.step-para {
  margin: 0 0 0.875rem;
  font-size: 0.9375rem;
  line-height: 1.7;
}

.step-list {
  margin: 0 0 1rem;
  padding-left: 1.25rem;
  font-size: 0.9375rem;
  line-height: 1.7;
}

.step-list li + li {
  margin-top: 0.25rem;
}

.template {
  margin: 0.25rem 0 1rem;
  border: 1px solid var(--border-color);
  border-radius: 0.625rem;
  overflow: hidden;
}

.template-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.5rem 0.75rem 0.5rem 1rem;
  border-bottom: 1px solid var(--border-color);
  background-color: var(--bg-elevated);
}

.template-note {
  color: var(--text-secondary);
  font-size: 0.8125rem;
  line-height: 1.5;
}

.template-copy {
  flex-shrink: 0;
  margin-left: auto;
  padding: 0.25rem 0.625rem;
  border: 1px solid var(--border-input);
  border-radius: 0.375rem;
  background-color: var(--bg-surface);
  color: var(--text-primary);
  font-size: 0.75rem;
  font-weight: 500;
  cursor: pointer;
}

.template-copy:hover {
  background-color: var(--bg-hover);
}

.template-text {
  margin: 0;
  padding: 1rem;
  overflow-x: auto;
  background-color: var(--bg-surface);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.8125rem;
  line-height: 1.6;
  white-space: pre;
}

.shot {
  margin: 1.25rem 0;
}

.shot img {
  display: block;
  width: 100%;
  height: auto;
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
}

.shot--narrow img {
  width: min(18rem, 100%);
}

.shot figcaption {
  margin-top: 0.5rem;
  color: var(--text-muted);
  font-size: 0.8125rem;
}

.step-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-top: 1rem;
}

.step-link {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  padding: 0.4rem 0.875rem;
  border: 1px solid var(--border-input);
  border-radius: 1rem;
  color: var(--text-primary);
  font-size: 0.8125rem;
  font-weight: 500;
  text-decoration: none;
  transition: background-color 0.15s;
}

.step-link:hover {
  background-color: var(--bg-hover);
}

.guide-closing {
  margin: 0;
  padding: 1.5rem 0 0;
  border-top: 1px solid var(--border-color);
  font-size: 0.9375rem;
  line-height: 1.7;
}

.guide-credits {
  margin-top: 2.5rem;
  color: var(--text-muted);
  font-size: 0.8125rem;
  line-height: 1.6;
}

.guide-credits-title {
  margin: 0 0 0.25rem;
  font-size: 0.8125rem;
  font-weight: 600;
}

.guide-credits p {
  margin: 0;
}

@media (max-width: 760px) {
  .step {
    grid-template-columns: minmax(0, 1fr);
    gap: 0.5rem;
  }

  .step-num {
    font-size: 1.75rem;
  }
}
</style>
