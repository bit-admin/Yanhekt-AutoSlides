import { describe, it, expect } from 'vitest';
import {
  parseUserProgress,
  progressBucket,
  resumePositionFor,
  watchStateFor,
  END_MARGIN_SECONDS,
  MIN_RESUME_SECONDS,
} from './watchProgress';

describe('parseUserProgress', () => {
  it('treats the unwatched [] as no history', () => {
    expect(parseUserProgress([])).toBeNull();
  });

  it('treats a missing or non-object field as no history', () => {
    expect(parseUserProgress(undefined)).toBeNull();
    expect(parseUserProgress(null)).toBeNull();
    expect(parseUserProgress('2300')).toBeNull();
  });

  it('parses the decimal strings the API actually sends', () => {
    expect(parseUserProgress({
      id: '1', badge: '6100000002', session_id: 850101,
      progress_overall: '5936', progress_current: '2300', status: 0,
    })).toEqual({ current: 2300 });
  });

  it('accepts numbers as well as strings', () => {
    expect(parseUserProgress({ progress_current: 2300, progress_overall: 5936 }))
      .toEqual({ current: 2300 });
  });

  it('rejects rows whose playhead does not parse', () => {
    expect(parseUserProgress({ progress_current: 'n/a', progress_overall: '5936' })).toBeNull();
    expect(parseUserProgress({ progress_overall: '5936' })).toBeNull();
    expect(parseUserProgress({ progress_current: '-5' })).toBeNull();
  });
});

describe('resumePositionFor', () => {
  it('resumes at the playhead', () => {
    expect(resumePositionFor({ current: 2300 })).toBe(2300);
  });

  it('resumes when the playhead is also the furthest point reached', () => {
    expect(resumePositionFor(parseUserProgress({ progress_current: '3490', progress_overall: '3490' }))).toBe(3490);
  });

  it('starts over for a position in the opening seconds', () => {
    expect(resumePositionFor({ current: 2 })).toBeNull();
    expect(resumePositionFor({ current: MIN_RESUME_SECONDS })).toBe(MIN_RESUME_SECONDS);
  });

  it('starts over within the end margin of the recording', () => {
    expect(resumePositionFor({ current: 5936 - END_MARGIN_SECONDS }, 5936)).toBeNull();
    expect(resumePositionFor({ current: 5936 - END_MARGIN_SECONDS - 1 }, 5936)).toBe(5936 - END_MARGIN_SECONDS - 1);
  });

  it('passes null through', () => {
    expect(resumePositionFor(null)).toBeNull();
  });
});

describe('progressBucket', () => {
  it('floors onto the 5-second grid the official player uses', () => {
    expect(progressBucket(0)).toBe(0);
    expect(progressBucket(4.9)).toBe(0);
    expect(progressBucket(5)).toBe(5);
    expect(progressBucket(2304.6)).toBe(2300);
  });

  it('is 0 for nonsense input', () => {
    expect(progressBucket(-12)).toBe(0);
    expect(progressBucket(NaN)).toBe(0);
    expect(progressBucket(Infinity)).toBe(0);
  });
});

describe('watchStateFor', () => {
  it('shows nothing without a position worth resuming or a length', () => {
    expect(watchStateFor(undefined, 5936)).toBeNull();
    expect(watchStateFor(MIN_RESUME_SECONDS - 1, 5936)).toBeNull();
    expect(watchStateFor(2300, 0)).toBeNull();
  });

  it('shows the playhead as a percent, at least 1', () => {
    expect(watchStateFor(2968, 5936)).toEqual({ percent: 50, finished: false });
    expect(watchStateFor(MIN_RESUME_SECONDS, 5936)).toEqual({ percent: 1, finished: false });
  });

  it('is finished within the end margin', () => {
    expect(watchStateFor(5936 - END_MARGIN_SECONDS, 5936)).toEqual({ percent: 100, finished: true });
    expect(watchStateFor(5936 - END_MARGIN_SECONDS - 1, 5936)).toEqual({ percent: 99, finished: false });
  });
});
