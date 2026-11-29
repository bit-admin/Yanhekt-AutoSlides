import * as os from 'os';
import * as path from 'path';

/**
 * Where detection looks for the AutoSlides Extractor AppImage on Linux: the
 * place the old in-app installer (before AutoSlides Extractor Helper) copied
 * it to. `~/Applications` is where AppImageLauncher and most AppImage guides
 * put them.
 */
export function linuxAppImageInstallPath(): string {
  return path.join(os.homedir(), 'Applications', 'AutoSlides-Extractor.AppImage');
}
