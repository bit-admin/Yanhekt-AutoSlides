import fs from 'node:fs';

/**
 * Remove the throwaway Chromium session folder a command line run used.
 *
 * Best effort: on Windows Chromium can still hold a file open in it when the
 * command finishes, and a failed cleanup must never keep the process alive.
 */
export function removeCliSessionDir(dir: string | null): void {
  if (!dir) return;
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // The folder is in the OS temp directory; leaving it behind is harmless.
  }
}
