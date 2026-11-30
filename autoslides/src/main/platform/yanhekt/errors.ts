/**
 * A lookup that Yanhekt answered: the id does not exist, or the session has no
 * recording yet. Anything else (network, auth, upstream down) stays a plain
 * Error. The message is the same one the app always showed.
 */
export class YanhektLookupError extends Error {
  constructor(
    message: string,
    /**
     * `expired`: Yanhekt no longer serves this session by id and its course
     * list could not stand in. `auth_required`: it could, but needs a token.
     */
    readonly kind: 'not_found' | 'no_recording' | 'expired' | 'auth_required',
  ) {
    super(message);
    this.name = 'YanhektLookupError';
  }
}

/**
 * `12121028` 课程已过期 (since 2026-11-02, number or string): earlier terms'
 * course detail (`/v1/course`), session detail (`/v1/course/session`),
 * `/v1/video` and `/v2` session list refuse with it, with or without a token.
 * The signed-in `/v1` session list still answers, with playback URLs, mic
 * URLs and watch positions.
 */
export function isExpiredCode(code: unknown): boolean {
  return String(code) === '12121028';
}

/** A refusal with {@link isExpiredCode}, or one this app knew was coming and did not ask for. */
export class CourseExpiredError extends Error {}
