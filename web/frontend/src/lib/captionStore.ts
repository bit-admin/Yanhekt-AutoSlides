/**
 * Kept per lecture in its own IndexedDB: the Yanhe 2.0 transcript and how far
 * it is off the recording, so neither is fetched or measured twice. Cache,
 * not settings: every failure here is ignored and the lecture is asked again.
 */
import { createConnection, openDatabase, requestToPromise, transactionDone } from "./idb";
import type { Yanhe2TranscriptLine } from "./yanhe2Transcript";

export interface CaptionRecord {
  /** aita session id. */
  subId: string;
  /** `CAPTION_METHOD_VERSION` the delay was measured with. */
  v: number;
  lines: Yanhe2TranscriptLine[];
  /** The measurement: a delay, `null` for heard and unclear, absent for not measured. */
  measured?: number | null;
  /** The delay set by hand where the measurement gave none. */
  manual?: number;
  savedAt: number;
}

/** Bumped when the measurement changes enough that kept answers should be redone. */
export const CAPTION_METHOD_VERSION = 1;

/** The caption cache's IndexedDB name (Settings → Clear All Data deletes it). */
export const CAPTION_DB_NAME = "autoslides-captions";
const DB_NAME = CAPTION_DB_NAME;
const STORE = "lectures";

const connection = createConnection((onClosed) =>
  openDatabase(DB_NAME, 1, (db) => void db.createObjectStore(STORE, { keyPath: "subId" }), onClosed),
);

export async function readCaptionRecord(subId: string): Promise<CaptionRecord | null> {
  try {
    const db = await connection();
    const record = (await requestToPromise(db.transaction(STORE).objectStore(STORE).get(subId))) as CaptionRecord | undefined;
    if (!record?.lines?.length) return null;
    // An older method's answer is dropped; the transcript and a hand-set delay stay.
    return record.v === CAPTION_METHOD_VERSION ? record : { ...record, measured: undefined };
  } catch {
    return null;
  }
}

export async function writeCaptionRecord(record: Omit<CaptionRecord, "v" | "savedAt">): Promise<void> {
  try {
    const db = await connection();
    const tx = db.transaction(STORE, "readwrite");
    // Through JSON: the lines may be a Vue proxy, which IndexedDB cannot clone.
    tx.objectStore(STORE).put({ ...JSON.parse(JSON.stringify(record)), v: CAPTION_METHOD_VERSION, savedAt: Date.now() });
    await transactionDone(tx);
  } catch {
    // Fetched and measured again next time.
  }
}
