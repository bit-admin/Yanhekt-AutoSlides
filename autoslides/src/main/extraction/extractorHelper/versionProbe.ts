import { spawn } from 'child_process';

export type VersionProbe =
  | { ok: true; version: string; schema?: number }
  | { ok: false; error: string };

/**
 * Runs `<binary> --version --json` and reads the `version` event:
 * `{"event":"version","appVersion":"2.2.0","v":1,…}`. Only this output names
 * the version; the `--help` text contains the executable's own path, whose
 * digits must never be read as one.
 */
export function probeExtractorVersion(binaryPath: string, timeoutMs = 10000): Promise<VersionProbe> {
  return new Promise<VersionProbe>((resolve) => {
    let out = '';
    let err = '';
    let settled = false;
    const finish = (result: VersionProbe) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(binaryPath, ['--version', '--json'], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      resolve({ ok: false, error: `Failed to spawn: ${error instanceof Error ? error.message : String(error)}` });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* noop */ }
      finish({ ok: false, error: 'Verification timed out' });
    }, timeoutMs);
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => { out += chunk; });
    child.stderr?.on('data', (chunk: string) => { err += chunk; });
    child.on('error', (error) => finish({ ok: false, error: `Failed to spawn: ${error.message}` }));
    child.on('close', (code) => {
      for (const line of out.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const evt = JSON.parse(trimmed) as { event?: unknown; appVersion?: unknown; v?: unknown };
          if (evt.event === 'version' && typeof evt.appVersion === 'string' && evt.appVersion) {
            finish({ ok: true, version: evt.appVersion, schema: typeof evt.v === 'number' ? evt.v : undefined });
            return;
          }
        } catch { /* not JSON */ }
      }
      const detail = err.trim() || out.trim().split('\n').slice(0, 3).join('\n');
      finish({ ok: false, error: detail || `Unexpected exit code ${String(code)}` });
    });
  });
}
