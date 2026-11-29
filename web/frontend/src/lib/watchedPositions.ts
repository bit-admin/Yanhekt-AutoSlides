/**
 * Watch positions this run reported, so a session list that is still on screen
 * (or answered from its memo) shows them without asking Yanhekt again. In
 * memory only; per account, by token.
 */
import { shallowReactive } from "vue";

/** How long a session list may be answered from its memo. */
const LIST_MEMO_MS = 5 * 60 * 1000;

const reported = shallowReactive(new Map<string, { seconds: number; at: number }>());

const keyOf = (token: string, sessionId: string): string => `${token}|${sessionId}`;

export function noteWatchedPosition(token: string, sessionId: string, seconds: number): void {
  reported.set(keyOf(token, String(sessionId)), { seconds, at: Date.now() });
}

/**
 * The position reported for a session, when it can be newer than a list
 * received at `listedAt`; else undefined and the list's own value stands.
 */
export function watchedPositionSince(token: string, sessionId: string, listedAt: number): number | undefined {
  const entry = reported.get(keyOf(token, String(sessionId)));
  return entry && entry.at > listedAt - LIST_MEMO_MS ? entry.seconds : undefined;
}
