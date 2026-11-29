import { describe, expect, it } from 'vitest';
import { parseYanhe2Transcript, transcriptIndexAt, transcriptLineAt } from './yanhe2Transcript';

describe('the Yanhe 2.0 transcript', () => {
  it('reads all_content in time order, giving a zero-length line a second', () => {
    const body = {
      code: 0,
      list: [{ all_content: [
        { BeginSec: 9, EndSec: 9, Text: ' later ' },
        { BeginSec: 2, EndSec: 5, Text: 'first' },
        { BeginSec: 3, EndSec: 4, Text: '' },
      ] }],
    };
    expect(parseYanhe2Transcript(body)).toEqual([
      { begin: 2, end: 5, text: 'first' },
      { begin: 9, end: 10, text: 'later' },
    ]);
  });

  it('treats code 10002 as no transcript and any other code as no answer', () => {
    expect(parseYanhe2Transcript({ code: 10002 })).toEqual([]);
    expect(parseYanhe2Transcript({ code: 1 })).toBeNull();
  });

  it('holds the row through a pause but not the caption', () => {
    const lines = [{ begin: 2, end: 5, text: 'a' }, { begin: 9, end: 10, text: 'b' }];
    expect(transcriptIndexAt(lines, 1)).toBe(-1);
    expect(transcriptIndexAt(lines, 7)).toBe(0);
    expect(transcriptLineAt(lines, 7)).toBeNull();
    expect(transcriptLineAt(lines, 9.5)?.text).toBe('b');
  });
});
