<template>
  <ul class="platform-badges">
    <li
      v-for="badge in badges"
      :key="badge.key"
      class="platform-badge"
      :class="{ 'platform-badge--on': badge.signedIn }"
      :title="badge.label"
      :aria-label="badge.label"
    >
      <svg v-if="badge.signedIn" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>
      <span v-else class="platform-badge-dot" aria-hidden="true"></span>
      <span aria-hidden="true">{{ badge.name }}</span>
    </li>
  </ul>
</template>

<script setup lang="ts">
// Which platforms the sign-in reaches, under the name in a user menu (the
// header's and the Notes page's). Yanhekt is on whenever someone is signed
// in; Yanhe 2.0 is muted when no session came along. The menus mount this on
// opening, which re-reads the Yanhe 2.0 session so one that expired since
// shows as signed out.
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { authStore } from '../stores/authStore'

const { t } = useI18n()
authStore.refreshYanhe2Session()

const badges = computed(() => [
  { key: 'yanhekt', name: t('auth.platformYanhekt'), signedIn: authStore.isLoggedIn.value },
  { key: 'yanhe2', name: t('auth.platformYanhe2'), signedIn: authStore.yanhe2Session.value !== null },
].map(badge => ({
  ...badge,
  label: t(badge.signedIn ? 'auth.platformSignedIn' : 'auth.platformSignedOut', { platform: badge.name }),
})))
</script>

<style scoped>
/* A small two-line column at the right end of the menu's name and account
   row: plain text, no chip. Rows are left-aligned inside it so the marks and
   names line up. */
.platform-badges {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  flex-shrink: 0;
  gap: 0.25rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.platform-badge {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  color: var(--text-muted);
  font-size: 0.75rem;
  line-height: 1.2;
  white-space: nowrap;
}

.platform-badge--on {
  color: var(--text-secondary);
}

.platform-badge svg,
.platform-badge-dot {
  flex-shrink: 0;
}

.platform-badge--on svg {
  color: var(--success);
}

/* Same 12px box as the check, so both names start at one edge. */
.platform-badge-dot {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 12px;
  height: 12px;
}

.platform-badge-dot::before {
  content: "";
  width: 6px;
  height: 6px;
  border: 1.5px solid currentColor;
  border-radius: 50%;
}
</style>
