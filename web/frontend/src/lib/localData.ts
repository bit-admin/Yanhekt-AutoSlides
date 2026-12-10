// Settings → Clear All Data: everything this site keeps in the browser.
// The caller signs out first (that revokes the token); this then empties
// localStorage and sessionStorage and deletes the IndexedDB databases.

import { CAPTION_DB_NAME } from './captionStore'
import { SLIDE_DB_NAME } from './slideStore'
import { createLogger } from './logger'

const log = createLogger('LocalData')

export const LOCAL_DATABASES = [SLIDE_DB_NAME, CAPTION_DB_NAME] as const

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
    localStorage.clear()
  } catch (error) {
    log.error('Failed to clear localStorage:', error)
  }
  try {
    sessionStorage.clear()
  } catch (error) {
    log.error('Failed to clear sessionStorage:', error)
  }
  if (typeof indexedDB !== 'undefined') {
    await Promise.all(LOCAL_DATABASES.map(deleteDatabase))
  }
}
