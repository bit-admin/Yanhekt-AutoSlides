import { describe, expect, it } from 'vitest';
import { playlistKindOf, playlistLabel, restoreProxiedPlaylist, upstreamOfProxyUrl } from './devPlaylist';

const BASE = encodeURIComponent('https://cvideo.example.yanhekt.cn/vod/a/b/');

describe('upstreamOfProxyUrl', () => {
  it('gives a Yanhekt segment back as the playlist wrote it, without the token', () => {
    expect(upstreamOfProxyUrl(`http://localhost:5123/recorded/720p_00001.ts?baseUrl=${BASE}&loginToken=secret`)).toBe('720p_00001.ts');
    expect(upstreamOfProxyUrl(`http://localhost:5123/live/seg%2012.ts?baseUrl=${BASE}`)).toBe('seg 12.ts');
  });

  it('gives a playlist route or Yanhe 2.0 link back as its upstream URL', () => {
    const upstream = 'https://aita.example.yanhekt.cn/video/x/index.m3u8';
    expect(upstreamOfProxyUrl(`http://localhost:5123/recorded?originalUrl=${encodeURIComponent(upstream)}&loginToken=secret`)).toBe(upstream);
    expect(upstreamOfProxyUrl(`http://localhost:5123/yanhe2?account=123&u=${encodeURIComponent(upstream)}`)).toBe(upstream);
  });

  it('drops credentials from an unknown local route and leaves other URLs alone', () => {
    expect(upstreamOfProxyUrl('http://localhost:5123/other?loginToken=secret&account=1&x=2')).toBe('/other?x=2');
    expect(upstreamOfProxyUrl('https://cvideo.example.yanhekt.cn/a.ts')).toBeNull();
    expect(upstreamOfProxyUrl('a.ts')).toBeNull();
  });
});

describe('restoreProxiedPlaylist', () => {
  it('rewrites media lines and URI attributes, keeping every other line', () => {
    const init = 'https://aita.example.yanhekt.cn/v/init.mp4';
    const text = [
      '#EXTM3U',
      '#EXT-X-TARGETDURATION:10',
      `#EXT-X-MAP:URI="http://localhost:1/yanhe2?account=9&u=${encodeURIComponent(init)}"`,
      '#EXTINF:10.0,',
      `http://localhost:1/recorded/s1.ts?baseUrl=${BASE}&loginToken=secret`,
      '',
      '#EXT-X-ENDLIST',
    ].join('\n');
    const restored = restoreProxiedPlaylist(text);
    expect(restored).toBe(['#EXTM3U', '#EXT-X-TARGETDURATION:10', `#EXT-X-MAP:URI="${init}"`, '#EXTINF:10.0,', 's1.ts', '', '#EXT-X-ENDLIST'].join('\n'));
    expect(restored).not.toMatch(/secret|account=|localhost/);
  });
});

describe('playlist names', () => {
  it('tells a multivariant playlist from a media one', () => {
    expect(playlistKindOf('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nlow.m3u8')).toBe('multivariant');
    expect(playlistKindOf('#EXTM3U\n#EXTINF:4,\na.ts')).toBe('media');
  });

  it('labels a playlist by its upstream file name', () => {
    const upstream = 'https://cvideo.example.yanhekt.cn/vod/a/720p.m3u8';
    expect(playlistLabel(`http://localhost:1/recorded?originalUrl=${encodeURIComponent(upstream)}&loginToken=x`)).toBe('720p.m3u8');
  });
});
