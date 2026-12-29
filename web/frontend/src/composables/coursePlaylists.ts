import { computed, ref } from "vue";
import { authStore, onIdentityReady } from "../stores/authStore";
import { getAvailableSemesters, sendYanhektRequest } from "../lib/api";
import {
  cleanPlaylistName,
  playlistCloudCourse,
  sameCourseIds,
  type CoursePlaylist,
  type PlaylistCourse,
  type PlaylistRefusal,
  type PlaylistResult,
} from "../lib/coursePlaylists";
import { termOf } from "../lib/enrolledList";
import { createLogger } from "../lib/logger";
import type { PlaylistSyncBase } from "../lib/playlistMerge";
import { PlaylistNoteStore } from "../lib/playlistNoteStore";
import { PlaylistService } from "../lib/playlistService";
import type { SubscribedCourse } from "../lib/subscribedList";
import { yanhektIdOf } from "../lib/subscriptionSyncPlan";
import { readJSON } from "../stores/storage";
import { fillDetail } from "./courseTwins";
import { lookupCourseById } from "./lookupCourseById";
import { courseCloudStore, courseSnapshotOf, REFRESH_MAX_AGE_MS, viewer } from "./subscribedCourses";
import type { Course } from "./useCourseList";

const log = createLogger("coursePlaylists");

// The account's course playlists, the same ones as in the desktop app
// (`lib/playlistService.ts`), kept in this browser under one key. The lists
// and what the notes last held are written together, never one without the
// other: a base without its lists would read as "every playlist was deleted
// here" and delete them on every device. For the same reason the stored value,
// not this tab's copy of it, is what each change starts from: another tab may
// have changed it.

const KEY = "autoslides.coursePlaylists";

interface StoredAccount {
  base: PlaylistSyncBase | null;
  /** When the notes last held everything here, epoch ms; 0 = something is unsent. */
  syncedAt: number;
}

interface Stored {
  v: 1;
  playlists: CoursePlaylist[];
  accounts: Record<string, StoredAccount>;
}

function read(): Stored {
  const raw = readJSON<Partial<Stored> | null>(KEY, null);
  if (raw?.v !== 1 || !Array.isArray(raw.playlists)) return { v: 1, playlists: [], accounts: {} };
  return { v: 1, playlists: raw.playlists, accounts: raw.accounts && typeof raw.accounts === "object" ? raw.accounts : {} };
}

const stored = ref<Stored>(read());

/** Throws when the browser refuses it, so a change that was not kept is not shown as made. */
function write(next: Stored): void {
  localStorage.setItem(KEY, JSON.stringify(next));
  stored.value = next;
}

const accountOf = (from: Stored, owner: string): StoredAccount => {
  const account = from.accounts[owner];
  return {
    base: account?.base && Array.isArray(account.base.lists) ? account.base : null,
    syncedAt: Number(account?.syncedAt) || 0,
  };
};

function writeAccount(owner: string, change: Partial<StoredAccount>): void {
  const now = read();
  write({ ...now, accounts: { ...now.accounts, [owner]: { ...accountOf(now, owner), ...change } } });
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY && event.key !== null) return;
    stored.value = read();
    // The other tab may have written the notes too: a read from before that
    // would look like courses taken out elsewhere.
    if (authStore.token.value) courseCloudStore.forget(authStore.token.value);
  });
}

/** What Yanhekt has on a course: its list row in the current term, else its detail. */
async function lookUp(course: PlaylistCourse, token: string): Promise<SubscribedCourse | null> {
  const id = yanhektIdOf(course);
  if (!id) return null;
  const listed = await lookupCourseById(token, id, { term: termOf(course) || null });
  if (listed) return courseSnapshotOf(listed);
  const row: SubscribedCourse = { id, title: "", school_year: course.school_year, semester: course.semester };
  await fillDetail(row, token);
  return row;
}

const service = new PlaylistService(
  {
    getCoursePlaylists: () => read().playlists,
    setCoursePlaylists: (playlists) => write({ ...read(), playlists }),
    getPlaylistSyncBase: (owner) => accountOf(read(), owner).base,
    setPlaylistSyncBase: (owner, base, settled) => writeAccount(owner, { base, syncedAt: settled ? Date.now() : 0 }),
    getAccountToken: (owner) => (owner && authStore.userId.value === owner ? authStore.token.value : null) || null,
  },
  {
    currentTerm: (token) => getAvailableSemesters(token).then((terms) => terms[0]?.key ?? null),
    course: lookUp,
  },
  new PlaylistNoteStore(sendYanhektRequest, courseCloudStore),
);

/** The viewer's playlists, oldest first. */
export const playlists = computed<CoursePlaylist[]>(() => {
  const owner = viewer();
  return owner ? stored.value.playlists.filter((p) => p.owner === owner) : [];
});

/** Playlists belong to an account; before one is known there is nowhere to keep them. */
export const playlistsAvailable = computed(() => !!viewer());

export const playlistById = (id: string): CoursePlaylist | null => playlists.value.find((p) => p.id === id) ?? null;

/**
 * The courses of a playlist this site can open. One only Yanhe 2.0 has stays
 * in the playlist for the desktop app; so does one whose title is not read yet.
 */
export const shownCourses = (playlist: CoursePlaylist | null): PlaylistCourse[] =>
  (playlist?.courses ?? []).filter((c) => !!yanhektIdOf(c) && !!c.title);

/** The cards of a playlist, in its order. */
export const playlistCards = (id: string): Course[] =>
  shownCourses(playlistById(id)).map(({ position: _position, ...course }) => ({
    ...course,
    instructor: course.instructor ?? "",
    time: course.time ?? "",
  }));

/** Every playlist as a card of the same grid: its name over its first course's cover. */
export const playlistOverview = (): Course[] =>
  playlists.value.map((p) => ({
    id: p.id,
    title: p.name,
    instructor: "",
    time: "",
    imageUrl: shownCourses(p).find((c) => c.imageUrl)?.imageUrl,
  }));

export const playlistHas = (playlist: CoursePlaylist, course: SubscribedCourse): boolean => {
  const ids = playlistCloudCourse({ ...course, position: 0 });
  return playlist.courses.some((c) => sameCourseIds(playlistCloudCourse(c), ids));
};

/** Why a change was not made: the service's reason, `name_taken`, or `failed`. */
export type PlaylistProblem = PlaylistRefusal | "name_taken" | "failed";

function change(make: (owner: string) => PlaylistResult): PlaylistProblem | null {
  try {
    const owner = viewer();
    const result = make(owner);
    if (!result.ok) return result.reason;
    // Closed before the sync runs, this browser sends it on the next visit.
    writeAccount(owner, { syncedAt: 0 });
    return null;
  } catch (error) {
    log.warn("Playlist change failed:", error);
    return "failed";
  }
}

/** One name, one playlist: the desktop app's command line names them too. */
const nameTaken = (name: string, except?: string): boolean =>
  playlists.value.some((p) => p.id !== except && p.name === cleanPlaylistName(name));

export const createPlaylist = (name: string, course: SubscribedCourse): PlaylistProblem | null =>
  nameTaken(name) ? "name_taken" : change((owner) => service.create(owner, name, [course]));

export const renamePlaylist = (id: string, name: string): PlaylistProblem | null =>
  nameTaken(name, id) ? "name_taken" : change((owner) => service.rename(owner, id, name));

/** Add the course, or take it out when it is in. */
export const togglePlaylistCourse = (playlist: CoursePlaylist, course: SubscribedCourse): PlaylistProblem | null => {
  const ids = playlistCloudCourse({ ...course, position: 0 });
  const there = playlist.courses.find((c) => sameCourseIds(playlistCloudCourse(c), ids));
  return change((owner) =>
    there ? service.removeCourses(owner, playlist.id, [there.id]) : service.addCourses(owner, playlist.id, [course]));
};

export const removePlaylistCourse = (id: string, key: string): PlaylistProblem | null =>
  change((owner) => service.removeCourses(owner, id, [key]));

/** Move to `index` among the shown courses, counted without the course itself. */
export const movePlaylistCourse = (id: string, key: string, index: number): PlaylistProblem | null => {
  const playlist = playlistById(id);
  const rest = (playlist?.courses ?? []).filter((c) => c.id !== key);
  const shown = shownCourses(playlist).filter((c) => c.id !== key);
  const next = shown[Math.max(0, index)];
  const last = shown[shown.length - 1];
  const at = next ? rest.indexOf(next) : last ? rest.indexOf(last) + 1 : 0;
  return change((owner) => service.moveCourse(owner, id, key, at));
};

export const deletePlaylist = (id: string): PlaylistProblem | null => {
  const playlist = playlistById(id);
  if (!playlist) return null;
  return change((owner) => (service.remove(owner, id) ? { ok: true, playlist } : { ok: false, reason: "not_found" }));
};

/** Teachers, covers and classrooms, which a playlist from another device arrives without. */
export const fillPlaylistDetails = (id: string): void => {
  service.fillDetails(viewer(), id).catch((error: unknown) => {
    log.warn("Playlist details not filled in:", error);
  });
};

/**
 * Bring the account's playlists and its notes into step, unless they were
 * within `maxAgeMs`. Resolves false when that could not be done.
 */
export async function syncPlaylists(options: { maxAgeMs?: number } = {}): Promise<boolean> {
  const owner = authStore.userId.value;
  if (!owner || !authStore.token.value) return false;
  const started = Date.now();
  const { syncedAt } = accountOf(read(), owner);
  if (options.maxAgeMs !== undefined && syncedAt && started - syncedAt < options.maxAgeMs) return true;
  await service.sync(owner);
  return accountOf(read(), owner).syncedAt >= started;
}

// The course the Add to Playlist dialog is open for (one dialog, in MainContent).
const adding = ref<SubscribedCourse | null>(null);
export const addingToPlaylist = computed(() => adding.value);
export const openAddToPlaylist = (course: Course): void => {
  if (course.id) adding.value = courseSnapshotOf(course);
};
export const closeAddToPlaylist = (): void => {
  adding.value = null;
};

// With the subscriptions, at the same moments and from the same read of the notes.
onIdentityReady(() => {
  void syncPlaylists({ maxAgeMs: REFRESH_MAX_AGE_MS });
});
