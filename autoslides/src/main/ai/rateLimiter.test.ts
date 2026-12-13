import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RateLimiter, type RateLimiterSettings } from './rateLimiter';

const OPEN: RateLimiterSettings = { maxConcurrent: 100, minTime: 0, perWindow: 100, windowMs: 60_000 };

/** A task that records its start time and finishes when told to. */
function controlled() {
  const starts: number[] = [];
  const finishers: Array<() => void> = [];
  const task = () =>
    new Promise<number>((resolve) => {
      starts.push(Date.now());
      const n = starts.length;
      finishers.push(() => resolve(n));
    });
  return { starts, finishers, task };
}

/** Let resolved promises run without moving the clock. */
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('RateLimiter', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs no more than maxConcurrent at once, in order', async () => {
    const limiter = new RateLimiter({ ...OPEN, maxConcurrent: 2 });
    const { starts, finishers, task } = controlled();
    const results = [limiter.schedule(task), limiter.schedule(task), limiter.schedule(task)];
    await flush();
    expect(starts).toHaveLength(2);
    expect(limiter.pending).toBe(1);

    finishers[0]();
    await flush();
    expect(starts).toHaveLength(3);
    finishers[1]();
    finishers[2]();
    await expect(Promise.all(results)).resolves.toEqual([1, 2, 3]);
  });

  it('spaces starts by minTime', async () => {
    const limiter = new RateLimiter({ ...OPEN, minTime: 6000 });
    const { starts, task } = controlled();
    void limiter.schedule(task);
    void limiter.schedule(task);
    void limiter.schedule(task);
    await flush();
    expect(starts).toEqual([1_000_000]);

    await vi.advanceTimersByTimeAsync(5999);
    expect(starts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(starts).toEqual([1_000_000, 1_006_000]);
    await vi.advanceTimersByTimeAsync(6000);
    expect(starts).toEqual([1_000_000, 1_006_000, 1_012_000]);
  });

  it('holds starts past perWindow until the window passes, and reports it once', async () => {
    const onDepleted = vi.fn();
    const limiter = new RateLimiter({ ...OPEN, perWindow: 2 }, { onDepleted });
    const { starts, finishers, task } = controlled();
    for (let i = 0; i < 5; i++) void limiter.schedule(task);
    await flush();
    finishers.forEach((finish) => finish());
    await flush();
    expect(starts).toHaveLength(2);
    expect(onDepleted).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(59_999);
    expect(starts).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(starts).toHaveLength(4);
    expect(starts.slice(2)).toEqual([1_060_000, 1_060_000]);
    expect(onDepleted).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(starts).toHaveLength(5);
  });

  it('gives a full allowance after idle windows, with no timer while idle', async () => {
    const limiter = new RateLimiter({ ...OPEN, perWindow: 1 });
    const { starts, task } = controlled();
    void limiter.schedule(task);
    await flush();
    expect(vi.getTimerCount()).toBe(0);

    vi.setSystemTime(1_000_000 + 10 * 60_000 + 5);
    void limiter.schedule(task);
    await flush();
    expect(starts).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('applies new settings to waiting tasks and restores the allowance', async () => {
    const limiter = new RateLimiter({ ...OPEN, perWindow: 1 });
    const { starts, finishers, task } = controlled();
    void limiter.schedule(task);
    void limiter.schedule(task);
    void limiter.schedule(task);
    await flush();
    finishers[0]();
    await flush();
    expect(starts).toHaveLength(1);

    limiter.update({ ...OPEN, perWindow: 5 });
    await flush();
    expect(starts).toHaveLength(3);
  });

  it('passes a task failure to its caller and carries on', async () => {
    const limiter = new RateLimiter({ ...OPEN, maxConcurrent: 1 });
    const failing = limiter.schedule(async () => {
      throw new Error('boom');
    });
    const next = limiter.schedule(async () => 'ok');
    await expect(failing).rejects.toThrow('boom');
    await expect(next).resolves.toBe('ok');
  });

  it('turns unusable settings into ones that still let work through', async () => {
    const limiter = new RateLimiter({ maxConcurrent: 0, minTime: -5, perWindow: Number.NaN, windowMs: 0 });
    await expect(limiter.schedule(async () => 1)).resolves.toBe(1);
  });
});
