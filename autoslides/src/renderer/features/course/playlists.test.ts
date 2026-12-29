import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({ configStore: { accounts: [] as unknown[], coursePlaylists: [] as unknown[] } }))
vi.mock('@shared/services/configStore', () => store)
vi.mock('./courseSelection', () => ({ openCourse: vi.fn() }))
vi.mock('./tabStore', () => ({ activateTab: vi.fn(), tabStore: { state: { activeTabId: null } } }))

import type { Course } from './useCourseList'
import { navigationStore, playlistNavKey } from './navigationStore'
import { addingToPlaylist, createPlaylist, openAddToPlaylist, openYanhe2AddToPlaylist, playlistHas, playlists, renamePlaylist, togglePlaylistCourse } from './playlists'

// Fabricated ids and names.
const ME = 'S0001'
const list = (id: string, name: string, courses: string[], owner = ME) => ({
  id, name, owner, courses: courses.map((c, i) => ({ id: c, title: c, position: i + 1 })),
})

// Like Electron: arguments that cannot be cloned are refused.
const crossing = (reply: unknown) => vi.fn(async (...args: unknown[]) => { structuredClone(args); return reply })
const api = {
  create: crossing({ ok: true }),
  rename: crossing({ ok: true }),
  addCourse: crossing({ ok: false, reason: 'too_many_courses' }),
  removeCourse: crossing({ ok: true }),
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('window', { electronAPI: { playlists: api } })
  store.configStore.accounts = [{ badge: ME, lastUsedAt: 1 }]
  store.configStore.coursePlaylists = [list('a', '数学', ['101']), list('b', '物理', []), list('c', '别人的', [], 'S0002')]
})

const course = { id: 102, title: '泛函分析', instructor: '沈墨白', time: '', classrooms: [{ name: '示例教室' }], professors: ['沈墨白'] } as unknown as Course

describe('playlists', () => {
  it('sends the course the dialog holds as plain data, with a string id', async () => {
    openAddToPlaylist(course)
    const held = addingToPlaylist.value!
    expect(await createPlaylist('化学', held)).toBeNull()
    expect(api.create).toHaveBeenCalledWith(ME, '化学', [expect.objectContaining({ id: '102', classrooms: [{ name: '示例教室' }] })])
    expect(await togglePlaylistCourse(playlists.value[0], held)).toBe('too_many_courses')
  })

  it('files a Yanhe 2.0 course under its Yanhekt course, or as its own without one', async () => {
    const row = { courseId: '9001', title: '泛函分析', teacher: '沈墨白', college: '', term: '', schoolYear: '2026-2027', semester: '1', courseCode: 'X1' }
    openYanhe2AddToPlaylist(row, { ...course, id: '101' } as Course)
    expect(addingToPlaylist.value).toMatchObject({ id: '101', yanhe2Id: '9001' })
    // Already there from Yanhekt: the same course, not a second one.
    expect(playlistHas(playlists.value[0], addingToPlaylist.value!)).toBe(true)

    openYanhe2AddToPlaylist(row, null)
    const own = addingToPlaylist.value!
    expect(own).toMatchObject({ id: 'yanhe2:9001', yanhe2Id: '9001', instructor: '沈墨白', number: 'X1' })
    expect(playlistHas(playlists.value[0], own)).toBe(false)
    expect(await createPlaylist('实验', own)).toBeNull()
  })

  it('shows this account only, and takes a course out when it is in', async () => {
    expect(playlists.value.map(p => p.id)).toEqual(['a', 'b'])
    const math = playlists.value[0]
    expect(playlistHas(math, { id: '101', title: '' })).toBe(true)
    await togglePlaylistCourse(math, { id: '101', title: '' })
    expect(api.removeCourse).toHaveBeenCalledWith(ME, 'a', '101')
  })

  it('refuses a name in use, but not a playlist its own', async () => {
    expect(await createPlaylist(' 数学 ', { id: '1', title: '' })).toBe('name_taken')
    expect(await renamePlaylist('b', '数学')).toBe('name_taken')
    expect(await renamePlaylist('a', '数学')).toBeNull()
    expect(api.create).not.toHaveBeenCalled()
  })
})

describe('playlist navigation', () => {
  it('goes back to the playlist only from a course opened there', () => {
    navigationStore.openPlaylist('a')
    expect([navigationStore.activeNav.value, navigationStore.activePinnedId.value]).toEqual(['playlist', playlistNavKey('a')])
    navigationStore.requestCourseOpen('recorded', course)
    expect(navigationStore.returnToPlaylist()).toBe(false)
    navigationStore.requestCourseOpen('recorded', course)
    navigationStore.setActivePinned(playlistNavKey('a'))
    expect(navigationStore.returnToPlaylist()).toBe(true)
    expect(navigationStore.activeNav.value).toBe('playlist')
  })
})
