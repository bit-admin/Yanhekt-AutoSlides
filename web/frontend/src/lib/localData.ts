// Settings → Clear All Data: everything this site keeps in the browser.
// The caller signs out first (that revokes the token); this then empties
// localStorage and sessionStorage and deletes the IndexedDB databases.
// Inside WebVPN every site shares one origin, so the edition removes only its own keys.

import { CAPTION_DB_NAME } from './captionStore'
import { SLIDE_DB_NAME } from './slideStore'
import { createLogger } from './logger'

const log = createLogger('LocalData')

export const LOCAL_DATABASES = [SLIDE_DB_NAME, CAPTION_DB_NAME] as const

/** Every key this site stores starts with this. */
const KEY_PREFIX = 'autoslides.'

function clearStorage(storage: Storage): void {
  if (!__WEBVPN__) {
    storage.clear()
    return
  }
  const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
  for (const key of keys) if (key?.startsWith(KEY_PREFIX)) storage.removeItem(key)
}

/** How long to wait for other tabs to let go of a database being deleted. */
const DELETE_WAIT_MS = 5_000

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve()
    }
    // Open connections (this tab's included) close on `versionchange` (lib/idb.ts),
    // so a blocked delete normally goes ahead on its own; don't wait forever.
    const timer = setTimeout(() => {
      log.warn(`Deleting ${name} is still blocked; continuing`)
      done()
    }, DELETE_WAIT_MS)
    try {
      const request = indexedDB.deleteDatabase(name)
      request.onsuccess = done
      request.onerror = () => {
        log.error(`Failed to delete ${name}:`, request.error)
        done()
      }
    } catch (error) {
      log.error(`Failed to delete ${name}:`, error)
      done()
    }
  })
}

export async function clearAllLocalData(): Promise<void> {
  try {
    clearStorage(localStorage)
  } catch (error) {
    log.error('Failed to clear localStorage:', error)
  }
  try {
    clearStorage(sessionStorage)
  } catch (error) {
    log.error('Failed to clear sessionStorage:', error)
  }
  if (typeof indexedDB !== 'undefined') {
    await Promise.all(LOCAL_DATABASES.map(deleteDatabase))
  }
}
