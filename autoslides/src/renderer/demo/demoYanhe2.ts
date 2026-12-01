// Demo mode: a fabricated Yanhe 2.0 (aita) account for the Calendar,
// Curriculum, Search and player screenshots. Registered by ./bootstrap.ts as
// `overrides.yanhe2Api`; nothing here talks to main or the network.
//
// The courses are the Yanhekt demo cast's current-semester courses, each with a
// Yanhe 2.0 twin (same made-up registrar number), on a fixed weekly timetable.
// Sessions are dated from this week, so Calendar always has a full week: past
// ones play, one may be live, later ones are upcoming.

import type { Yanhe2ApiOverride } from '@shared/overrideRegistry'
import type { Yanhe2CalendarPeriod, Yanhe2CalendarSession, Yanhe2ReadResult, Yanhe2SessionStatus } from '@common/yanhe2Calendar'
import { YANHE2_TIMETABLE, beijingDate, shiftDate, weekStartOf } from '@common/yanhe2Calendar'
import type { Yanhe2Course, Yanhe2CourseDetail } from '@common/yanhe2Curriculum'
import type { Yanhe2Term } from '@common/yanhe2Search'
import { YANHE2_SEARCH_PAGE_SIZE } from '@common/yanhe2Search'
import type { CourseData } from '@common/apiTypes'
import {
  DEMO_COLLEGE,
  demoCourseNumber,
  demoCourses,
  demoMicAudioDataUri,
  demoRecordedCourses,
  demoSlideDataUri,
  demoTerm,
  demoTranscriptLines,
  schoolYearLabel,
} from './demoData'

/** Yanhe 2.0 course id for a Yanhekt demo course: `501` → `200501`. */
const yanhe2IdOf = (yanhektId: string) => `200${yanhektId}`
const yanhektIdOf = (yanhe2Id: string) => yanhe2Id.replace(/^200/, '')

/** Weekly slots: weekday (1 = Monday) and period (YANHE2_TIMETABLE). */
const TIMETABLE: Record<string, Array<{ weekday: number; period: number }>> = {
  '501': [{ weekday: 2, period: 2 }, { weekday: 4, period: 1 }],
  '401': [{ weekday: 1, period: 1 }, { weekday: 3, period: 3 }],
  '402': [{ weekday: 3, period: 2 }],
  '520': [{ weekday: 4, period: 4 }],
  '470': [{ weekday: 5, period: 2 }],
  '460': [{ weekday: 1, period: 4 }],
}

/** Other courses on campus, for Calendar → All Courses. Not enrolled, never played. */
const CAMPUS_COURSES: Array<{ id: string; title: string; teacher: string; college: string; room: string; weekday: number; period: number }> = [
  { id: '210101', title: 'Linear Algebra', teacher: 'Dr. Rafael Ortiz', college: DEMO_COLLEGE, room: 'Whitman Building 102', weekday: 1, period: 2 },
  { id: '210102', title: 'Data Structures', teacher: 'Dr. Mei Tanaka', college: 'School of Computer Science', room: 'Engineering Annex 210', weekday: 2, period: 1 },
  { id: '210103', title: 'Classical Mechanics', teacher: 'Dr. Owen Hartley', college: 'School of Physics', room: 'Science Hall 120', weekday: 2, period: 3 },
  { id: '210104', title: 'Signals and Systems', teacher: 'Dr. Lena Fischer', college: 'School of Information', room: 'Engineering Annex 305', weekday: 3, period: 1 },
  { id: '210105', title: 'Organic Chemistry', teacher: 'Dr. Samuel Okafor', college: 'School of Chemistry', room: 'Science Hall 410', weekday: 4, period: 2 },
  { id: '210106', title: 'Academic Writing', teacher: 'Dr. Clara Benoit', college: 'School of Foreign Languages', room: 'Whitman Building 015', weekday: 5, period: 3 },
  { id: '210107', title: 'Ordinary Differential Equations', teacher: 'Dr. Anton Vasiliev', college: DEMO_COLLEGE, room: 'Science Hall 218', weekday: 5, period: 4 },
]

const PERIOD_NAMES = ['第一节', '第二节', '第三节', '第四节', '第五节']

/** The current-semester demo courses that have a Yanhe 2.0 twin. */
function enrolledCourses() {
  return demoCourses().filter((course) => TIMETABLE[course.id])
}

/** Epoch seconds for a Beijing wall-clock time on a `YYYY-MM-DD` day. */
function beijingEpoch(day: string, clock: string): number {
  const [y, m, d] = day.split('-').map(Number)
  const [hh, mm] = clock.split(':').map(Number)
  return Date.UTC(y, m - 1, d, hh - 8, mm) / 1000
}

/** Monday of week 1 of the demo term. */
function termStart(): string {
  const term = demoTerm()
  const firstDay = term.semester === 1 ? `${term.schoolYear}-09-01` : `${term.schoolYear + 1}-02-24`
  const monday = weekStartOf(firstDay)
  return monday < firstDay ? shiftDate(monday, 7) : monday
}

function weekNumberOf(day: string): number {
  const days = (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${termStart()}T00:00:00Z`)) / 86_400_000
  return Math.floor(days / 7) + 1
}

/** ISO weekday, 1 = Monday. */
const weekdayOf = (day: string) => ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1

function statusAt(startAt: number, endAt: number): Yanhe2SessionStatus {
  const now = Date.now() / 1000
  if (now >= endAt) return 'playable'
  if (now >= startAt) return 'live'
  return 'upcoming'
}

function sessionOn(
  day: string,
  slot: { courseId: string; title: string; teacher: string; college: string; room: string; period: number },
): Yanhe2CalendarSession {
  const period = YANHE2_TIMETABLE[slot.period - 1]
  const startAt = beijingEpoch(day, period.begin)
  const endAt = beijingEpoch(day, period.end)
  const lessons = `第${period.lessons[0]}-${period.lessons[1]}节`
  return {
    courseId: slot.courseId,
    // `3` + course + date: unique per course and day.
    subId: `3${slot.courseId}${day.replace(/-/g, '').slice(2)}`,
    title: slot.title,
    subTitle: `${day}${lessons}`,
    teacher: slot.teacher,
    room: slot.room,
    college: slot.college,
    courseCode: slot.courseId.startsWith('200') ? demoCourseNumber(yanhektIdOf(slot.courseId)) : '',
    startAt,
    endAt,
    status: statusAt(startAt, endAt),
  }
}

/** The account's own sessions on one day. */
function mySessionsOn(day: string): Yanhe2CalendarSession[] {
  if (weekNumberOf(day) < 1) return []
  const weekday = weekdayOf(day)
  return enrolledCourses()
    .flatMap((course) => (TIMETABLE[course.id] ?? [])
      .filter((slot) => slot.weekday === weekday)
      .map((slot) => sessionOn(day, {
        courseId: yanhe2IdOf(course.id),
        title: course.title,
        teacher: course.professor,
        college: DEMO_COLLEGE,
        room: course.room,
        period: slot.period,
      })))
    .sort((a, b) => a.startAt - b.startAt)
}

/** Every session on campus that day, mine included. */
function campusSessionsOn(day: string): Yanhe2CalendarSession[] {
  const weekday = weekdayOf(day)
  const others = CAMPUS_COURSES
    .filter((course) => course.weekday === weekday)
    .map((course) => sessionOn(day, {
      courseId: course.id,
      title: course.title,
      teacher: course.teacher,
      college: course.college,
      room: course.room,
      period: course.period,
    }))
  return [...mySessionsOn(day), ...others]
}

function termName(): string {
  const term = demoTerm()
  return `${schoolYearLabel(term.schoolYear)}-${term.semester}`
}

function courseRow(course: { id: string; title: string; professor: string }): Yanhe2Course {
  const term = demoTerm()
  return {
    courseId: yanhe2IdOf(course.id),
    title: course.title,
    teacher: course.professor,
    college: DEMO_COLLEGE,
    term: termName(),
    schoolYear: schoolYearLabel(term.schoolYear),
    semester: String(term.semester),
    courseCode: demoCourseNumber(course.id),
  }
}

/** Every session of a course from week 1 to the end of next week. */
function courseSessions(yanhe2Id: string): Yanhe2CalendarSession[] {
  const course = demoCourses().find((c) => yanhe2IdOf(c.id) === yanhe2Id)
  if (!course || !TIMETABLE[course.id]) return []
  const last = shiftDate(weekStartOf(beijingDate(Date.now())), 13)
  const rows: Yanhe2CalendarSession[] = []
  for (let day = termStart(); day <= last; day = shiftDate(day, 1)) {
    rows.push(...mySessionsOn(day).filter((s) => s.courseId === yanhe2Id))
  }
  return rows
}

function findSession(courseId: string, subId: string): Yanhe2CalendarSession | null {
  const course = courseSessions(courseId).find((s) => s.subId === subId)
  if (course) return course
  // A campus course from the Calendar: its date is in the id.
  const match = /^3(\d{6})(\d{2})(\d{2})(\d{2})$/.exec(subId)
  if (!match) return null
  const day = `20${match[2]}-${match[3]}-${match[4]}`
  return campusSessionsOn(day).find((s) => s.subId === subId) ?? null
}

const ok = <T>(data: T): Yanhe2ReadResult<T> => ({ kind: 'ok', data })

function demoTerms(): Yanhe2Term[] {
  const term = demoTerm()
  const previous = term.semester === 1
    ? { schoolYear: term.schoolYear - 1, semester: 2 as const }
    : { schoolYear: term.schoolYear, semester: 1 as const }
  return [term, previous].map((t, i) => ({
    id: 900 - i,
    name: `${schoolYearLabel(t.schoolYear)}-${t.semester}`,
    schoolYear: t.schoolYear,
    semester: t.semester,
    current: i === 0,
  }))
}

function yanhektCourse(yanhektId: string): CourseData | null {
  return demoRecordedCourses().data.find((c) => String(c.id) === yanhektId) ?? null
}

/** The Yanhe 2.0 session expiry the demo account reports: always a day ahead. */
export function demoYanhe2SessionExpiry(): number {
  return Date.now() + 24 * 60 * 60 * 1000
}

export function demoYanhe2Api(): Yanhe2ApiOverride {
  return {
    check: async () => 'signed_in',
    getJwt: async () => '',
    getProfile: async () => ({ userId: 100001, playSigningPhone: '13800138000' }),

    calendarDay: async (_account, query) => {
      const keyword = query.keyword?.trim().toLowerCase() ?? ''
      const sessions = campusSessionsOn(query.date).filter((s) =>
        !keyword || s.title.toLowerCase().includes(keyword) || s.teacher.toLowerCase().includes(keyword))
      const periods: Yanhe2CalendarPeriod[] = YANHE2_TIMETABLE.map((slot, i) => ({
        id: i + 1,
        name: PERIOD_NAMES[i],
        beginTime: slot.begin,
        endTime: slot.end,
        sessions: sessions.filter((s) => s.startAt === beijingEpoch(query.date, slot.begin)),
        loaded: true,
      }))
      return ok({ periods })
    },
    calendarWeek: async (_account, query) => {
      const days = []
      for (let day = query.startDate; day <= query.endDate; day = shiftDate(day, 1)) {
        days.push({ day, sessions: mySessionsOn(day) })
      }
      return ok(days)
    },

    myCourses: async () => ok(enrolledCourses().map(courseRow)),
    courseDetail: async (_account, query) => {
      const course = enrolledCourses().find((c) => yanhe2IdOf(c.id) === query.courseId)
      if (!course) return { kind: 'failed' }
      const detail: Yanhe2CourseDetail = { ...courseRow(course), sessions: courseSessions(query.courseId) }
      return ok(detail)
    },

    terms: async () => ok(demoTerms()),
    searchCourses: async (_account, query) => {
      const words = query.keyword.toLowerCase().split(/\s+/).filter(Boolean)
      const rows = demoCourses()
        .filter((c) => words.every((w) => c.title.toLowerCase().includes(w) || c.professor.toLowerCase().includes(w)))
        .map(courseRow)
      const start = (Math.max(1, query.page) - 1) * YANHE2_SEARCH_PAGE_SIZE
      return ok({ courses: rows.slice(start, start + YANHE2_SEARCH_PAGE_SIZE), total: rows.length })
    },

    findYanhektCourse: async (_account, query) => {
      const course = yanhektCourse(yanhektIdOf(query.courseId))
      return course ? { kind: 'ok', data: course } : { kind: 'no_match' }
    },
    findYanhe2Course: async (_account, query) => {
      const course = enrolledCourses().find((c) => c.id === String(query.courseId))
      return course ? { kind: 'ok', data: courseRow(course) } : { kind: 'no_match' }
    },

    playback: async (_account, query) => {
      const session = findSession(query.courseId, query.subId)
      if (!session) return { kind: 'failed' }
      if (session.status !== 'playable' && session.status !== 'live') {
        return { kind: 'not_playable', status: session.status }
      }
      const live = session.status === 'live'
      return ok({
        mode: live ? 'live' : 'recorded',
        title: session.title,
        subTitle: session.subTitle,
        teacher: session.teacher,
        room: session.room,
        startAt: session.startAt,
        endAt: session.endAt,
        duration: session.endAt - session.startAt,
        // No real media: the player paints the demo posters instead of loading these.
        streams: live
          ? [{ type: 'camera', format: 'hls', url: '' }]
          : [{ type: 'camera', format: 'hls', url: '' }, { type: 'screen', format: 'mp4', url: '' }],
        audioUrl: live ? '' : demoMicAudioDataUri(),
      })
    },
    slides: async (_account, query) => {
      const session = findSession(query.courseId, query.subId)
      if (!session || session.status !== 'playable' || !session.courseId.startsWith('200')) return ok([])
      return ok(Array.from({ length: 6 }, (_, i) => ({ seconds: 120 + i * 540, url: demoSlideDataUri(i) })))
    },
    transcript: async (_account, subId) => (subId.startsWith('3200') ? ok(demoTranscriptLines()) : ok([])),
    captionSync: async (_account, query) => (query.subId.startsWith('3200') ? { kind: 'ok', delay: 0 } : { kind: 'no_transcript' }),
  }
}
