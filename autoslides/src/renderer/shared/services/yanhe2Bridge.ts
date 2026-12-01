// The Yanhe 2.0 bridge (`window.electronAPI.yanhe2`) with any runtime override
// laid over it. Production has none, so this is the bridge itself; demo mode
// answers the reads, player and account calls without main.

import { overrides } from '@shared/overrideRegistry'

export type Yanhe2Bridge = Window['electronAPI']['yanhe2']

export function yanhe2Bridge(): Yanhe2Bridge {
  const override = overrides.yanhe2Api
  return override ? { ...window.electronAPI.yanhe2, ...override } : window.electronAPI.yanhe2
}
