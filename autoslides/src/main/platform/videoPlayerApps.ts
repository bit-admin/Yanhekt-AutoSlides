import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** A macOS app offered under Open With. */
export interface PlayerApp {
  /** The bundle name without `.app`, as Finder shows it. */
  name: string;
  path: string;
}

const QUICKTIME_PLAYER = '/System/Applications/QuickTime Player.app';

/** Players by bundle name; some carry a version or edition (Infuse 7, Movist Pro). */
const PLAYER_BUNDLE = /^(IINA|VLC|mpv|Infuse(?: \d+)?|Movist(?: Pro)?)\.app$/;

export interface PlayerAppsFs {
  exists(target: string): boolean;
  list(dir: string): string[];
}

const realFs: PlayerAppsFs = {
  exists: (target) => fs.existsSync(target),
  list: (dir) => {
    try {
      return fs.readdirSync(dir);
    } catch {
      return [];
    }
  },
};

/**
 * The known video players installed on this Mac: QuickTime Player first, then
 * the rest by name. `/Applications` wins over `~/Applications` for the same name.
 * Read each time the menu opens, so an app installed meanwhile shows up.
 */
export function installedVideoPlayers(home: string = os.homedir(), files: PlayerAppsFs = realFs): PlayerApp[] {
  const found = new Map<string, PlayerApp>();
  for (const dir of ['/Applications', path.join(home, 'Applications')]) {
    for (const entry of files.list(dir)) {
      if (!PLAYER_BUNDLE.test(entry)) continue;
      const name = entry.slice(0, -'.app'.length);
      if (!found.has(name)) found.set(name, { name, path: path.join(dir, entry) });
    }
  }
  const players = [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  if (files.exists(QUICKTIME_PLAYER)) players.unshift({ name: 'QuickTime Player', path: QUICKTIME_PLAYER });
  return players;
}
