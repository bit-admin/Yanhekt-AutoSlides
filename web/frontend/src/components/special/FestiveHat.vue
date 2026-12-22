<template>
  <!-- On the logo, by default on its upper left corner. -->
  <svg class="hat" :class="`hat--${mode}`" width="25" height="19" viewBox="0 0 25 19" aria-hidden="true">
    <template v-if="mode === 'christmas'">
      <path d="M4 14 C5 6 11 1.5 16.5 3 C20 4 22 7.5 22 11 C19 8 17.5 8.6 19.5 14Z" fill="#c8102e" />
      <path d="M7.5 12.5 C8.5 8.5 11 6 14 5.5" fill="none" stroke="#8f0a20" stroke-width="1" stroke-linecap="round" />
      <rect x="2" y="12.2" width="19.5" height="4.8" rx="2.4" fill="#fff" stroke="#cfd8e3" stroke-width="0.6" />
      <circle cx="22" cy="11" r="2.4" fill="#fff" stroke="#cfd8e3" stroke-width="0.6" />
    </template>
    <!-- A red silk cap with its gold button. -->
    <template v-else-if="mode === 'spring-festival'">
      <path d="M4 14 C4 6.5 8 3.8 12.5 3.8 C17 3.8 21 6.5 21 14Z" fill="#c4161c" />
      <path d="M12.5 4 V13 M8.6 5 Q6.8 8.5 6.8 13 M16.4 5 Q18.2 8.5 18.2 13" fill="none" stroke="#8d0c17" stroke-width="0.8" />
      <rect x="3" y="12.6" width="19" height="4" rx="1.6" fill="#f2bb3f" />
      <circle cx="12.5" cy="3" r="2" fill="#f2bb3f" />
    </template>
    <!-- A rice dumpling, tied. -->
    <template v-else-if="mode === 'dragon-boat'">
      <path d="M12.5 1.6 Q13.8 1.6 14.8 3.4 L21.4 14.6 Q22.6 17.4 19.6 17.4 H5.4 Q2.4 17.4 3.6 14.6 L10.2 3.4 Q11.2 1.6 12.5 1.6Z" fill="#3f9464" />
      <path d="M12.5 1.8 L9 17.2 M14.6 3.4 L19 17" fill="none" stroke="#2a6e48" stroke-width="0.9" />
      <path d="M6.2 10.4 Q12.5 13.4 18.8 10.4" fill="none" stroke="#f6e7b8" stroke-width="1.3" />
      <circle cx="12.5" cy="12" r="1.3" fill="#e0483a" />
    </template>
    <!-- A mortarboard. -->
    <template v-else-if="mode === 'teachers-day'">
      <path d="M6.5 9 V14.4 Q12.5 18.4 18.5 14.4 V9Z" fill="#2b3350" />
      <path d="M12.5 3 L24 8.2 L12.5 13.4 L1 8.2Z" fill="#3b4670" />
      <path d="M12.5 8.2 L21 10 V15" fill="none" stroke="#f2bb3f" stroke-width="1.1" stroke-linecap="round" />
      <circle cx="21" cy="15.8" r="1.5" fill="#f2bb3f" />
    </template>
    <!-- The jade rabbit's ears. -->
    <template v-else-if="mode === 'mid-autumn'">
      <g stroke="#c9b9a6" stroke-width="0.6">
        <ellipse cx="8.6" cy="9.4" rx="3.2" ry="8.6" transform="rotate(-14 8.6 9.4)" fill="#fffaf0" />
        <ellipse cx="16.4" cy="9.4" rx="3.2" ry="8.6" transform="rotate(14 16.4 9.4)" fill="#fffaf0" />
      </g>
      <ellipse cx="8.8" cy="10" rx="1.5" ry="5.8" transform="rotate(-14 8.8 10)" fill="#f6b9b5" />
      <ellipse cx="16.2" cy="10" rx="1.5" ry="5.8" transform="rotate(14 16.2 10)" fill="#f6b9b5" />
    </template>
    <template v-else>
      <path d="M12 2.5 L18 16.5 Q12 18.6 6 16.5Z" fill="#26306b" />
      <path d="M10.4 6.2 L14.9 9.2 L16 11.8 L9.1 9.3Z M8.2 11.4 L17.2 14.7 L18 16.5 L16 17 L7.1 14Z" fill="#f2bb3f" />
      <circle cx="12" cy="2.9" r="2" fill="#ffd873" />
    </template>
  </svg>
</template>

<script setup lang="ts">
import type { FestiveMode } from '../../lib/specialMode'

defineProps<{ mode: FestiveMode }>()
</script>

<style scoped>
.hat {
  position: absolute;
  top: -12px;
  left: -8px;
  transform: rotate(-14deg);
  pointer-events: none;
}

/* Set square on the logo's top edge. */
.hat--mid-autumn {
  top: -15px;
  left: 2px;
  transform: none;
}

.hat--new-year {
  width: 31px;
  height: 24px;
  top: -17px;
  left: -11px;
}
</style>
