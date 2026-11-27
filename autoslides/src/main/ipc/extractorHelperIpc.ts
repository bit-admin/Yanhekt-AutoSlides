import { ipcMain } from 'electron';
import { FileDownloadService } from '@main/infra/fileDownloadService';
import { EXTRACTOR_REPO } from '@common/serviceUrls';
import { fetchGithubRelease, buildGithubReleaseOptions } from '@common/githubRelease';
import { broadcastConfig } from './broadcastConfig';
import type { IpcServices } from './types';

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const USER_AGENT = 'AutoSlides-ExtractorHelper';

/**
 * The release notes of one tag, for the dialog only. The manifest decides
 * what is installed; when the GitHub API is out of reach (rate limit, no
 * proxy) the dialog just shows no notes.
 */
async function releaseNotes(tag: string): Promise<{ body: string; bodyHtml: string; publishedAt: string }> {
  const release = `tags/${encodeURIComponent(tag)}`;
  const result = await fetchGithubRelease({
    primary: buildGithubReleaseOptions(EXTRACTOR_REPO, USER_AGENT, false, release),
    fallback: buildGithubReleaseOptions(EXTRACTOR_REPO, USER_AGENT, true, release),
  });
  if (!result.success || !result.data) return { body: '', bodyHtml: '', publishedAt: '' };
  try {
    const data = JSON.parse(result.data) as { body?: unknown; body_html?: unknown; published_at?: unknown };
    return {
      body: typeof data.body === 'string' ? data.body : '',
      bodyHtml: typeof data.body_html === 'string' ? data.body_html : '',
      publishedAt: typeof data.published_at === 'string' ? data.published_at : '',
    };
  } catch {
    return { body: '', bodyHtml: '', publishedAt: '' };
  }
}

export function registerExtractorHelperIpcHandlers(services: IpcServices): void {
  const { extractorHelperService, configService } = services;

  ipcMain.handle('extractorHelper:checkLatest', async () => {
    try {
      const result = await extractorHelperService.fetchLatest();
      if (result.ok) {
        const { release } = result;
        return {
          ...await releaseNotes(release.tag),
          success: true,
          supported: true,
          version: release.version,
          tag: release.tag,
          releaseUrl: release.releaseUrl,
          size: release.size,
          formattedSize: FileDownloadService.formatBytes(release.size),
        };
      }
      if (result.unsupported) {
        return { ...await releaseNotes(result.tag), success: true, supported: false, version: result.version, tag: result.tag };
      }
      return { success: false, error: result.error };
    } catch (error) {
      return { success: false, error: message(error) };
    }
  });

  ipcMain.handle('extractorHelper:install', async (event, viaProxy: boolean) => {
    try {
      const result = await extractorHelperService.install(!!viaProxy, (progress) => {
        if (!event.sender.isDestroyed()) event.sender.send('extractorHelper:progress', progress);
      });
      // Installing the helper means using it: a path picked earlier (the
      // desktop app, or an AppImage the old installer set) gives way.
      if (configService.getQtExtractorConfig().binaryPath) {
        configService.setQtExtractorBinaryPath('');
        broadcastConfig(configService);
      }
      return { success: true, ...result };
    } catch (error) {
      return { success: false, error: message(error) };
    }
  });

  ipcMain.handle('extractorHelper:cancel', async () => {
    return { success: extractorHelperService.cancelDownload() };
  });
}
