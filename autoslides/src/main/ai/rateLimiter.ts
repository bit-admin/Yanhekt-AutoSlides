/**
 * First-in, first-out limiter for AI requests. Three limits apply to every
 * start:
 *
 * - `maxConcurrent` tasks run at once;
 * - starts are at least `minTime` ms apart;
 * - at most `perWindow` starts in each `windowMs` window. Windows are counted
 *   from when the limiter was made (or last updated), and a window that has
 *   passed gives back the full allowance.
 *
 * No timer runs while nothing waits: windows are worked out from the clock when
 * a task asks to start, and a timer is set only to wake a waiting task.
 */

export interface RateLimiterSettings {
  maxConcurrent: number;
  minTime: number;
  perWindow: number;
  windowMs: number;
}

export interface RateLimiterOptions {
  /** Called once each time the window's allowance runs out while tasks wait. */
  onDepleted?: () => void;
}

/** Remote and stored settings are not trusted: no limit may stop the queue for good. */
function sanitize(settings: RateLimiterSettings): RateLimiterSettings {
  const atLeast = (value: number, min: number, fallback: number) =>
    Number.isFinite(value) ? Math.max(min, Math.floor(value)) : fallback;
  return {
    maxConcurrent: atLeast(settings.maxConcurrent, 1, 1),
    minTime: atLeast(settings.minTime, 0, 0),
    perWindow: atLeast(settings.perWindow, 1, 1),
    windowMs: atLeast(settings.windowMs, 1, 60_000),
  };
}

export class RateLimiter {
  private settings: RateLimiterSettings;
  private readonly onDepleted?: () => void;
  private readonly waiting: Array<() => void> = [];
  private running = 0;
  private lastStart = Number.NEGATIVE_INFINITY;
  private windowStart: number;
  private allowance: number;
  private depletedReported = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(settings: RateLimiterSettings, options: RateLimiterOptions = {}) {
    this.settings = sanitize(settings);
    this.onDepleted = options.onDepleted;
    this.windowStart = Date.now();
    this.allowance = this.settings.perWindow;
  }

  /**
   * New limits for tasks that have not started; running tasks finish as they
   * are. The window starts again with its full allowance.
   */
  update(settings: RateLimiterSettings): void {
    this.settings = sanitize(settings);
    this.windowStart = Date.now();
    this.allowance = this.settings.perWindow;
    this.depletedReported = false;
    this.clearTimer();
    this.pump();
  }

  /** Run `task` when the limits allow; settles with its result. */
  schedule<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.waiting.push(() => {
        this.running += 1;
        Promise.resolve()
          .then(task)
          .then(resolve, reject)
          .finally(() => {
            this.running -= 1;
            this.pump();
          });
      });
      this.pump();
    });
  }

  /** Tasks waiting to start (for tests and logs). */
  get pending(): number {
    return this.waiting.length;
  }

  private pump(): void {
    // A set timer will call pump again; until then nothing can start.
    if (this.timer !== null) return;
    while (this.waiting.length > 0) {
      // A finishing task calls pump, so no timer is needed for this limit.
      if (this.running >= this.settings.maxConcurrent) return;

      const now = Date.now();
      this.refill(now);
      if (this.allowance <= 0) {
        if (!this.depletedReported) {
          this.depletedReported = true;
          this.onDepleted?.();
        }
        this.wakeIn(this.windowStart + this.settings.windowMs - now);
        return;
      }
      const gap = this.lastStart + this.settings.minTime - now;
      if (gap > 0) {
        this.wakeIn(gap);
        return;
      }

      this.allowance -= 1;
      this.lastStart = now;
      this.waiting.shift()!();
    }
  }

  private refill(now: number): void {
    const elapsed = now - this.windowStart;
    if (elapsed < this.settings.windowMs) return;
    this.windowStart += Math.floor(elapsed / this.settings.windowMs) * this.settings.windowMs;
    this.allowance = this.settings.perWindow;
    this.depletedReported = false;
  }

  private wakeIn(ms: number): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      this.pump();
    }, Math.max(0, ms));
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    clearTimeout(this.timer);
    this.timer = null;
  }
}
