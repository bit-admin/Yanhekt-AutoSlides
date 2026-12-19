import { ref, watch } from 'vue'
import { configStore } from '@shared/services/configStore'
import { createLogger } from '@shared/utils/logger'
const log = createLogger('SpeedWarning')

/** Above this rate playback can outrun the public route, though not the intranet one. */
const HIGH_SPEED_RATE = 2

export function isHighSpeedOnPublicRoute(rate: number, intranetActive: boolean): boolean {
  return !intranetActive && rate > HIGH_SPEED_RATE
}

/** Whether media takes the intranet route now. In Auto mode that is main's to say, so it is asked. */
export async function isIntranetRouteActive(): Promise<boolean> {
  if (configStore.connectionMode === 'auto') return (await window.electronAPI.intranet.getStatus()).enabled
  return configStore.connectionMode === 'internal'
}

/** The route of one player, asked for when it loads and again when Connection Mode is changed. */
export function useIntranetRoute() {
  const active = ref(false)
  let asked = 0
  const refresh = async () => {
    const mine = ++asked
    try {
      const answer = await isIntranetRouteActive()
      if (mine === asked) active.value = answer
    } catch (error) {
      log.error('Failed to read the network route:', error)
    }
  }
  watch(() => configStore.connectionMode, () => void refresh())
  return { active, refresh }
}
