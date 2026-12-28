import { describe, expect, it, vi } from 'vitest';

vi.mock('@main/infra/logger', () => ({
  createLogger: () => ({ debug() {}, info() {}, warn() {}, error() {} }),
}));

import { resolveUrl } from './urlHelpers';

describe('resolveUrl', () => {
  it('resolves absolute, root-relative and sibling segment names against the playlist', () => {
    const base = 'https://media.example/vod/a/playlist.m3u8';
    expect(resolveUrl(base, 'https://cdn.example/seg.ts')).toBe('https://cdn.example/seg.ts');
    expect(resolveUrl(base, '/vod/seg.ts')).toBe('https://media.example/vod/seg.ts');
    expect(resolveUrl(base, 'seg.ts')).toBe('https://media.example/vod/a/seg.ts');
  });

  it('handles protocol-relative hosts, parent segments and query-only references', () => {
    const base = 'https://media.example/vod/a/playlist.m3u8?token=old';
    expect(resolveUrl(base, '//cdn.example/seg.ts')).toBe('https://cdn.example/seg.ts');
    expect(resolveUrl(base, '../b/seg.ts')).toBe('https://media.example/vod/b/seg.ts');
    expect(resolveUrl(base, '?token=new')).toBe('https://media.example/vod/a/playlist.m3u8?token=new');
  });
});
