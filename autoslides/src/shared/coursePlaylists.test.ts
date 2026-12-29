import { describe, expect, it } from 'vitest';
import type { CloudCourse } from './courseCloud';
import {
  cleanPlaylistName,
  decodePlaylistNote,
  encodeDeletedTitle,
  encodeListTitle,
  encodePlaylistCourseTitle,
  newPlaylistId,
  PLAYLIST_NAME_MAX,
} from './coursePlaylists';

// Fabricated ids and names.
const ID = 'tk0001abc';
const course = (over: Partial<CloudCourse> = {}): CloudCourse => ({
  yanhektId: '70101', yanhe2Id: '900001', school_year: '2026-2027', semester: '1', number: '100000001', title: '泛函分析', ...over,
});

describe('playlist note titles', () => {
  it('round-trips a playlist, a deletion and a course', () => {
    expect(decodePlaylistNote(encodeListTitle(ID, '数学 | 大三'))).toEqual({ kind: 'list', playlistId: ID, name: '数学 | 大三' });
    expect(decodePlaylistNote(encodeDeletedTitle(ID))).toEqual({ kind: 'deleted', playlistId: ID });
    expect(decodePlaylistNote(encodePlaylistCourseTitle(ID, 2048, course()) as string))
      .toEqual({ kind: 'course', playlistId: ID, position: 2048, course: course() });
  });

  it('drops the number before the course title, and never cuts the title', () => {
    const title = '高'.repeat(24);
    const text = encodePlaylistCourseTitle(ID, 102400, course({ title })) as string;
    expect(text.length).toBeLessThanOrEqual(80);
    expect(decodePlaylistNote(text)).toMatchObject({ course: { title, number: '' } });

    const long = encodePlaylistCourseTitle(ID, 102400, course({ title: '高'.repeat(60) })) as string;
    expect(decodePlaylistNote(long)).toMatchObject({ course: { title: '', number: '100000001' } });
  });

  it('fits the longest name', () => {
    expect(encodeListTitle(newPlaylistId(), 'x'.repeat(PLAYLIST_NAME_MAX)).length).toBeLessThanOrEqual(80);
  });

  it('refuses a course without a valid id, and other notes', () => {
    expect(encodePlaylistCourseTitle(ID, 1, course({ yanhektId: '', yanhe2Id: '' }))).toBeNull();
    for (const text of ['', '我的笔记', 'AS1|70101||||泛函分析', 'ASP1|L|x|name', `ASP1|C|${ID}|!|1|||||`, `ASP1|X|${ID}|a`]) {
      expect(decodePlaylistNote(text)).toBeNull();
    }
  });

  it('makes ids that sort by creation and names of one line', () => {
    expect(newPlaylistId(1_800_000_000_000, () => 0.99) < newPlaylistId(1_800_000_001_000, () => 0)).toBe(true);
    expect(cleanPlaylistName('  数学\n 专业 ')).toBe('数学 专业');
  });
});
