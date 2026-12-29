import { computed, ref } from 'vue'
import { cleanPlaylistName, playlistCloudCourse, sameCourseIds } from '@common/coursePlaylists'
import type { PlaylistRefusal, PlaylistResult } from '@common/coursePlaylists'
import type { CoursePlaylist, PinnedCourse } from '@common/types'
import type { Yanhe2Course } from '@common/yanhe2Curriculum'
import { configStore } from '@shared/services/configStore'
import { createLogger } from '@shared/utils/logger'
import { currentPinOwner, pinSnapshotOf, yanhe2PinSnapshotOf } from './pinnedCourses'
import type { Course } from './useCourseList'

const log = createLogger('playlists')

// Course playlists live in config and main is their only writer
// (`PlaylistService`): it broadcasts config after each change, made here, by
// the command line or on another device, so these computeds never go stale.

/** The signed-in account's playlists, oldest first. */
export const playlists = computed<CoursePlaylist[]>(() => {
  const owner = currentPinOwner()
  return owner ? (configStore.coursePlaylists ?? []).filter(p => p.owner === owner) : []
})

/** Playlists belong to an account; before one is known there is nowhere to keep them. */
export const playlistsAvailable = computed(() => !!currentPinOwner())

export const playlistHas = (playlist: CoursePlaylist, course: PinnedCourse): boolean => {
  const ids = playlistCloudCourse({ ...course, position: 0 })
  return playlist.courses.some(c => sameCourseIds(playlistCloudCourse(c), ids))
}

/** Why a change was not made: main's reason, `name_taken`, or `failed`. */
export type PlaylistProblem = PlaylistRefusal | 'name_taken' | 'failed'

// A course held in a ref is a Vue proxy, which cannot cross IPC (Recurring #1).
const plain = (course: PinnedCourse): PinnedCourse => JSON.parse(JSON.stringify(course))

const ask = async (call: (owner: string) => Promise<PlaylistResult>): Promise<PlaylistProblem | null> => {
  try {
    const result = await call(currentPinOwner() ?? '')
    return result.ok ? null : result.reason
  } catch (error) {
    log.warn('Playlist change failed:', error)
    return 'failed'
  }
}

/** One name, one playlist: the command line names them too. */
const nameTaken = (name: string, except?: string): boolean =>
  playlists.value.some(p => p.id !== except && p.name === cleanPlaylistName(name))

export const createPlaylist = async (name: string, course: PinnedCourse): Promise<PlaylistProblem | null> =>
  nameTaken(name)
    ? 'name_taken'
    : ask(owner => window.electronAPI.playlists.create(owner, name, [plain(course)]))

export const renamePlaylist = async (id: string, name: string): Promise<PlaylistProblem | null> =>
  nameTaken(name, id) ? 'name_taken' : ask(owner => window.electronAPI.playlists.rename(owner, id, name))

/** Add the course, or take it out when it is in. */
export const togglePlaylistCourse = (playlist: CoursePlaylist, course: PinnedCourse): Promise<PlaylistProblem | null> => {
  const ids = playlistCloudCourse({ ...course, position: 0 })
  const there = playlist.courses.find(c => sameCourseIds(playlistCloudCourse(c), ids))
  const { id } = playlist
  return ask(owner => there
    ? window.electronAPI.playlists.removeCourse(owner, id, there.id)
    : window.electronAPI.playlists.addCourse(owner, id, plain(course)))
}

export const removePlaylistCourse = (id: string, key: string): Promise<PlaylistProblem | null> =>
  ask(owner => window.electronAPI.playlists.removeCourse(owner, id, key))

/** Move to `index`, counted without the course itself. */
export const movePlaylistCourse = (id: string, key: string, index: number): Promise<PlaylistProblem | null> =>
  ask(owner => window.electronAPI.playlists.moveCourse(owner, id, key, index))

export const deletePlaylist = async (id: string): Promise<boolean> => {
  try {
    return await window.electronAPI.playlists.remove(currentPinOwner() ?? '', id)
  } catch (error) {
    log.warn('Playlist not deleted:', error)
    return false
  }
}

/** Teachers and colleges, which a playlist from another device arrives without. */
export const fillPlaylistDetails = (id: string): void => {
  window.electronAPI.playlists.fillDetails(currentPinOwner() ?? '', id).catch((error: unknown) => {
    log.warn('Playlist details not filled in:', error)
  })
}

// The course the Add to Playlist dialog is open for (one dialog, in MainContent).
const adding = ref<PinnedCourse | null>(null)
export const addingToPlaylist = computed(() => adding.value)
export const openAddToPlaylist = (course: Course): void => {
  if (course.id) adding.value = pinSnapshotOf(course)
}
/** The same for a Yanhe 2.0 course, with its Yanhekt course when one was found. */
export const openYanhe2AddToPlaylist = (course: Yanhe2Course, twin: Course | null): void => {
  if (course.courseId) adding.value = yanhe2PinSnapshotOf(course, twin)
}
export const closeAddToPlaylist = (): void => { adding.value = null }
