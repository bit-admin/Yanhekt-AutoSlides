/**
 * Reads and writes the course notes of one account (`@common/courseCloud`).
 * Every call takes the account's token, so a run cannot cross an account
 * switch. Notes in these groups that AutoSlides did not write are left alone.
 */
import {
  COURSE_CLOUD_GROUPS,
  courseCloudKey,
  decodeCourseTitle,
  type CloudCourse,
  type CourseCloudKind,
} from '@common/courseCloud';
import { createLogger } from '@main/infra/logger';
import type { IntranetApiTransport } from '../intranetApiTransport';
import { planCloudWrites, type CloudNote } from './courseCloudPlan';

const log = createLogger('CourseCloud');

const BASE = 'https://cbiz.yanhekt.cn';
const TIMEOUT_MS = 15000;
const PAGE_SIZE = 500;
const MAX_PAGES = 20;
/** Writes one run makes at most; the rest go out with the next sync. */
const MAX_WRITES = 30;

/** A walk of the note list is shared by the reads that start within this long. */
const WALK_REUSE_MS = 60 * 1000;
const KINDS = Object.keys(COURSE_CLOUD_GROUPS) as CourseCloudKind[];

export interface CloudSnapshot {
  /** The group's id, null when the account does not have it yet. */
  groupId: number | null;
  notes: CloudNote[];
}

export type CloudSnapshots = Record<CourseCloudKind, CloudSnapshot>;

interface Envelope<T> {
  code: number;
  message?: string;
  data: T;
}

interface NoteRow {
  id: number;
  title: string;
  note_group_id: number;
  deleted?: number;
}

export class CourseCloudStore {
  private readonly walks = new Map<string, { at: number; value: Promise<CloudSnapshots> }>();

  constructor(
    private readonly configService: { getCourseCloudSync(): boolean },
    private readonly transport: Pick<IntranetApiTransport, 'send'>,
  ) {}

  enabled(): boolean {
    return this.configService.getCourseCloudSync();
  }

  /** The group's courses. Throws when the list could not be read whole. */
  async read(token: string, kind: CourseCloudKind): Promise<CloudSnapshot> {
    return (await this.readAll(token))[kind];
  }

  /**
   * Both groups, from one walk of the note list. Calls within a minute share
   * the walk (the enrolled list and the pins sync start together), and any
   * write through this store starts the next one fresh.
   */
  readAll(token: string): Promise<CloudSnapshots> {
    const now = Date.now();
    for (const [key, walk] of this.walks) if (now - walk.at >= WALK_REUSE_MS) this.walks.delete(key);
    const hit = this.walks.get(token);
    if (hit) return hit.value;
    const value = this.walk(token);
    this.walks.set(token, { at: now, value });
    value.catch(() => {
      if (this.walks.get(token)?.value === value) this.walks.delete(token);
    });
    return value;
  }

  private async walk(token: string): Promise<CloudSnapshots> {
    const groups = await this.groupsByKind(token);
    const kindOf = new Map<number, CourseCloudKind>();
    for (const kind of KINDS) for (const id of groups[kind]) kindOf.set(id, kind);
    const notes: Record<CourseCloudKind, CloudNote[]> = { enrolled: [], subscribed: [] };
    for (let page = 1; kindOf.size; page++) {
      const qs = new URLSearchParams({
        with_brief: 'false',
        keyword: '',
        page: String(page),
        page_size: String(PAGE_SIZE),
        with_page: 'true',
      });
      const result = await this.request<{ data: NoteRow[]; last_page: number }>(token, 'GET', `/v1/note/list?${qs}`);
      for (const row of result.data ?? []) {
        const kind = kindOf.get(row.note_group_id);
        if (row.deleted || !kind) continue;
        const course = decodeCourseTitle(row.title);
        if (course) notes[kind].push({ id: row.id, rawTitle: row.title, course });
      }
      const last = Number(result.last_page) || 1;
      // A partial list would read as courses removed on another computer.
      if (last > MAX_PAGES) throw new Error('Note list is too long to read whole');
      if (page >= last) break;
    }
    return {
      enrolled: { groupId: groups.enrolled[0] ?? null, notes: notes.enrolled },
      subscribed: { groupId: groups.subscribed[0] ?? null, notes: notes.subscribed },
    };
  }

  /**
   * Make the group hold `wanted`, within the write budget. Returns the keys
   * the group holds afterwards. A failed write stays for the next sync.
   */
  async reconcile(
    token: string,
    kind: CourseCloudKind,
    wanted: CloudCourse[],
    snapshot?: CloudSnapshot,
  ): Promise<string[]> {
    const current = snapshot ?? await this.read(token, kind);
    this.walks.delete(token);
    const plan = planCloudWrites(current.notes, wanted);
    const held = new Set(plan.unchanged);
    const keyOfNote = (id: number) => current.notes.find((n) => n.id === id);
    let budget = MAX_WRITES;

    let groupId = current.groupId;
    if (groupId === null && plan.create.length) {
      await this.request(token, 'POST', '/v1/note/group', { name: COURSE_CLOUD_GROUPS[kind] });
      [groupId] = (await this.groupsByKind(token))[kind];
      if (!groupId) throw new Error('Created note group was not listed');
    }

    for (const item of plan.retitle) {
      const old = keyOfNote(item.id);
      if (budget-- <= 0) {
        if (old) held.add(item.key);
        continue;
      }
      try {
        await this.request(token, 'PUT', '/v1/note', { id: item.id, title: item.title });
      } catch (error) {
        log.warn('Course note update failed:', message(error));
      }
      held.add(item.key);
    }

    for (const item of plan.create) {
      if (budget-- <= 0) break;
      if (await this.createNote(token, groupId as number, item.title)) held.add(item.key);
    }

    // A note still there stays in the result: left out, the next sync would
    // read it as a course added elsewhere and bring back what was just removed.
    for (const id of plan.remove) {
      let gone = false;
      if (budget-- > 0) {
        try {
          await this.request(token, 'DELETE', '/v1/note', { id });
          gone = true;
        } catch (error) {
          log.warn('Course note delete failed:', message(error));
        }
      }
      const note = keyOfNote(id);
      if (!gone && note) held.add(courseCloudKey(note.course));
    }
    // A read that started while these writes ran saw them half done.
    this.walks.delete(token);
    return [...held];
  }

  private async createNote(token: string, groupId: number, title: string): Promise<boolean> {
    let id: number | null = null;
    try {
      ({ id } = await this.request<{ id: number }>(token, 'POST', '/v1/note', { content: '', version: 2 }));
      await this.request(token, 'PUT', '/v1/note', { id, title, note_group_id: groupId });
      return true;
    } catch (error) {
      log.warn('Course note create failed:', message(error));
      // Do not leave a blank note in the student's list.
      if (id !== null) await this.request(token, 'DELETE', '/v1/note', { id }).catch(() => undefined);
      return false;
    }
  }

  /** Ids of each kind's groups, oldest first (two computers may each create one). */
  private async groupsByKind(token: string): Promise<Record<CourseCloudKind, number[]>> {
    const groups = await this.request<Array<{ id: number; name: string }>>(
      token,
      'GET',
      '/v1/note/group/list?with_note=false',
    );
    const list = Array.isArray(groups) ? groups : [];
    const idsOf = (kind: CourseCloudKind) =>
      list.filter((g) => g.name === COURSE_CLOUD_GROUPS[kind]).map((g) => g.id).sort((a, b) => a - b);
    return { enrolled: idsOf('enrolled'), subscribed: idsOf('subscribed') };
  }

  private async request<T>(token: string, method: string, path: string, data?: Record<string, unknown>): Promise<T> {
    const res = await this.transport.send<Envelope<T>>({
      method,
      url: `${BASE}${path}`,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/plain, */*',
        Origin: 'https://www.yanhekt.cn',
        Referer: 'https://www.yanhekt.cn/',
        'Xdomain-Client': 'web_user',
      },
      data,
      timeout: TIMEOUT_MS,
      validateStatus: () => true,
    });
    if (res.status < 200 || res.status >= 300) throw new Error(`Note API ${res.status}: ${method}`);
    const payload = res.data;
    if (!payload || typeof payload !== 'object') throw new Error(`Note API returned no data: ${method}`);
    if (payload.code !== 0) throw new Error(`Note API code ${payload.code}: ${method}`);
    return payload.data;
  }
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));
