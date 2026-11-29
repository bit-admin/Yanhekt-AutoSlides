// The release manifest of AutoSlides Extractor Helper, the extraction-only
// build of AutoSlides Extractor that this app downloads, updates and runs.
// Format: installer/helper/README.md in the AutoSlides-Extractor repository.
// Pure: nothing here touches the network or the disk.

import { EXTRACTOR_RELEASES_URL } from '@common/serviceUrls';

/** The newest published manifest; drafts and pre-releases are never "latest". */
export const HELPER_MANIFEST_URL =
  `${EXTRACTOR_RELEASES_URL}/latest/download/AutoSlidesExtractorHelper-manifest.json`;
/** Every archive comes from a versioned release download of the repository. */
const HELPER_DOWNLOAD_PREFIX = `${EXTRACTOR_RELEASES_URL}/download/`;

/** The NDJSON `v` this app reads. A helper with any other is not installed. */
export const SUPPORTED_CLI_SCHEMA = 1;
const SUPPORTED_MANIFEST_SCHEMA = 1;

export interface HelperRelease {
  version: string;
  tag: string;
  cliSchemaVersion: number;
  /** Release page of this version (the manifest has no release notes). */
  releaseUrl: string;
  file: string;
  url: string;
  size: number;
  sha256: string;
  format: 'tar.gz' | 'zip';
  /** Relative to the folder the archive is unpacked into, `/`-separated. */
  executable: string;
}

export type ManifestResult =
  | { ok: true; release: HelperRelease }
  /** The manifest is fine but has no build for this platform. */
  | { ok: false; unsupported: true; version: string; tag: string }
  | { ok: false; unsupported?: false; error: string };

/** Node's `${process.platform}-${process.arch}`, the manifest's platform key. */
export function helperPlatformKey(platform: string = process.platform, arch: string = process.arch): string {
  return `${platform}-${arch}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const VERSION = /^\d+\.\d+\.\d+$/;
const SHA256 = /^[0-9a-f]{64}$/;

/**
 * A relative path that stays inside the folder it is resolved against:
 * no absolute path, drive letter, backslash, `.` or `..` segment.
 */
export function isContainedRelativePath(value: string): boolean {
  if (!value || value.includes('\\') || value.includes('\0') || value.startsWith('/') || /^[A-Za-z]:/.test(value)) {
    return false;
  }
  return value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

/**
 * Reads the manifest and picks this platform's build. Everything the install
 * relies on is checked here, so the installer never acts on a field it has
 * not seen: the archive must be a versioned release download of the
 * repository, named as the manifest says, with its size and SHA-256.
 */
export function parseHelperManifest(raw: unknown, platformKey: string = helperPlatformKey()): ManifestResult {
  const fail = (error: string): ManifestResult => ({ ok: false, error: `Invalid helper manifest: ${error}` });
  if (!isObject(raw)) return fail('not an object');
  if (raw.schemaVersion !== SUPPORTED_MANIFEST_SCHEMA) return fail(`unsupported schemaVersion ${String(raw.schemaVersion)}`);
  if (raw.name !== 'AutoSlidesExtractorHelper') return fail('wrong name');
  const version = raw.version;
  if (typeof version !== 'string' || !VERSION.test(version)) return fail('bad version');
  const tag = typeof raw.tag === 'string' && raw.tag ? raw.tag : `v${version}`;
  if (raw.cliSchemaVersion !== SUPPORTED_CLI_SCHEMA) {
    return fail(`cliSchemaVersion ${String(raw.cliSchemaVersion)} is not supported by this version of AutoSlides`);
  }
  if (!isObject(raw.platforms)) return fail('no platforms');
  const entry = raw.platforms[platformKey];
  if (entry === undefined) return { ok: false, unsupported: true, version, tag };
  if (!isObject(entry)) return fail(`bad entry for ${platformKey}`);

  const { file, url, size, sha256, format, executable } = entry;
  if (typeof file !== 'string' || !/^[A-Za-z0-9._-]+$/.test(file)) return fail('bad file name');
  if (typeof url !== 'string' || !url.startsWith(HELPER_DOWNLOAD_PREFIX)) return fail('archive is not a release download of the repository');
  if (url !== `${HELPER_DOWNLOAD_PREFIX}${tag}/${file}`) return fail('archive address does not match its tag and file name');
  if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) return fail('bad size');
  if (typeof sha256 !== 'string' || !SHA256.test(sha256.toLowerCase())) return fail('bad sha256');
  if (format !== 'tar.gz' && format !== 'zip') return fail(`unsupported format ${String(format)}`);
  if (format === 'tar.gz' ? !file.endsWith('.tar.gz') : !file.endsWith('.zip')) return fail('file name does not match its format');
  if (typeof executable !== 'string' || !isContainedRelativePath(executable)) return fail('bad executable path');

  return {
    ok: true,
    release: {
      version,
      tag,
      cliSchemaVersion: SUPPORTED_CLI_SCHEMA,
      releaseUrl: `${EXTRACTOR_RELEASES_URL}/tag/${tag}`,
      file,
      url,
      size,
      sha256: sha256.toLowerCase(),
      format,
      executable,
    },
  };
}

/** The record of the installed copy, `extractor-helper/current.json`. */
export interface HelperCurrent {
  version: string;
  executable: string;
}

export function parseHelperCurrent(raw: unknown): HelperCurrent | null {
  if (!isObject(raw)) return null;
  const { version, executable } = raw;
  if (typeof version !== 'string' || !VERSION.test(version)) return null;
  if (typeof executable !== 'string' || !isContainedRelativePath(executable)) return null;
  return { version, executable };
}
