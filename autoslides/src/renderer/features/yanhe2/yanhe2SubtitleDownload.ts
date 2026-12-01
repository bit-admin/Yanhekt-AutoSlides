/**
 * Downloading a Yanhe 2.0 recording's transcript as subtitles, wired into the
 * download list the way saved slides are wired into Tasks.
 *
 * Main finds the same lecture on Yanhekt and names the file for it; the work
 * is a download row, so it queues, shows its outcome and can be retried like
 * a video. A lecture without a transcript adds no row and writes nothing; one
 * Yanhekt does not have is named with Yanhe 2.0's titles and no ids.
 *
 * Subtitles get the captions' timing, chosen in main (`yanhe2:subtitleShift`):
 * the fixed delay in that mode, otherwise the delay measured for the lecture
 * (kept once measured, so a lecture the player has had captions on answers at
 * once). A lecture whose delay cannot be measured gets a file only if the
 * student says Download Anyway, with Settings' fixed delay: one question per
 * lecture, or one for the whole list. `autoslides yanhe2 download --stream
 * subtitles` makes the same choice in main (`--fallback-delay` for anyway) and
 * adds its row through `queueYanhe2Subtitles`.
 */
import { reactive, ref } from 'vue'
import type { CliYanhe2SubtitleQueue } from '@common/cliControl'
import { lectureLabel } from '@common/lectureNaming'
import type { Yanhe2SubtitleRefusal } from '@common/yanhe2Subtitles'
import { i18n } from '@shared/i18n'
import { DownloadService, type DownloadQueueAddResult } from '@shared/services/downloadService'
import { createLogger } from '@shared/utils/logger'
import { yanhe2Bridge } from '@shared/services/yanhe2Bridge'

const log = createLogger('Yanhe2SubtitleDownload')

export interface Yanhe2SubtitleRequest {
  account: string
  /** aita course id. */
  courseId: string
  /** aita session id. */
  subId: string
}

type Asked =
  | { kind: 'added'; itemId: string }
  /** The download list already has these subtitles. */
  | { kind: 'already_queued' }
  /**
   * The lecture's caption delay could not be measured. Nothing was added;
   * `anyway` is its row with Settings' fixed delay, for Download Anyway.
   */
  | { kind: 'unmeasured'; anyway: CliYanhe2SubtitleQueue }
  /** Already being asked about. */
  | { kind: 'busy' }
  | { kind: Yanhe2SubtitleRefusal }

/** aita session ids being asked about right now. */
const asking = reactive(new Set<string>())
/** True while a whole course is being asked about. */
const addingAll = ref(false)

export function isPreparingYanhe2Subtitles(subId: string): boolean {
  return asking.has(subId)
}

export function isAddingAllYanhe2Subtitles(): boolean {
  return addingAll.value
}

const t = (key: string, named?: Record<string, unknown>): string =>
  named ? i18n.global.t(key, named) : i18n.global.t(key)

/** Said in a message box, like the session lists' other queue notices. */
function notify(message: string): void {
  void window.electronAPI.dialog?.showMessageBox?.({ type: 'info', message })
}

/** Ask whether to download unmeasured subtitles with the fixed delay. True for Download Anyway. */
async function confirmAnyway(message: string, detail: string, decline: string): Promise<boolean> {
  const answer = await window.electronAPI.dialog?.showMessageBox?.({
    type: 'question',
    message,
    detail,
    buttons: [decline, t('yanhe2Playback.downloadAnyway')],
    defaultId: 1,
    cancelId: 0,
    noLink: true,
  })
  return answer?.response === 1
}

/** Open Download, on that row when one is named. */
function showDownload(itemId?: string): void {
  window.dispatchEvent(new CustomEvent('switchToDownload', { detail: itemId }))
}

/** A lecture's subtitles row. The buttons here and `autoslides yanhe2 download` both add it this way. */
export function queueYanhe2Subtitles(request: CliYanhe2SubtitleQueue): DownloadQueueAddResult {
  const { account, courseId, subId, target, shift } = request
  const query = { courseId: String(courseId), subId: String(subId) }
  return DownloadService.addToQueue(
    {
      // Shown in the list. The file itself takes the screen download's stem (main names it).
      name: `subtitles_${lectureLabel(target.courseTitle, target.sessionTitle)}`,
      courseTitle: target.courseTitle,
      sessionTitle: target.sessionTitle,
      sessionId: target.sessionId,
      courseId: target.courseId,
      videoType: 'subtitles',
      // Which lecture it is when Yanhekt has no session (dedupe), and its
      // source in `autoslides downloads`. The runner below does the work.
      yanhe2: { account, ...query },
    },
    async (item) => {
      const result = await yanhe2Bridge().saveSubtitles(account, query, shift)
      if (result.kind !== 'ok') throw new Error(t(`yanhe2Playback.subtitlesRefused.${result.kind}`))
      item.filePath = result.filePath
    },
  )
}

/**
 * Check one lecture and, if its subtitles can be had, add the download row.
 */
async function ask(request: Yanhe2SubtitleRequest): Promise<Asked> {
  const { account, subId } = request
  if (asking.has(subId)) return { kind: 'busy' }
  asking.add(subId)
  // Plain strings only: nothing reactive crosses the bridge.
  const query = { courseId: request.courseId, subId }
  try {
    // Cheapest first: most refusals on a session list are a lecture with no transcript.
    const prepared = await yanhe2Bridge().prepareSubtitles(account, query)
    if (prepared.kind !== 'ok') return { kind: prepared.kind }

    const timing = await yanhe2Bridge().subtitleShift(account, query)
    if (timing.kind === 'timing_unknown') {
      return { kind: 'unmeasured', anyway: { account, ...query, target: prepared.target, shift: timing.fallback } }
    }
    if (timing.kind !== 'ok') return { kind: timing.kind }

    const added = queueYanhe2Subtitles({ account, ...query, target: prepared.target, shift: timing.shift })
    return added.added ? { kind: 'added', itemId: added.item.id } : { kind: 'already_queued' }
  } catch (error) {
    log.error('Yanhe 2.0 subtitle download could not be prepared:', error)
    return { kind: 'failed' }
  } finally {
    asking.delete(subId)
  }
}

/**
 * One lecture: a row in Download, or a message box saying why not. A lecture
 * that cannot be measured asks whether to download it anyway.
 */
export async function downloadYanhe2Subtitles(request: Yanhe2SubtitleRequest): Promise<void> {
  const asked = await ask(request)
  if (asked.kind === 'unmeasured') {
    const anyway = await confirmAnyway(
      t('yanhe2Playback.subtitlesUnmeasured'),
      t('yanhe2Playback.subtitlesUnmeasuredDetail', { seconds: asked.anyway.shift }),
      t('yanhe2Playback.cancel'),
    )
    if (!anyway) return
    const added = queueYanhe2Subtitles(asked.anyway)
    if (added.added) showDownload(added.item.id)
    else notify(t('yanhe2Playback.subtitlesAlreadyQueued'))
  }
  else if (asked.kind === 'added') showDownload(asked.itemId)
  else if (asked.kind === 'already_queued') notify(t('yanhe2Playback.subtitlesAlreadyQueued'))
  else if (asked.kind !== 'busy') notify(t(`yanhe2Playback.subtitlesRefused.${asked.kind}`))
}

/**
 * Every lecture of a list: each is checked in turn, the ones whose subtitles
 * can be had become download rows, and one message box says how many. Lectures
 * that cannot be measured are asked about together in that same box.
 */
export async function downloadAllYanhe2Subtitles(requests: Yanhe2SubtitleRequest[]): Promise<void> {
  if (addingAll.value || requests.length === 0) return
  addingAll.value = true
  let added = 0
  let stopped: Yanhe2SubtitleRefusal | null = null
  const unmeasured: CliYanhe2SubtitleQueue[] = []
  try {
    for (const request of requests) {
      const asked = await ask(request)
      if (asked.kind === 'added') {
        if (added === 0) showDownload()
        added++
      } else if (asked.kind === 'unmeasured') {
        unmeasured.push(asked.anyway)
      } else if (asked.kind === 'signed_out' || asked.kind === 'network') {
        // Not about this lecture: every later one would be turned down the same way.
        stopped = asked.kind
        break
      }
    }
  } finally {
    addingAll.value = false
  }

  if (unmeasured.length > 0 && !stopped) {
    const skipped = requests.length - added - unmeasured.length
    const detail = [
      added > 0 ? t('yanhe2Curriculum.subtitlesAllAdded', { count: added }) : '',
      skipped > 0 ? t('yanhe2Curriculum.subtitlesAllSkipped', { count: skipped }) : '',
      // Every row asked about had the same fixed delay.
      t('yanhe2Curriculum.subtitlesAllUnmeasuredDetail', { seconds: unmeasured[0].shift }),
    ].filter(Boolean).join('\n\n')
    const anyway = await confirmAnyway(
      t('yanhe2Curriculum.subtitlesAllUnmeasured', { count: unmeasured.length }),
      detail,
      t('yanhe2Curriculum.skip'),
    )
    if (!anyway) return
    for (const row of unmeasured) {
      if (!queueYanhe2Subtitles(row).added) continue
      if (added === 0) showDownload()
      added++
    }
    return
  }

  if (added === 0) {
    notify(stopped ? t(`yanhe2Playback.subtitlesRefused.${stopped}`) : t('yanhe2Curriculum.subtitlesAllNone'))
  } else if (added < requests.length) {
    notify(t('yanhe2Curriculum.subtitlesAllSome', { count: added, skipped: requests.length - added }))
  } else {
    notify(t('yanhe2Curriculum.subtitlesAllAdded', { count: added }))
  }
}
