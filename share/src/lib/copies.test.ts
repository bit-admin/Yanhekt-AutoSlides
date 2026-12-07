import { describe, expect, it } from 'vitest';
import { decodeSharePayload, encodeSharePayload, encodeShareTimeline } from './shareLink';
import { exportSlideFilenames, timelineFromSharePayload } from './shareTimeline';

// Values these copies must keep in step with the desktop app.

describe('exportSlideFilenames', () => {
  it('numbers slides like the desktop export and zip.ts', () => {
    expect(exportSlideFilenames(0)).toEqual([]);
    expect(exportSlideFilenames(2)).toEqual(['Slide_001.png', 'Slide_002.png']);
    expect(exportSlideFilenames(1000)[999]).toBe('Slide_1000.png');
  });
});

describe('timelineFromSharePayload', () => {
  it('rebuilds canonical + duplicate events from a link with a timeline', () => {
    const fragment = encodeSharePayload({
      v: 4,
      c: '1',
      s: '2',
      p: '2026/6',
      h: ['a'.repeat(32), 'b'.repeat(32)],
      t: encodeShareTimeline([[0, 10], [1, 20], [0, 30]]),
    });
    const payload = decodeSharePayload(fragment);
    expect(payload).not.toBeNull();
    const tl = timelineFromSharePayload(payload!);
    expect(tl?.events.map((e) => e.initialFile)).toEqual(['Slide_001.png', 'Slide_002.png', 'Slide_001.png']);
    expect(Object.values(tl!.resolutions).map((r) => r.state)).toEqual(['canonical', 'canonical', 'duplicate']);
  });
});
