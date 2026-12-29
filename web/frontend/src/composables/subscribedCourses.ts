import { computed, ref } from "vue";
import { authStore, onIdentityReady } from "../stores/authStore";
import {
  getAvailableSemesters,
  getSubscriptionList,
  sendYanhektRequest,
  subscribeCourse,
  unsubscribeCourse,
  type SubscriptionCourseRow,
} from "../lib/api";
import { CourseCloudStore } from "../lib/courseCloudStore";
import { mergeSubscribed, plainSubscribed, readSubscribedSync, subscribedFromRow, type SubscribedCourse, type SubscribedSync } from "../lib/subscribedList";
import { refreshSubscriptions, type SubscriptionRefreshDeps, type SubscriptionSyncMode } from "../lib/subscriptionRefresh";
import { getYanhe2Bookmarks, getYanhe2Course, setYanhe2Bookmark } from "../lib/yanhe2Api";
import { readJSON, writeJSON } from "../stores/storage";
import { readYanhektAccount } from "../stores/yanhektSession";
import { createLogger } from "../lib/logger";
import { openCourse } from "./courseSelection";
import { fillDetail, findTwin } from "./courseTwins";
import type { Course } from "./useCourseList";

const log = createLogger("subscribedCourses");

export type { SubscribedCourse } from "../lib/subscribedList";

// Subscribed recorded courses, every term (`lib/subscriptionRefresh.ts`).
// Stored per account on this browser, like the desktop app's pins:
// - `autoslides.subscribedCourses`: rows of every account, each with `owner`;
// - `autoslides.subscribedSync`: per account, each site's base, the bookmark
//   twins, and when the lists were last read.
// A subscribe or unsubscribe here is stored at once and sent by a light sync
// a moment later (toggles in a row share one); a visit reads the lists at
// most every REFRESH_MAX_AGE_MS.

const ROWS_KEY = "autoslides.subscribedCourses";
const SYNC_KEY = "autoslides.subscribedSync";
/** Before 2026-11-28 the list lived in `autoslides.config` with this state beside it. */
const RETIRED_SYNC_KEY = "autoslides.subscriptionSync";
const MAX_SUBSCRIPTION_PAGES = 50;
/** A full sync runs at most this often per account; the stored list shows meanwhile. */
export const REFRESH_MAX_AGE_MS = 10 * 60 * 1000;
/** A light sync starts this long after the last subscribe or unsubscribe. */
const SETTLE_MS = 1500;

interface StoredRows {
  v: 1;
  courses: SubscribedCourse[];
}

interface StoredSync {
  v: 1;
  accounts: Record<string, unknown>;
}

// The old list and its bases go together, never one without the other (old
// rows without their base would read as "subscribed here, not sent yet" and
// bring back what another device unsubscribed). The first sync rebuilds the
// list from Yanhekt and the notes.
localStorage.removeItem(RETIRED_SYNC_KEY);

const readAllRows = (): SubscribedCourse[] => {
  const stored = readJSON<Partial<StoredRows> | null>(ROWS_KEY, null);
  if (stored?.v !== 1 || !Array.isArray(stored.courses)) return [];
  return stored.courses.filter((c) => c && c.id).map(plainSubscribed);
};

const rows = ref<SubscribedCourse[]>(readAllRows());

function writeAllRows(next: SubscribedCourse[]): void {
  const plain = next.map(plainSubscribed);
  if (JSON.stringify(plain) === JSON.stringify(rows.value)) return;
  rows.value = plain;
  writeJSON(ROWS_KEY, { v: 1, courses: plain } satisfies StoredRows);
}

/** Rows of `owner`, with any no account has claimed yet. */
const ownRows = (owner: string): SubscribedCourse[] => rows.value.filter((c) => !c.owner || c.owner === owner);

/** Replace `owner`'s rows (and claim unowned ones). */
const writeOwnRows = (owner: string, mine: SubscribedCourse[]): void =>
  writeAllRows([...mine.map((c) => ({ ...c, owner })), ...rows.value.filter((c) => c.owner && c.owner !== owner)]);

const readSyncAll = (): Record<string, unknown> => {
  const stored = readJSON<Partial<StoredSync> | null>(SYNC_KEY, null);
  return stored?.v === 1 && stored.accounts && typeof stored.accounts === "object" ? stored.accounts : {};
};
const readSync = (owner: string): SubscribedSync => readSubscribedSync(readSyncAll()[owner]);
const writeSync = (owner: string, sync: SubscribedSync): void =>
  writeJSON(SYNC_KEY, { v: 1, accounts: { ...readSyncAll(), [owner]: sync } } satisfies StoredSync);

/** The account the list is shown for: the verified badge, else the stored session's. */
export const viewer = (): string => authStore.userId.value || (authStore.token.value ? readYanhektAccount() : "");

/** The account's subscriptions that have something to show. */
export const subscribedRecordedCourses = computed<SubscribedCourse[]>(() =>
  // A course from a note whose title could not be read yet stays in the list
  // (dropping it would read as an unsubscribe) but has nothing to show.
  ownRows(viewer()).filter((c) => !!c.title),
);

export const isSubscribed = (id: string): boolean => ownRows(viewer()).some((c) => c.id === String(id));

/** Map a Yanhekt subscription list row into a SubscribedCourse snapshot. */
export const mapSubscriptionRowToSubscribedCourse = (row: SubscriptionCourseRow): SubscribedCourse => subscribedFromRow(row);

// Rebuild a plain, JSON-safe snapshot (drops reactive proxies and any extra
// Course fields not stored).
export const courseSnapshotOf = (course: SubscribedCourse | Course): SubscribedCourse =>
  plainSubscribed({
    id: String(course.id),
    title: course.title,
    titleEn: course.titleEn,
    number: "number" in course ? course.number : undefined,
    instructor: course.instructor,
    time: course.time,
    classrooms: course.classrooms,
    participant_count: course.participant_count,
    college_name: course.college_name,
    professors: course.professors,
    school_year: course.school_year != null ? String(course.school_year) : undefined,
    semester: course.semester != null ? String(course.semester) : undefined,
    imageUrl: course.imageUrl,
  });

/** The courseCloudStore (the account's course notes), shared with the enrolled list and the playlists. */
export const courseCloudStore = new CourseCloudStore(sendYanhektRequest);

async function fetchSubscriptions(token: string): Promise<SubscribedCourse[] | null> {
  try {
    const all: SubscribedCourse[] = [];
    for (let page = 1; page <= MAX_SUBSCRIPTION_PAGES; page++) {
      const result = await getSubscriptionList(token, { page });
      all.push(...(result?.data ?? []).map(subscribedFromRow));
      if (page >= (Number(result?.last_page) || 1)) break;
    }
    return all;
  } catch (error) {
    log.warn("Subscriptions not read:", error);
    return null;
  }
}

const sent = (call: Promise<unknown>): Promise<boolean> =>
  call.then(() => true, (error: unknown) => {
    log.warn("Subscription change not sent:", error);
    return false;
  });

const filled = new Set<string>();

function depsFor(token: string, owner: string): SubscriptionRefreshDeps {
  // Yanhe 2.0 only for the session of this same account.
  const session = authStore.yanhe2Session.value;
  const jwt = session?.account === owner && session.expiresAt > Date.now() ? session.jwt : null;
  const current = () => authStore.token.value === token;
  return {
    fetchSubscriptions: () => fetchSubscriptions(token),
    currentTerm: () => getAvailableSemesters(token).then((terms) => terms[0]?.key ?? null, () => null),
    readNotes: () => courseCloudStore.read(token, "subscribed"),
    writeNotes: async (wanted, snapshot) => [...(await courseCloudStore.reconcile(token, "subscribed", wanted, snapshot))],
    fillDetail: (row) => fillDetail(row, token),
    sendYanhekt: (courseId, on) => sent(on ? subscribeCourse(token, courseId) : unsubscribeCourse(token, courseId)),
    yanhe2: jwt
      ? {
          bookmarks: () => getYanhe2Bookmarks(jwt),
          setBookmark: async (courseId, on) => (await setYanhe2Bookmark(jwt, courseId, on)).kind === "ok",
          course: (courseId) => getYanhe2Course(jwt, courseId),
          findTwin: (number, term) => findTwin(number, term, token, owner),
        }
      : undefined,
    readRows: () => ownRows(owner),
    writeRows: (next) => {
      if (current()) writeOwnRows(owner, next);
    },
    readSync: () => readSync(owner),
    writeSync: (sync) => {
      if (current()) writeSync(owner, sync);
    },
    now: () => Date.now(),
    filled,
  };
}

// One sync at a time; one asked for meanwhile runs afterwards (full when
// either ask was full).
let running: Promise<boolean> | null = null;
let again: SubscriptionSyncMode | null = null;
let settleTimer: ReturnType<typeof setTimeout> | null = null;

function cancelSettle(): void {
  if (settleTimer) clearTimeout(settleTimer);
  settleTimer = null;
}

/** Send this browser's changes a moment after the last one. */
function scheduleSettle(): void {
  cancelSettle();
  settleTimer = setTimeout(() => {
    settleTimer = null;
    void runSync("light");
  }, SETTLE_MS);
}

function runSync(mode: SubscriptionSyncMode): Promise<boolean> {
  if (mode === "full") cancelSettle();
  if (running) {
    again = again === "full" || mode === "full" ? "full" : "light";
    return running;
  }
  again = mode;
  running = (async () => {
    let ok = true;
    while (again) {
      const next: SubscriptionSyncMode = again;
      again = null;
      const token = authStore.token.value;
      const owner = authStore.userId.value;
      if (!token || !owner) return false;
      try {
        const result = await refreshSubscriptions(owner, next, depsFor(token, owner));
        if (next === "full") ok = result.ok;
        if (result.again && !again) again = "light";
      } catch (error) {
        log.warn("Subscription sync failed:", error);
        if (next === "full") ok = false;
      }
    }
    return ok;
  })().finally(() => {
    running = null;
  });
  return running;
}

/**
 * Bring this browser, Yanhekt, Yanhe 2.0 and the course notes into step.
 * With `maxAgeMs`, a full sync of the account within that long counts.
 * Resolves true when Yanhekt's list was read (or a recent read counts).
 */
export function syncSubscribedCoursesFromServer(options: { maxAgeMs?: number } = {}): Promise<boolean> {
  const owner = authStore.userId.value;
  if (!authStore.token.value || !owner) return Promise.resolve(false);
  if (options.maxAgeMs !== undefined && !running) {
    const { readAt } = readSync(owner);
    if (readAt && Date.now() - readAt < options.maxAgeMs) return Promise.resolve(true);
  }
  return runSync("full");
}

/** Subscribe, or unsubscribe when subscribed. Sent with the next light sync. */
export const toggleSubscribedCourse = async (course: SubscribedCourse | Course): Promise<void> => {
  if (!course.id) return;
  const id = String(course.id);
  const owner = viewer();
  const mine = ownRows(owner);
  writeOwnRows(owner, mine.some((c) => c.id === id) ? mine.filter((c) => c.id !== id) : [...mine, courseSnapshotOf(course)]);
  scheduleSettle();
};

export const removeSubscribedCourse = async (id: string): Promise<void> => {
  if (!id) return;
  const owner = viewer();
  const mine = ownRows(owner);
  if (!mine.some((c) => c.id === String(id))) return;
  writeOwnRows(owner, mine.filter((c) => c.id !== String(id)));
  scheduleSettle();
};

/**
 * Rewrite a subscribe snapshot with richer list fields recovered via
 * `lookupCourseById`. No-op when the id is not subscribed. Self-heals thin
 * snapshots (subscribed from a cold open before the list was read). Sends nothing.
 */
export const upgradeSubscribedCourse = (course: SubscribedCourse | Course): void => {
  if (!course.id) return;
  const owner = viewer();
  const mine = ownRows(owner);
  const index = mine.findIndex((c) => c.id === String(course.id));
  if (index < 0) return;
  const next = [...mine];
  next[index] = plainSubscribed({ ...mergeSubscribed(mine[index], courseSnapshotOf(course)), id: mine[index].id, owner: mine[index].owner });
  writeOwnRows(owner, next);
};

/**
 * Rebuild a full Course from the subscribe-time snapshot. Preferred cold-load
 * cache for classrooms/participant_count (the by-id APIs never return them).
 */
export const getSubscribedCourse = (id: string): Course | null => {
  const snapshot = ownRows(viewer()).find((c) => c.id === String(id));
  if (!snapshot) return null;
  return {
    id: snapshot.id,
    title: snapshot.title,
    titleEn: snapshot.titleEn,
    instructor: snapshot.instructor ?? "",
    time: snapshot.time ?? "",
    classrooms: snapshot.classrooms,
    participant_count: snapshot.participant_count,
    college_name: snapshot.college_name,
    professors: snapshot.professors,
    school_year: snapshot.school_year,
    semester: snapshot.semester,
    imageUrl: snapshot.imageUrl,
  } as Course;
};

/** What the stored subscription knows of a course's Yanhe 2.0 twin, for the viewer. */
export const storedSubscribedTwin = (id: string): { yanhe2Id?: string; yanhe2MissingAt?: number; number?: string } | null => {
  const row = ownRows(viewer()).find((c) => c.id === String(id));
  return row ? { yanhe2Id: row.yanhe2Id, yanhe2MissingAt: row.yanhe2MissingAt, number: row.number } : null;
};

export const openSubscribedCourse = (course: SubscribedCourse): void => {
  const full = getSubscribedCourse(course.id);
  if (full) openCourse("recorded", full);
};

// Sync whenever a session becomes valid (launch hydrate, paste-Verify,
// password login), unless the account's lists were read recently. Registered
// rather than called from authStore so the import only ever points this way
// (see onIdentityReady).
onIdentityReady(() => {
  void syncSubscribedCoursesFromServer({ maxAgeMs: REFRESH_MAX_AGE_MS });
});
