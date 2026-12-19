// Whether AutoSlides blocked the signed-in account from its own online
// services (verify-token said so; main keeps it in memory only).
// Shown in Settings → General → Authentication and Settings → AI, in English
// only.

import { onMounted, onUnmounted, ref, type Ref } from 'vue'

/** Read when the component mounts, then pushed by main. False when main cannot say. */
export function useAccountBlocked(): Ref<boolean> {
  const blocked = ref(false)
  let stop: (() => void) | null = null
  onMounted(async () => {
    let pushed = false
    stop = window.electronAPI.auth.onAccountBlockedUpdate((next) => {
      pushed = true
      blocked.value = next
    })
    try {
      const current = await window.electronAPI.auth.accountBlocked()
      if (!pushed) blocked.value = current
    } catch {
      // Stays false.
    }
  })
  onUnmounted(() => stop?.())
  return blocked
}
