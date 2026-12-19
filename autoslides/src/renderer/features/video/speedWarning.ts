import { configStore } from '@shared/services/configStore'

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
