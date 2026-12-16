<template>
  <!-- Fine print in the manner of a bank's footer: the copyright and the
       country of the Cloudflare data centre that served this visit on top,
       then the paragraphs, a step quieter: the real points first, the rest
       in the same voice. -->
  <div class="fine-print">
    <p class="fine-print-lead">© {{ COPYRIGHT_YEAR }} {{ COPYRIGHT_HOLDER }}</p>
    <p v-if="designedFor" class="fine-print-lead" lang="en">{{ designedFor }}</p>
    <p v-for="key in FINE_PRINT" :key="key" class="fine-print-body">{{ $t(`legal.finePrint.${key}`) }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { COPYRIGHT_HOLDER, COPYRIGHT_YEAR } from '../legal/meta'
import { useEdgeColoCountry } from '../composables/edgeCountry'
import { countryInSentence } from '../lib/countryName'

/** In reading order: what the Terms say, then what they would say if they were a fund. */
const FINE_PRINT = ['affiliation', 'performance', 'conditions'] as const

const coloCountry = useEdgeColoCountry()

// In English in every locale, the way a bank's footer states it.
const designedFor = computed(() => {
  const country = countryInSentence(coloCountry.value)
  return country ? `This website is designed for use in ${country}.` : ''
})
</script>

<style scoped>
.fine-print {
  padding: 0 0.75rem;
  line-height: 1.5;
  color: var(--text-muted);
}

.fine-print p {
  margin: 0;
}

.fine-print-lead {
  font-size: 0.6875rem;
}

/* A step quieter than the two lines above it. */
.fine-print-body {
  font-size: 0.625rem;
  margin-top: 0.5rem !important;
}

.fine-print-lead + .fine-print-body {
  margin-top: 0.75rem !important;
}
</style>
