import { describe, expect, it } from 'vitest';
import { installedVideoPlayers, type PlayerAppsFs } from './videoPlayerApps';

function fakeFs(dirs: Record<string, string[]>, existing: string[] = []): PlayerAppsFs {
  return { exists: (target) => existing.includes(target), list: (dir) => dirs[dir] ?? [] };
}

describe('installedVideoPlayers', () => {
  it('lists known players, QuickTime Player first, the system folder winning over the home one', () => {
    const files = fakeFs(
      {
        '/Applications': ['VLC.app', 'Safari.app', 'Infuse 7.app', 'IINA.app', 'VLC.app.zip'],
        '/Users/someone/Applications': ['VLC.app', 'Movist Pro.app', 'mpv.app'],
      },
      ['/System/Applications/QuickTime Player.app'],
    );
    expect(installedVideoPlayers('/Users/someone', files)).toEqual([
      { name: 'QuickTime Player', path: '/System/Applications/QuickTime Player.app' },
      { name: 'IINA', path: '/Applications/IINA.app' },
      { name: 'Infuse 7', path: '/Applications/Infuse 7.app' },
      { name: 'Movist Pro', path: '/Users/someone/Applications/Movist Pro.app' },
      { name: 'mpv', path: '/Users/someone/Applications/mpv.app' },
      { name: 'VLC', path: '/Applications/VLC.app' },
    ]);
  });

  it('is empty when no known player is installed', () => {
    expect(installedVideoPlayers('/Users/someone', fakeFs({ '/Applications': ['Safari.app'] }))).toEqual([]);
  });
});
