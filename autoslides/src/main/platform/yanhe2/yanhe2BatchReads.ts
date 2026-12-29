/**
 * Course-level answers shared by the lectures of one batch ("download all"),
 * so the course is asked about once and not once per lecture. Only the latest
 * batch is held, so a new one always reads afresh.
 */
export type ShareRead = <T>(key: string, read: () => Promise<T>, keep: (answer: T) => boolean) => Promise<T>;

/** For a lecture asked about on its own: nothing is shared. */
export const readAlone: ShareRead = (_key, read) => read();

export class Yanhe2BatchReads {
  private batch = '';
  private answers = new Map<string, unknown>();

  /** The reads of the batch `query` names, if it names one. An answer `keep` turns down, or an error, is asked for again. */
  of(query: unknown): ShareRead {
    const batch = query && typeof query === 'object' ? (query as { batch?: unknown }).batch : undefined;
    if (typeof batch !== 'string' || !batch) return readAlone;
    if (batch !== this.batch) {
      this.batch = batch;
      this.answers = new Map();
    }
    const answers = this.answers;
    return async <T>(key: string, read: () => Promise<T>, keep: (answer: T) => boolean): Promise<T> => {
      if (answers.has(key)) return answers.get(key) as T;
      const answer = await read();
      if (keep(answer)) answers.set(key, answer);
      return answer;
    };
  }
}
