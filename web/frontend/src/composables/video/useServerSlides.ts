// Server slides under the recorded Yanhekt player: the slides Yanhe 2.0
// detected on the same lecture's screen recording, as a gallery and as
// chapters to seek by. The lecture is joined across the two sites like the
// desktop app does it: the course by registrar number (`findYanhe2Twin`), the
// session by its scheduled start. The images are aita's public JPEGs, shown
// straight from aita; nothing is stored.
//
// Only with a Yanhe 2.0 session of the signed-in account; otherwise the state
// is `off` and the page offers no server view. Times are taken as they come:
// the Yanhe 2.0 screen clock and the Yanhekt video clock are treated as one
// (desktop owner ruling 2026-10-13).

import { computed, onUnmounted, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'
import type { SessionData } from '../../lib/api'
import { demoHooks } from '../../lib/demoRegistry'
import { identityKey } from '../../lib/identityKey'
import { getYanhe2CourseSessions, getYanhe2Slides } from '../../lib/yanhe2Api'
import { chaptersOf, gallerySlidesOf } from '../../lib/slideChapters'
import { pickYanhe2Session, type Yanhe2Slide } from '../../lib/yanhe2Slides'
import { authStore } from '../../stores/authStore'
import { findYanhe2Twin } from '../courseTwins'
import { storedEnrolledTwin } from '../enrolledCourses'
import { storedSubscribedTwin } from '../subscribedCourses'
import type { Course } from '../useCourseList'

/** Prefer the later chapter when currentTime is within this of a boundary. */
const ACTIVE_BOUNDARY_EPS = 0.12
/** HLS currentTime often lags until the seek lands — treat this as "we're there". */
const SEEK_CATCH_SEC = 0.6
const SEEK_PIN_TIMEOUT_MS = 20_000
/** A subscription's "no twin on Yanhe 2.0" is trusted this long (the sync's own recheck interval). */
const MISSING_TRUST_MS = 30 * 24 * 60 * 60 * 1000

/**
 * - `off`: nothing to ask (live, signed out of Yanhekt, no lecture yet).
 * - `signed_out`: a recording, but no live Yanhe 2.0 session of this account;
 *   the panel offers Sign In to Yanhe 2.0 in place of the switch.
 * - `not_found`: Yanhe 2.0 has no such course or session.
 * - `ready`: asked and answered; the list may be empty.
 */
export type ServerSlidesState = 'off' | 'signed_out' | 'loading' | 'ready' | 'not_found' | 'failed'

export type TwinAnswer = { kind: 'found'; courseId: string } | { kind: 'missing' } | { kind: 'unknown' }

/** Found and missing twins for this page, per Yanhe 2.0 session; no answer is not kept. */
const twinMemo = new Map<string, Promise<TwinAnswer>>()

/** The Yanhe 2.0 course a Yanhekt course is: what the stored lists know, else a search. */
export function yanhe2CourseOf(course: Course, token: string, jwt: string, owner: string, now: number): Promise<TwinAnswer> {
  const id = String(course.id)
  const subscribed = storedSubscribedTwin(id)
  const enrolled = storedEnrolledTwin(owner, id)
  const known = subscribed?.yanhe2Id || enrolled?.yanhe2Id
  if (known) return Promise.resolve({ kind: 'found', courseId: known })
  const missingAt = subscribed?.yanhe2MissingAt
  if (missingAt && now - missingAt < MISSING_TRUST_MS) return Promise.resolve({ kind: 'missing' })

  const key = `${identityKey(jwt)}:${id}`
  const kept = twinMemo.get(key)
  if (kept) return kept
  const number = ('number' in course ? (course as { number?: unknown }).number : undefined) ?? subscribed?.number ?? enrolled?.number
  const asked = findYanhe2Twin({ ...course, id, number: number as string | undefined }, token, jwt).then(
    (found): TwinAnswer => (found.kind === 'found' ? { kind: 'found', courseId: found.course.courseId } : found),
    (): TwinAnswer => ({ kind: 'unknown' }),
  )
  twinMemo.set(key, asked)
  void asked.then((answer) => {
    if (answer.kind === 'unknown') twinMemo.delete(key)
  })
  return asked
}

export function useServerSlides(opts: {
  /** False for live playback: only recordings have server slides. */
  enabled: MaybeRefOrGetter<boolean>
  course: MaybeRefOrGetter<Course | null>
  session: MaybeRefOrGetter<SessionData | null | undefined>
  currentTime: MaybeRefOrGetter<number>
}) {
  const state = ref<ServerSlidesState>('off')
  const slides = ref<Yanhe2Slide[]>([])
  /** The Yanhe 2.0 session this lecture is, once found; the transcript is asked for it. */
  const lecture = ref<{ courseId: string; subId: string; jwt: string } | null>(null)
  const chapters = computed(() => chaptersOf(slides.value))
  const gallerySlides = computed(() => gallerySlidesOf(slides.value))
  const hasChapters = computed(() => chapters.value.length > 0)

  /** The JWT of a live Yanhe 2.0 session of the signed-in account, else null. */
  const jwt = computed(() => {
    const session = authStore.yanhe2Session.value
    const owner = authStore.userId.value
    return session && owner && session.account === owner && session.expiresAt > Date.now() ? session.jwt : null
  })

  let loadGen = 0

  async function load(): Promise<void> {
    const gen = ++loadGen
    const course = toValue(opts.course)
    const session = toValue(opts.session)
    const token = authStore.token.value
    const key = jwt.value
    slides.value = []
    lecture.value = null
    clearSeekPin()
    if (!toValue(opts.enabled) || !course?.id || !session?.session_id || !token) {
      state.value = 'off'
      return
    }
    if (!key) {
      state.value = 'signed_out'
      return
    }
    state.value = 'loading'
    const stale = () => gen !== loadGen

    const twin = await yanhe2CourseOf(course, token, key, authStore.userId.value, Date.now())
    if (stale()) return
    if (twin.kind !== 'found') {
      state.value = twin.kind === 'missing' ? 'not_found' : 'failed'
      return
    }
    const sessions = await getYanhe2CourseSessions(key, twin.courseId)
    if (stale()) return
    if (sessions.kind !== 'ok') {
      state.value = 'failed'
      return
    }
    const sub = pickYanhe2Session(sessions.data, session.started_at)
    if (!sub) {
      state.value = 'not_found'
      return
    }
    lecture.value = { courseId: twin.courseId, subId: sub.subId, jwt: key }
    const listed = await getYanhe2Slides(key, twin.courseId, sub.subId)
    if (stale()) return
    if (listed.kind !== 'ok') {
      state.value = 'failed'
      return
    }
    let found = listed.data
    if (__DEMO__ && demoHooks.serverSlideImage) {
      const image = demoHooks.serverSlideImage
      found = await Promise.all(found.map(async (slide) => ({ ...slide, url: await image(slide.url) })))
      if (stale()) return
    }
    slides.value = found
    state.value = 'ready'
  }

  // ---------- chapter seek pin ----------

  const pinnedChapterId = ref<string | null>(null)
  const pendingSeekTime = ref<number | null>(null)
  let pinTimer: ReturnType<typeof setTimeout> | null = null
  const hasPendingSeek = computed(() => pendingSeekTime.value != null)

  function chapterIdAt(time: number): string | null {
    if (!Number.isFinite(time) || chapters.value.length === 0) return null
    const matchTime = time + ACTIVE_BOUNDARY_EPS
    for (const card of chapters.value) {
      const end =
        Number.isFinite(card.endTime) && card.endTime > card.startTime
          ? card.endTime
          : Number.POSITIVE_INFINITY
      if (matchTime >= card.startTime && matchTime < end) return card.id
    }
    const last = chapters.value[chapters.value.length - 1]
    if (last && time >= last.startTime) return last.id
    return null
  }

  const activeChapterId = computed(() => {
    if (pinnedChapterId.value) return pinnedChapterId.value
    return chapterIdAt(toValue(opts.currentTime))
  })

  function clearSeekPin(): void {
    if (pinTimer != null) {
      clearTimeout(pinTimer)
      pinTimer = null
    }
    pinnedChapterId.value = null
    pendingSeekTime.value = null
  }

  /** Freeze Watching on the clicked slide until media time actually lands there. */
  function pinSeek(time: number): void {
    pendingSeekTime.value = time
    pinnedChapterId.value = chapterIdAt(time)
    if (pinTimer != null) clearTimeout(pinTimer)
    pinTimer = setTimeout(() => {
      pinTimer = null
      clearSeekPin()
    }, SEEK_PIN_TIMEOUT_MS)
  }

  /** Real media time from the `<video>` element — not the displayed clock. */
  function noteMediaTime(time: number): void {
    const pending = pendingSeekTime.value
    if (pending == null || !Number.isFinite(time)) return
    if (Math.abs(time - pending) <= SEEK_CATCH_SEC) clearSeekPin()
  }

  watch(
    () => {
      const course = toValue(opts.course)
      const session = toValue(opts.session)
      return `${toValue(opts.enabled)}::${course?.id ?? ''}::${session?.session_id ?? ''}::${jwt.value ?? ''}`
    },
    () => void load(),
    { immediate: true },
  )

  onUnmounted(() => {
    loadGen += 1
    clearSeekPin()
  })

  return {
    state,
    lecture,
    slides,
    chapters,
    gallerySlides,
    hasChapters,
    activeChapterId,
    hasPendingSeek,
    pinSeek,
    clearSeekPin,
    noteMediaTime,
    reload: load,
  }
}

export type UseServerSlidesReturn = ReturnType<typeof useServerSlides>
