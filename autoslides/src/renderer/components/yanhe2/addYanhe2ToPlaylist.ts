// Add to Playlist from a Yanhe 2.0 page. The dialog gets the course with its
// Yanhekt course when it has one, so a playlist never lists one course twice
// and the entry opens on Recorded, as a pin does. When that course is not found
// (none, signed out, no network), Yanhe 2.0's own is added.
import { ref } from 'vue'
import type { Yanhe2Course } from '@common/yanhe2Curriculum'
import { openYanhe2AddToPlaylist } from '@features/course/playlists'
import { transformCourseDataToCourse, type Course } from '@features/course/useCourseList'
import { yanhe2Bridge } from '@shared/services/yanhe2Bridge'
import { createLogger } from '@shared/utils/logger'

const log = createLogger('playlists')

/** The Yanhe 2.0 course being looked up; one at a time. */
export const preparingPlaylistCourse = ref<string | null>(null)

/** `wanted` is asked after the lookup: false once the user has left the course. */
export async function addYanhe2ToPlaylist(account: string, course: Yanhe2Course, wanted: () => boolean): Promise<void> {
  if (!account || !course.courseId || preparingPlaylistCourse.value) return
  preparingPlaylistCourse.value = course.courseId
  let twin: Course | null = null
  try {
    const found = await yanhe2Bridge().findYanhektCourse(account, { courseId: String(course.courseId) })
    if (found.kind === 'ok') twin = transformCourseDataToCourse(found.data)
  } catch (error) {
    log.warn('Yanhekt course lookup failed:', error)
  } finally {
    preparingPlaylistCourse.value = null
  }
  if (wanted()) openYanhe2AddToPlaylist(course, twin)
}
