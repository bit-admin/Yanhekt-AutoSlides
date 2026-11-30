import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '@main/platform/apiClient';
import { plannedFile, resolveStreamUrl, streamsOf, type Lecture } from './downloadPlan';

vi.mock('@main/infra/logger', () => ({
  createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }),
  setLoggerConsoleMode: () => {},
}));

const lecture = (extra: Partial<Lecture> = {}, session: Partial<Lecture['session']> = {}): Lecture => ({
  course: { id: '70101', title: '课程' },
  session: {
    id: '1',
    session_id: '850101',
    video_id: '1',
    title: '第1讲',
    main_url: 'https://example.invalid/camera.m3u8',
    vga_url: 'https://example.invalid/screen.m3u8',
    ...session,
  } as Lecture['session'],
  ...extra,
});

const api = (answer: () => Promise<{ audioUrl?: string }>) => {
  const getVideoAssets = vi.fn(answer);
  return { client: { getVideoAssets } as unknown as ApiClient, getVideoAssets };
};

describe('download streams', () => {
  it('takes audio as its own stream, and both stays screen + camera', () => {
    const at = (stream: string) => streamsOf({ program: 'yhdl', positionals: [], options: { stream }, json: false });
    expect(at('audio')).toEqual(['audio']);
    expect(at('both')).toEqual(['screen', 'camera']);
  });

  it('names the mic stem .aac with the app\'s audio_ prefix', () => {
    expect(plannedFile('/out', lecture(), 'audio').filePath).toBe(path.join('/out', 'audio_课程_第1讲__c70101s850101.aac'));
    expect(plannedFile('/out', lecture(), 'screen').filePath).toBe(path.join('/out', 'screen_课程_第1讲__c70101s850101.mp4'));
  });
});

describe('resolveStreamUrl', () => {
  it('uses the lookup\'s answer, including "none", without asking again', async () => {
    const { client, getVideoAssets } = api(async () => ({ audioUrl: 'https://example.invalid/other.aac' }));
    expect(await resolveStreamUrl(lecture({ audioUrl: 'https://example.invalid/mic.aac' }), 'audio', client, '')).toBe('https://example.invalid/mic.aac');
    expect(await resolveStreamUrl(lecture({ audioUrl: '' }), 'audio', client, '')).toBe('');
    expect(getVideoAssets).not.toHaveBeenCalled();
  });

  it('uses a list row\'s mic, else asks by video id with the course', async () => {
    const { client, getVideoAssets } = api(async () => ({ audioUrl: 'https://example.invalid/asked.aac' }));
    expect(await resolveStreamUrl(lecture({}, { audio_url: 'https://example.invalid/row.aac' }), 'audio', client, 't')).toBe('https://example.invalid/row.aac');
    expect(getVideoAssets).not.toHaveBeenCalled();
    expect(await resolveStreamUrl(lecture(), 'audio', client, 't')).toBe('https://example.invalid/asked.aac');
    expect(getVideoAssets).toHaveBeenCalledWith('1', 't', { courseId: '70101', term: null });
  });

  it('reads a failed mic lookup as no mic', async () => {
    const { client } = api(async () => {
      throw new Error('offline');
    });
    expect(await resolveStreamUrl(lecture(), 'audio', client, '')).toBe('');
  });

  it('answers the video streams from the session', async () => {
    const { client } = api(async () => ({}));
    expect(await resolveStreamUrl(lecture(), 'camera', client, '')).toBe('https://example.invalid/camera.m3u8');
    expect(await resolveStreamUrl(lecture({}, { vga_url: '' }), 'screen', client, '')).toBe('');
  });
});
