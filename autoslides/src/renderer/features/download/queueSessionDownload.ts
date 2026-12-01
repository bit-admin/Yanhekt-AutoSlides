import type { SessionDownloadInfo } from '@common/apiTypes'
import { lectureLabel } from '@common/lectureNaming'
import { snapshotSession } from '@shared/services/sessionSnapshot'
import { DownloadService, type DownloadItem, type DownloadQueueAddResult } from '@shared/services/downloadService'
import { keepExistingVideo, type EnqueueMode } from '@shared/services/lectureOutputGate'
import { TaskQueue, type TaskQueueAddResult } from '@shared/services/taskQueueService'
import type { SessionSnapshot } from '@shared/services/sessionSnapshot'

/** The session and its course facts, as a queued row carries them. */
function snapshotOf(info: Pick<SessionDownloadInfo, 'session' | 'course'>, courseTitle: string): SessionSnapshot {
  const { session, course } = info
  return snapshotSession(session, {
    id: course.id,
    title: courseTitle,
    titleEn: course.titleEn,
    number: course.number,
    instructor: '',
    time: '',
    college_name: course.college_name,
    school_year: course.school_year,
    semester: course.semester != null ? String(course.semester) : undefined,
  })
}

/**
 * Queue one stream of a session resolved by id, exactly as a download started
 * from a course page: the item carries the session and its course facts, and
 * goes through `DownloadService.addToQueue` —
 * so dedupe, file naming, intranet host rewriting, the "prefer anonymous" flag,
 * auto-extraction and the queue UI all behave the same.
 *
 * Shared by the Download panel's session-id row and `autoslides download`.
 * `courseTitle` is the canonical Chinese title (it becomes the file name).
 * `mode: 'existing'` keeps the video already on disk and goes straight to
 * extraction (issue #45); the CLI checks for an existing file itself.
 */
export function queueSessionDownload(
  info: Pick<SessionDownloadInfo, 'session' | 'course'>,
  courseTitle: string,
  videoType: DownloadItem['videoType'],
  mode: EnqueueMode = 'download',
): DownloadQueueAddResult {
  const { session, course } = info
  const snapshot = snapshotOf(info, courseTitle)

  return DownloadService.addToQueue({
    name: sessionDownloadName(courseTitle, session.title, videoType),
    courseTitle,
    sessionTitle: session.title,
    sessionId: session.session_id,
    courseId: course.id,
    courseNumber: course.number,
    videoType,
    session: snapshot,
  }, mode === 'existing' ? keepExistingVideo : undefined)
}

/** The row name `queueSessionDownload` gives, which names the file. */
export function sessionDownloadName(courseTitle: string, sessionTitle: string, videoType: DownloadItem['videoType']): string {
  return `${videoType}_${lectureLabel(courseTitle, sessionTitle)}`
}

/**
 * Add a session resolved by id to the Task panel, exactly as its course
 * page's Add to Tasks does (`autoslides extract`): same row name, so the
 * queue will not take the lecture twice, and the session it plays. Whether
 * the lecture is already extracted (issue #45) is the caller's check.
 */
export function queueSessionTask(info: Pick<SessionDownloadInfo, 'session' | 'course'>, courseTitle: string): TaskQueueAddResult {
  const { session, course } = info
  return TaskQueue.addToQueue({
    name: `slides_${lectureLabel(courseTitle, session.title)}`,
    courseTitle,
    sessionTitle: session.title,
    sessionId: String(session.session_id),
    courseId: course.id ? String(course.id) : 'unknown',
    session: snapshotOf(info, courseTitle),
  })
}
