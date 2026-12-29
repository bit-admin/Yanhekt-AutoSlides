import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ token: { value: "t" }, userId: { value: "S0001" } }));
vi.mock("../stores/authStore", () => ({ authStore: auth, onIdentityReady: vi.fn() }));
vi.mock("../lib/api", () => ({ getAvailableSemesters: vi.fn(async () => []), sendYanhektRequest: vi.fn() }));
vi.mock("./courseTwins", () => ({ fillDetail: vi.fn() }));
vi.mock("./lookupCourseById", () => ({ lookupCourseById: vi.fn(async () => null) }));
const cloud = vi.hoisted(() => ({
  readAll: vi.fn(async () => ({ playlists: { groupId: 7, notes: [] as Array<{ id: number; title: string }> } })),
  forget: vi.fn(),
}));
vi.mock("./subscribedCourses", () => ({
  courseCloudStore: cloud,
  courseSnapshotOf: (c: { id: string }) => ({ ...c, id: String(c.id) }),
  REFRESH_MAX_AGE_MS: 600_000,
  viewer: () => auth.userId.value,
}));

import {
  createPlaylist, deletePlaylist, movePlaylistCourse, playlistCards, playlists, renamePlaylist, syncPlaylists, togglePlaylistCourse,
} from "./coursePlaylists";

// Fabricated ids and names.
const KEY = "autoslides.coursePlaylists";
const saved = () => JSON.parse(localStorage.getItem(KEY)!);
const course = (id: string) => ({ id, title: `课程${id}` });

describe("coursePlaylists", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const p of playlists.value) deletePlaylist(p.id);
    cloud.readAll.mockClear();
  });

  const make = (...ids: string[]) => {
    expect(createPlaylist("数学", course(ids[0]))).toBeNull();
    for (const id of ids.slice(1)) togglePlaylistCourse(playlists.value[0], id.startsWith("yanhe2:") ? { ...course(id), yanhe2Id: id.slice(7) } : course(id));
    return playlists.value[0].id;
  };
  const cards = (id: string) => playlistCards(id).map((c) => c.id);

  it("keeps the lists and the sync state under one key, and names apart", () => {
    const id = make("1");
    expect(saved().playlists[0]).toMatchObject({ id, owner: "S0001" });
    expect(saved().accounts.S0001.syncedAt).toBe(0);
    expect(createPlaylist(" 数学 ", course("2"))).toBe("name_taken");
    expect(renamePlaylist(id, "数学")).toBeNull();
    togglePlaylistCourse(playlists.value[0], course("1"));
    expect(cards(id)).toEqual([]);
  });

  it("does not show Yanhe 2.0's own courses, and moves around them", () => {
    const id = make("1", "yanhe2:9", "2", "3");
    expect(cards(id)).toEqual(["1", "2", "3"]);
    for (const [key, index, want] of [["3", 0, "312"], ["3", 1, "132"], ["1", 2, "321"], ["2", 2, "312"], ["2", 0, "231"]] as const) {
      expect(movePlaylistCourse(id, key, index)).toBeNull();
      expect(cards(id).join("")).toBe(want);
    }
    expect(playlists.value[0].courses).toHaveLength(4);
  });

  it("starts from what is stored, not from this tab's copy", () => {
    const id = make("1");
    const other = saved();
    other.playlists[0].courses.push({ ...course("5"), position: 5000 });
    localStorage.setItem(KEY, JSON.stringify(other));
    togglePlaylistCourse(playlists.value[0], course("6"));
    expect(cards(id)).toEqual(["1", "5", "6"]);
  });

  it("says so when the browser does not keep a change", () => {
    const id = make("1");
    const refuse = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("quota"); });
    expect(renamePlaylist(id, "物理")).toBe("failed");
    refuse.mockRestore();
    expect(playlists.value[0].name).toBe("数学");
  });

  it("reads the notes on a visit only when something is unsent or the last sync is old", async () => {
    // Nothing unsent: the notes are empty and so is the list.
    vi.setSystemTime(1_800_000_000_000);
    localStorage.setItem(KEY, JSON.stringify({ v: 1, playlists: [], accounts: {} }));
    expect(await syncPlaylists({ maxAgeMs: 600_000 })).toBe(true);
    expect(await syncPlaylists({ maxAgeMs: 600_000 })).toBe(true);
    expect(cloud.readAll).toHaveBeenCalledTimes(1);
    vi.setSystemTime(1_800_000_700_000);
    await syncPlaylists({ maxAgeMs: 600_000 });
    expect(cloud.readAll).toHaveBeenCalledTimes(2);
    make("1");
    await syncPlaylists({ maxAgeMs: 600_000 });
    expect(cloud.readAll).toHaveBeenCalledTimes(3);
  });
});
