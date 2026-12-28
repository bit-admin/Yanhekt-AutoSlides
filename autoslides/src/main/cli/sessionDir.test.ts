import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { removeCliSessionDir } from './sessionDir';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('removeCliSessionDir', () => {
  it('removes the throwaway session folder', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'autoslides-cli-test-'));
    removeCliSessionDir(dir);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('does not throw when Windows keeps a file locked (the CLI must still exit)', () => {
    vi.spyOn(fs, 'rmSync').mockImplementation(() => {
      throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
    });
    expect(() => removeCliSessionDir('/tmp/autoslides-cli-locked')).not.toThrow();
    expect(fs.rmSync).toHaveBeenCalledWith('/tmp/autoslides-cli-locked', { recursive: true, force: true });
  });

  it('does nothing without a folder', () => {
    const spy = vi.spyOn(fs, 'rmSync');
    removeCliSessionDir(null);
    expect(spy).not.toHaveBeenCalled();
  });
});
