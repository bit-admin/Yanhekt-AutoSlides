import { describe, expect, it } from 'vitest';
import { isContainedRelativePath, parseHelperCurrent, parseHelperManifest } from './manifest';

const BASE = 'https://github.com/bit-admin/AutoSlides-Extractor/releases/download/v2.2.0/';
const entry = (file: string, format = 'tar.gz', executable = 'AutoSlidesExtractorHelper/AutoSlidesExtractorHelper') => ({
  file,
  url: `${BASE}${file}`,
  size: 13048098,
  sha256: '2cc7015f2af9d3473b408bf9a6b057cd4148b1ee61b5c8420cd93945f0ae7b86',
  format,
  executable,
});

// The shape of the v2.2.0 release's manifest.
const manifest = () => ({
  schemaVersion: 1,
  name: 'AutoSlidesExtractorHelper',
  version: '2.2.0',
  tag: 'v2.2.0',
  cliSchemaVersion: 1,
  platforms: {
    'darwin-arm64': entry('AutoSlidesExtractorHelper-2.2.0-macOS-arm64.tar.gz'),
    'linux-x64': entry('AutoSlidesExtractorHelper-2.2.0-Linux-x86_64.tar.gz'),
    'win32-x64': entry('AutoSlidesExtractorHelper-2.2.0-Windows-x64.zip', 'zip', 'AutoSlidesExtractorHelper/AutoSlidesExtractorHelper.exe'),
  } as Record<string, Record<string, unknown>>,
});

describe('parseHelperManifest', () => {
  it("picks this platform's build", () => {
    const result = parseHelperManifest(manifest(), 'win32-x64');
    expect(result).toEqual({
      ok: true,
      release: expect.objectContaining({
        version: '2.2.0',
        format: 'zip',
        executable: 'AutoSlidesExtractorHelper/AutoSlidesExtractorHelper.exe',
        releaseUrl: 'https://github.com/bit-admin/AutoSlides-Extractor/releases/tag/v2.2.0',
      }),
    });
  });

  it('reports a platform with no build as unsupported, not as an error', () => {
    expect(parseHelperManifest(manifest(), 'darwin-x64')).toEqual({ ok: false, unsupported: true, version: '2.2.0', tag: 'v2.2.0' });
  });

  it('refuses a CLI schema this app does not read', () => {
    const m = { ...manifest(), cliSchemaVersion: 2 };
    expect(parseHelperManifest(m, 'darwin-arm64')).toMatchObject({ ok: false, error: expect.stringContaining('cliSchemaVersion') });
  });

  it.each([
    ['an archive from another host', { url: 'https://example.com/x.tar.gz' }],
    ['an archive from another tag', { url: `${BASE.replace('v2.2.0', 'v2.1.0')}AutoSlidesExtractorHelper-2.2.0-macOS-arm64.tar.gz` }],
    ['a url that does not end in the file name', { file: 'other.tar.gz' }],
    ['a bad sha256', { sha256: 'abc' }],
    ['a zero size', { size: 0 }],
    ['an unknown format', { format: '7z' }],
    ['a format the name does not have', { format: 'zip' }],
    ['an executable outside the folder', { executable: '../evil' }],
    ['an absolute executable', { executable: '/bin/sh' }],
  ])('refuses %s', (_label, patch) => {
    const m = manifest();
    Object.assign(m.platforms['darwin-arm64'], patch);
    expect(parseHelperManifest(m, 'darwin-arm64')).toMatchObject({ ok: false, error: expect.any(String) });
  });

  it('refuses something that is not a helper manifest', () => {
    expect(parseHelperManifest({ ...manifest(), name: 'Other' })).toMatchObject({ ok: false });
    expect(parseHelperManifest({ ...manifest(), schemaVersion: 2 })).toMatchObject({ ok: false });
    expect(parseHelperManifest('nope')).toMatchObject({ ok: false });
  });
});

describe('isContainedRelativePath', () => {
  it.each(['a', 'a/b', 'AutoSlidesExtractorHelper/AutoSlidesExtractorHelper.exe'])('accepts %s', (p) => {
    expect(isContainedRelativePath(p)).toBe(true);
  });
  it.each(['', '/a', 'C:/a', 'a\\b', 'a/../b', './a', 'a//b'])('refuses %s', (p) => {
    expect(isContainedRelativePath(p)).toBe(false);
  });
});

describe('parseHelperCurrent', () => {
  it('reads a good record and drops a bad one', () => {
    expect(parseHelperCurrent({ version: '2.2.0', executable: 'a/b' })).toEqual({ version: '2.2.0', executable: 'a/b' });
    expect(parseHelperCurrent({ version: '../x', executable: 'a/b' })).toBeNull();
    expect(parseHelperCurrent({ version: '2.2.0', executable: '../b' })).toBeNull();
    expect(parseHelperCurrent(null)).toBeNull();
  });
});
