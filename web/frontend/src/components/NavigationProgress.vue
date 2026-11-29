<template>
  <div class="navigation-progress" :class="`is-${phase}`" aria-hidden="true" />
</template>

<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import { pendingNavigation } from '../router'

// A quick navigation (cached route, chunk already loaded) never shows the bar.
const SHOW_DELAY_MS = 120
const FINISH_MS = 400

const phase = ref<'idle' | 'loading' | 'done'>('idle')
let timer: number | undefined

watch(pendingNavigation.pendingPath, (path, previous) => {
  // A change of destination keeps the bar where it is.
  if (path !== null && previous !== null) return
  window.clearTimeout(timer)
  if (path !== null) {
    if (phase.value === 'done') phase.value = 'idle'
    timer = window.setTimeout(() => { phase.value = 'loading' }, SHOW_DELAY_MS)
  } else if (phase.value === 'loading') {
    phase.value = 'done'
    timer = window.setTimeout(() => { phase.value = 'idle' }, FINISH_MS)
  }
})

onUnmounted(() => window.clearTimeout(timer))
</script>

<style scoped>
.navigation-progress {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 0.1875rem;
  background-color: var(--accent);
  transform-origin: left;
  transform: scaleX(0);
  opacity: 0;
  pointer-events: none;
  z-index: var(--z-super-modal);
}

/* The real duration is unknown: run fast at first, then creep toward 90%. */
.navigation-progress.is-loading {
  opacity: 1;
  transform: scaleX(0.9);
  transition: transform 10s cubic-bezier(0.1, 0.8, 0.2, 1);
}

.navigation-progress.is-done {
  opacity: 0;
  transform: scaleX(1);
  transition: transform 0.2s ease-out, opacity 0.2s ease 0.2s;
}
</style>
