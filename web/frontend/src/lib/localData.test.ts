import { afterEach, describe, expect, it, vi } from 'vitest'
import { LOCAL_DATABASES, clearAllLocalData } from './localData'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('clearAllLocalData', () => {
  it('empties both storages and deletes every database', async () => {
    const deleted: string[] = []
    vi.stubGlobal('indexedDB', {
      deleteDatabase: (name: string) => {
        deleted.push(name)
        const request = { onsuccess: null as null | (() => void), onerror: null, error: null }
        queueMicrotask(() => request.onsuccess?.())
        return request
      },
    })
    const session = { clear: vi.fn() }
    vi.stubGlobal('sessionStorage', session)
    localStorage.setItem('autoslides.config', '{}')

    await clearAllLocalData()

    expect(localStorage.length).toBe(0)
    expect(session.clear).toHaveBeenCalled()
    expect(deleted).toEqual([...LOCAL_DATABASES])
    expect(deleted).toEqual(['autoslides-web', 'autoslides-captions'])
  })

  it('leaves the other sites of the shared WebVPN origin alone', async () => {
    vi.stubGlobal('__WEBVPN__', true)
    vi.stubGlobal('indexedDB', undefined)
    for (const storage of [localStorage, sessionStorage]) {
      storage.clear()
      for (const key of ['autoslides.a', 'other', 'autoslides.b', '__1_autoslides.c', 'autoslides.d']) storage.setItem(key, 'x')
    }

    await clearAllLocalData()

    for (const storage of [localStorage, sessionStorage]) {
      expect(Array.from({ length: storage.length }, (_, index) => storage.key(index))).toEqual(['other', '__1_autoslides.c'])
      storage.clear()
    }
  })

  it('does not wait forever on a delete another tab blocks', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('indexedDB', { deleteDatabase: () => ({ onsuccess: null, onerror: null, error: null }) })
    vi.stubGlobal('sessionStorage', { clear: () => {} })
    const done = clearAllLocalData()
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(done).resolves.toBeUndefined()
  })
})
