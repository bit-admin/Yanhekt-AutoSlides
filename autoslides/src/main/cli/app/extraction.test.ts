import { describe, expect, it } from 'vitest';
import { extractionCutShort, extractionFailureOf, extractionStatusLine, extractionWords, planNotice, type ExtractionRow } from './extraction';

const row = (over: Partial<ExtractionRow> = {}): ExtractionRow => ({ state: 'extracting', progress: 42, slides_dir: null, post_processing: null, ...over });

describe('what the command line says about the extraction after a download', () => {
  it('says once that slides will follow, and why not only when asked to wait', () => {
    const plans = [
      { will_extract: true as const, post_process: false },
      { will_extract: false as const, reason: 'not_screen' as const },
      { will_extract: false as const, reason: 'extractor_not_ready' as const },
    ];
    expect(planNotice(plans, false)).toEqual(['Slides will be extracted after the download (--wait-extraction waits for them).']);
    expect(planNotice(plans, true)).toEqual([
      'Slides will be extracted after the download.',
      'No slides will be extracted for a screen recording: the C++ extractor is not installed or did not verify (Settings > Download & Playback).',
    ]);
    expect(planNotice([{ will_extract: false, reason: 'setting_off' }], false)).toEqual([]);
    expect(planNotice([{ will_extract: false, reason: 'not_screen' }], true)).toEqual(['No slides will be extracted: only screen recordings are extracted.']);
  });

  it('names the step and the post-processing phase', () => {
    expect(extractionWords(null)).toBe('-');
    expect(extractionWords(row())).toBe('extracting 42%');
    const pp = { state: 'running' as const, phase: 'duplicates' as const, done: 5, total: 40, removed: { duplicates: 1, excluded: 0, ai: 0 }, failed: 0, ai_cancellable: false, ai_cancel_requested: false };
    expect(extractionWords(row({ state: 'post_processing', post_processing: pp }))).toBe('removing duplicates 5/40');
    expect(extractionWords(row({ state: 'post_processing', post_processing: { ...pp, phase: 'ai', ai_cancel_requested: true } }))).toBe('AI filtering 5/40 (cancelling)');
    expect(extractionStatusLine(row({ state: 'pending' }), 'screen')).toBe('Waiting to extract slides (screen)…');
  });

  it('ends an extraction the renderer took with it, and leaves a settled one alone', () => {
    expect(extractionCutShort(row(), 'reloaded')).toMatchObject({ state: 'error', error: 'reloaded' });
    expect(extractionCutShort(row({ state: 'completed' }), 'reloaded')).toMatchObject({ state: 'completed' });
    expect(extractionCutShort(null, 'reloaded')).toBeNull();
  });

  it('fails with extraction_failed for an error or a cancel, never for slides that came', () => {
    expect(extractionFailureOf([{ label: 'a', extraction: row({ state: 'completed' }) }])).toBeUndefined();
    expect(extractionFailureOf([{ label: 'a', extraction: row({ state: 'cancelled' }) }])?.message).toBe('a: slide extraction was cancelled');
    const two = extractionFailureOf([
      { label: 'a', extraction: row({ state: 'error', error: 'x' }) },
      { label: 'b', extraction: row({ state: 'cancelled' }) },
    ]);
    expect(two?.code).toBe('extraction_failed');
    expect(two?.exit).toBe(1);
  });
});
