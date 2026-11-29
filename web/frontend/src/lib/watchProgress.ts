/**
 * Yanhekt server-side watch progress — pure domain.
 *
 * Yanhekt stores one watch position per account per recorded session:
 *
 * - `GET /v1/course/session?session_id=` **with a Bearer** carries `user_progress`,
 *   which is `[]` when this account never played the session and an object once it
 *   has. `progress_current` is the playhead, a decimal *string* of integer
 *   seconds. `progress_overall` beside it is not the recording's length (it
 *   is the furthest point the account has reached), so nothing reads it.
 * - `PUT /v1/course/session/user/progress` takes `{ session_id, seconds }`. The
 *   official player sends it while playing, always on a multiple of 5 seconds.
 *
 * Everything here is pure so it can be unit-tested without a browser, Vue or the
 * network; the effectful half lives in `composables/video/useWatchProgress.ts`.
 *
 * Copied from autoslides/src/shared/watchProgress.ts (drift group `watchProgress`)
 * — the rules must match the desktop app exactly, since both write the same
 * server-side position for the same account.
 */

export interface SessionWatchProgress {
  /** Playhead in seconds. */
  current: number;
}

/** The official site only ever reports multiples of this. */
export const PROGRESS_BUCKET_SECONDS = 5;

/** Below this, resuming is not worth the surprise — start at the beginning. */
export const MIN_RESUME_SECONDS = 10;

/** Within this of the end of the recording, it reopens at 0. */
export const END_MARGIN_SECONDS = 15;

/** Decimal string or number → finite seconds, else null. */
function toSeconds(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Read the `user_progress` field of a session-detail response.
 *
 * Returns null for every "no history" answer the API has: the `[]` an unwatched
 * session returns, a missing field, and anything whose numbers do not parse.
 */
export function parseUserProgress(raw: unknown): SessionWatchProgress | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const row = raw as Record<string, unknown>;
  const current = toSeconds(row.progress_current);
  if (current === null || current < 0) return null;

  return { current };
}

/**
 * Where playback should start given the server's position, or null for "the
 * beginning": a position in the first {@link MIN_RESUME_SECONDS}, or within
 * {@link END_MARGIN_SECONDS} of the end of the recording. `durationSeconds` is
 * the recording's own length; when it is unknown (0 or missing) only the low
 * bound applies.
 */
export function resumePositionFor(
  progress: SessionWatchProgress | null,
  durationSeconds?: number,
): number | null {
  if (!progress || progress.current < MIN_RESUME_SECONDS) return null;
  if (durationSeconds && durationSeconds > 0 && progress.current >= durationSeconds - END_MARGIN_SECONDS) return null;
  return progress.current;
}

/** How far a session list row says a lecture has been watched. */
export interface WatchState {
  /** 1–99 while part-way, 100 once finished. */
  percent: number;
  finished: boolean;
}

/**
 * What a session list shows for a saved position, by the same two margins as
 * {@link resumePositionFor}: nothing in the opening seconds (or with no
 * position or length), finished near the end, else the playhead as a percent.
 */
export function watchStateFor(currentSeconds: number | undefined, durationSeconds: number | undefined): WatchState | null {
  if (currentSeconds === undefined || currentSeconds < MIN_RESUME_SECONDS) return null;
  if (!durationSeconds || durationSeconds <= 0) return null;
  if (currentSeconds >= durationSeconds - END_MARGIN_SECONDS) return { percent: 100, finished: true };
  return { percent: Math.max(1, Math.floor((currentSeconds / durationSeconds) * 100)), finished: false };
}

/**
 * The value to report for a playhead: floored onto the 5-second grid the official
 * player uses, so our heartbeats are indistinguishable from its own.
 */
export function progressBucket(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.floor(seconds / PROGRESS_BUCKET_SECONDS) * PROGRESS_BUCKET_SECONDS;
}
