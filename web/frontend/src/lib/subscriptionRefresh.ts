/**
 * One sync of an account's Subscribed list. Port of the desktop app's
 * PinSyncService (main/platform/pins/pinSyncService.ts) with its network calls
 * passed in, so it runs under test. The sides:
 *
 * - this browser's rows (every term);
 * - Yanhekt's subscription list (current term only);
 * - Yanhe 2.0's bookmarks (every term), when the account has a session;
 * - the account's `subscribed` course notes (every term, both ids).
 *
 * Each site is compared with what it held after the last sync (its base) in
 * `subscriptionSyncPlan.ts`, so a removal anywhere is told apart from "never
 * had it".
 *
 * Differences from the desktop app:
 * - Only Yanhekt courses become rows: the web has no Yanhe 2.0 playback. A
 *   bookmark joins when its Yanhekt twin is known (rows, notes, an earlier
 *   lookup) or found (its detail's registrar number, then the Index). A
 *   bookmark with no twin, and a note only Yanhe 2.0 has, are left as they
 *   are for the desktop app.
 * - A Yanhekt course's Yanhe 2.0 twin is never searched for here (that costs
 *   several Yanhe 2.0 searches); it comes from the notes or a bookmark. A
 *   course without one is bookmarked when the desktop app finds it.
 *
 * Two kinds, as on the desktop: `full` reads the lists; `light` (after a
 * subscribe or unsubscribe here) reads neither, takes each site to hold its
 * base, and so sends only this browser's own changes.
 */
import { cloudCourseOf, type CloudCourse } from './courseCloud';
import type { CloudSnapshot } from './courseCloudStore';
import { termOf } from './enrolledList';
import type { TwinLookup, Yanhe2Read } from './enrolledRefresh';
import { mergeSubscribed, plainSubscribed, type SubscribedCourse, type SubscribedSync } from './subscribedList';
import { planPinSync, yanhe2PinKey, yanhektIdOf, type PinEntry, type PinSite, type PinSites, type PinSiteState } from './subscriptionSyncPlan';
import type { Yanhe2Bookmark } from './yanhe2Bookmarks';
import type { Yanhe2Course } from './yanhe2Courses';

export type SubscriptionSyncMode = 'full' | 'light';

/** Bookmark twin lookups one sync makes at most; the rest wait for the next. */
const MAX_TWIN_LOOKUPS = 12;
/** A bookmark Yanhekt did not have is looked for again after this long. */
export const MISSING_RECHECK_MS = 30 * 24 * 60 * 60 * 1000;
/** Rows without a title or teacher, filled in per sync. */
const MAX_DETAIL_LOOKUPS = 12;

export interface SubscriptionRefreshDeps {
  /** Yanhekt's subscription list, or null when it could not be read. Full syncs only. */
  fetchSubscriptions(): Promise<SubscribedCourse[] | null>;
  /** The current term's key, null when not known. */
  currentTerm(): Promise<string | null>;
  /** The `subscribed` notes; throws when they could not be read whole. */
  readNotes?(): Promise<CloudSnapshot>;
  /** Write the notes; resolves with the keys they hold now. */
  writeNotes?(wanted: CloudCourse[], snapshot: CloudSnapshot): Promise<string[]>;
  /** Fill a thin row in place (title, teacher, cover). */
  fillDetail(row: SubscribedCourse): Promise<void>;
  /** Subscribe (`on`) or unsubscribe on Yanhekt; false when it did not go through. */
  sendYanhekt(courseId: string, on: boolean): Promise<boolean>;
  /** Yanhe 2.0, when the account has a session. */
  yanhe2?: {
    bookmarks(): Promise<Yanhe2Read<Yanhe2Bookmark[]>>;
    setBookmark(courseId: string, on: boolean): Promise<boolean>;
    course(courseId: string): Promise<Yanhe2Read<Yanhe2Course>>;
    /** The Yanhekt course with this registrar number in that term. */
    findTwin(number: string, term: string): Promise<TwinLookup>;
  };
  /** The account's rows (with rows no account has claimed yet). */
  readRows(): SubscribedCourse[];
  /** Replace the account's rows. */
  writeRows(rows: SubscribedCourse[]): void;
  readSync(): SubscribedSync;
  writeSync(sync: SubscribedSync): void;
  now(): number;
  /** Rows already filled on this page, so a failed fill is not repeated per sync. */
  filled: Set<string>;
}

export interface SubscriptionRefreshResult {
  /** False when a full sync could not read Yanhekt's list. */
  ok: boolean;
  /** A row changed while this ran: a light sync should follow. */
  again: boolean;
}

export async function refreshSubscriptions(
  owner: string,
  mode: SubscriptionSyncMode,
  deps: SubscriptionRefreshDeps,
): Promise<SubscriptionRefreshResult> {
  const full = mode === 'full';
  const sync = deps.readSync();
  const now = deps.now();
  const startRows = deps.readRows().map((r) => plainSubscribed({ ...r, owner }));
  const startKeys = new Set(startRows.map((r) => r.id));

  const [remoteRows, bookmarks, currentTerm] = await Promise.all([
    full ? deps.fetchSubscriptions() : Promise.resolve(null),
    full && deps.yanhe2
      ? deps.yanhe2.bookmarks().then((r) => (r.kind === 'ok' ? r.data : null), () => null)
      : Promise.resolve(null),
    deps.currentTerm(),
  ]);
  let snapshot: CloudSnapshot | null = null;
  if (deps.readNotes) {
    try {
      snapshot = await deps.readNotes();
    } catch {
      snapshot = null;
    }
  }
  const notes = snapshot?.notes.map((n) => n.course) ?? [];

  // ---------- twins already known: rows, then notes ----------
  for (const row of startRows) {
    if (row.yanhe2Id && !sync.twins[row.yanhe2Id]) sync.twins[row.yanhe2Id] = { yanhektId: row.id, checkedAt: now };
  }
  for (const note of notes) {
    if (!note.yanhe2Id || sync.twins[note.yanhe2Id]) continue;
    if (note.yanhektId) sync.twins[note.yanhe2Id] = { yanhektId: note.yanhektId, checkedAt: now };
    else if (note.noYanhekt) sync.twins[note.yanhe2Id] = { yanhektId: null, checkedAt: now };
  }
  const yanhe2IdOf = (yanhektId: string): string | undefined =>
    Object.entries(sync.twins).find(([, t]) => t.yanhektId === yanhektId)?.[0];

  // ---------- every course from here and from the lists, one entry each ----------
  const entries: PinEntry[] = startRows.map((pin) => ({ pin, local: true, originKeys: [pin.id] }));
  const find = (id: string) => entries.find((e) => yanhektIdOf(e.pin) === id);
  const add = (pin: SubscribedCourse) => entries.push({ pin: plainSubscribed({ ...pin, owner }), local: false, originKeys: [] });

  for (const row of remoteRows ?? []) {
    const found = find(row.id);
    if (found) found.pin = { ...mergeSubscribed(found.pin, row), id: found.pin.id };
    else add(row);
  }
  for (const note of notes) {
    if (!note.yanhektId) continue;
    // A search another device made that found nothing counts from now here.
    const fromNote = plainSubscribed({
      id: note.yanhektId,
      yanhe2Id: note.yanhe2Id || undefined,
      yanhe2MissingAt: note.noYanhe2 ? now : undefined,
      title: note.title,
      number: note.number || undefined,
      school_year: note.school_year || undefined,
      semester: note.semester || undefined,
      owner,
    });
    const found = find(note.yanhektId);
    if (found) found.pin = { ...mergeSubscribed(fromNote, found.pin), id: found.pin.id };
    else add(fromNote);
  }
  for (const entry of entries) {
    if (!entry.pin.yanhe2Id) entry.pin.yanhe2Id = yanhe2IdOf(entry.pin.id);
  }

  // ---------- bookmarks: joined through their Yanhekt twin ----------
  const queue: Yanhe2Bookmark[] = [];
  for (const bookmark of bookmarks ?? []) {
    if (entries.some((e) => e.pin.yanhe2Id === bookmark.courseId)) continue;
    const twin = sync.twins[bookmark.courseId];
    if (twin?.yanhektId) {
      const found = find(twin.yanhektId);
      if (found) found.pin.yanhe2Id = bookmark.courseId;
      else add({ id: twin.yanhektId, yanhe2Id: bookmark.courseId, title: '' });
    } else if (!twin || now - twin.checkedAt > MISSING_RECHECK_MS) {
      queue.push(bookmark);
    }
  }
  if (deps.yanhe2) {
    let budget = MAX_TWIN_LOOKUPS;
    for (const bookmark of queue) {
      if (budget-- <= 0) break;
      const found = await lookUp(bookmark.courseId, deps.yanhe2);
      if (found.kind === 'unknown') continue;
      sync.twins[bookmark.courseId] = { yanhektId: found.kind === 'found' ? found.course.id : null, checkedAt: deps.now() };
      if (found.kind !== 'found') continue;
      const entry = find(found.course.id);
      if (entry) entry.pin.yanhe2Id = bookmark.courseId;
      else add({ ...found.course, yanhe2Id: bookmark.courseId });
    }
  }

  // ---------- a light sync: what a base holds and no entry stands for was removed here ----------
  if (!full) {
    for (const id of sync.base.yanhekt ?? []) {
      if (!find(id)) add({ id, yanhe2Id: yanhe2IdOf(id), title: '' });
    }
    if (deps.yanhe2) {
      for (const id of sync.base.yanhe2 ?? []) {
        if (!entries.some((e) => e.pin.yanhe2Id === id)) add({ id: yanhe2PinKey(id), yanhe2Id: id, title: '' });
      }
    }
  }

  await fillThin(entries.filter((e) => yanhektIdOf(e.pin)).map((e) => e.pin), owner, deps);

  // ---------- the plan ----------
  const baseAsRemote = (base: string[] | null): PinSiteState =>
    base ? { remote: new Set(base), base: new Set(base) } : { remote: null, base: null };
  const asBase = (base: string[] | null) => (base ? new Set(base) : null);
  const usableCloud = !!snapshot && snapshot.groupId !== null && snapshot.notes.length > 0;
  const sites: PinSites = full
    ? {
        yanhekt: { remote: remoteRows ? new Set(remoteRows.map((r) => r.id)) : null, base: asBase(sync.base.yanhekt) },
        yanhe2: { remote: bookmarks ? new Set(bookmarks.map((b) => b.courseId)) : null, base: asBase(sync.base.yanhe2) },
      }
    : {
        yanhekt: baseAsRemote(sync.base.yanhekt),
        yanhe2: deps.yanhe2 ? baseAsRemote(sync.base.yanhe2) : { remote: null, base: null },
      };
  if (snapshot) {
    // A missing or empty group never counts as "removed everywhere": it
    // merges like a first sync, so losing it unsubscribes nothing.
    sites.cloud = {
      remote: new Set(notes.map((n) => n.yanhektId).filter(Boolean)),
      base: usableCloud ? asBase(sync.base.cloud) : null,
    };
  }
  const plan = planPinSync(entries, sites, currentTerm);

  // ---------- write, keeping any change made while this sync was reading ----------
  const nowOwn = deps.readRows().map((r) => plainSubscribed({ ...r, owner }));
  const nowKeys = new Set(nowOwn.map((r) => r.id));
  const removedMeanwhile = new Set([...startKeys].filter((k) => !nowKeys.has(k)));
  const addedMeanwhile = nowOwn.filter((r) => !startKeys.has(r.id));
  const touched = new Set<string>([...removedMeanwhile, ...addedMeanwhile.map((r) => r.id)]);

  const result: SubscribedCourse[] = [];
  for (const entry of plan.kept) {
    if (!yanhektIdOf(entry.pin)) continue;
    if (entry.originKeys.some((k) => removedMeanwhile.has(k))) {
      touched.add(entry.pin.id);
      continue;
    }
    const latest = nowOwn.find((r) => entry.originKeys.includes(r.id));
    const row = latest ? mergeSubscribed(latest, entry.pin) : entry.pin;
    result.push(plainSubscribed({ ...row, id: entry.pin.id, owner }));
  }
  for (const row of addedMeanwhile) {
    if (!result.some((r) => r.id === row.id)) result.push(row);
  }
  deps.writeRows(result);

  // ---------- send the differences; a failure is sent again next time ----------
  const ok: Record<PinSite, { on: Set<string>; off: Set<string> }> = {
    yanhekt: { on: new Set(), off: new Set() },
    yanhe2: { on: new Set(), off: new Set() },
  };
  for (const push of plan.pushes) {
    if (touched.has(push.key)) continue;
    const sent = push.site === 'yanhekt'
      ? await deps.sendYanhekt(push.courseId, push.on).catch(() => false)
      : await (deps.yanhe2?.setBookmark(push.courseId, push.on) ?? Promise.resolve(false)).catch(() => false);
    if (sent) ok[push.site][push.on ? 'on' : 'off'].add(push.courseId);
  }

  // ---------- what each site holds now becomes its base ----------
  const baseOf = (site: PinSite, keep: (id: string) => boolean = () => true): string[] | null => {
    const remote = sites[site].remote;
    if (!remote) return sync.base[site];
    const held = new Set([...remote].filter(keep));
    ok[site].on.forEach((id) => held.add(id));
    ok[site].off.forEach((id) => held.delete(id));
    return [...held];
  };
  // Only bookmarks of courses this list has: one it joins later counts as added there.
  const managed = new Set(entries.map((e) => e.pin.yanhe2Id).filter((id): id is string => !!id));
  let cloudBase = sync.base.cloud;
  // A row changed meanwhile: the sync that follows writes the notes.
  if (snapshot && deps.writeNotes && !touched.size && (!full || remoteRows)) {
    const ours = new Set(result.map((r) => r.yanhe2Id).filter(Boolean));
    const wanted = [
      ...result.map(cloudCourseOf),
      // The desktop app's courses only Yanhe 2.0 has stay as they are.
      ...notes.filter((n) => !n.yanhektId && !ours.has(n.yanhe2Id)),
    ];
    try {
      cloudBase = await deps.writeNotes(wanted, snapshot);
    } catch {
      // Written with the next sync.
    }
  }
  const latest = deps.readSync();
  deps.writeSync({
    readAt: full && remoteRows ? now : latest.readAt,
    base: { yanhekt: baseOf('yanhekt'), yanhe2: baseOf('yanhe2', (id) => managed.has(id)), cloud: cloudBase },
    twins: { ...latest.twins, ...sync.twins },
  });

  return { ok: !full || remoteRows !== null, again: touched.size > 0 };
}

async function fillThin(rows: SubscribedCourse[], owner: string, deps: SubscriptionRefreshDeps): Promise<void> {
  let budget = MAX_DETAIL_LOOKUPS;
  for (const row of rows) {
    if (row.title && row.instructor) continue;
    const key = `${owner}:${row.id}`;
    if (deps.filled.has(key)) continue;
    if (budget-- <= 0) break;
    deps.filled.add(key);
    try {
      await deps.fillDetail(row);
    } catch {
      // Shown with what it has; hidden while it has no title.
    }
  }
}

/** The Yanhekt course with a bookmarked Yanhe 2.0 course's registrar number. */
async function lookUp(courseId: string, yanhe2: NonNullable<SubscriptionRefreshDeps['yanhe2']>): Promise<TwinLookup> {
  const detail = await yanhe2.course(courseId);
  if (detail.kind !== 'ok') return { kind: 'unknown' };
  const code = detail.data.courseCode;
  const term = termOf({ school_year: detail.data.schoolYear, semester: detail.data.semester });
  if (!code || !term) return { kind: 'missing' };
  return yanhe2.findTwin(code, term);
}
