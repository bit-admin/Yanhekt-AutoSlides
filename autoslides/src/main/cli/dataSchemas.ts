// The shape of each command's `data`, as JSON Schema (draft 2020-12 subset),
// for `schema` to publish beside the older one-line `data` text and for the
// tests to check real answers against. Objects allow fields not listed here:
// a field may be added in a later version without breaking an agent; one is
// never removed or retyped without bumping DATA_SCHEMA_VERSION. Pure.

export const DATA_SCHEMA_VERSION = 1;

export type JsonSchema = Record<string, unknown>;

const str: JsonSchema = { type: 'string' };
const num: JsonSchema = { type: 'number' };
const int: JsonSchema = { type: 'integer' };
const bool: JsonSchema = { type: 'boolean' };
const orNull = (schema: JsonSchema): JsonSchema => ({ anyOf: [schema, { type: 'null' }] });
const strOrNull = orNull(str);
const oneOfStrings = (...values: string[]): JsonSchema => ({ type: 'string', enum: values });
const list = (items: JsonSchema): JsonSchema => ({ type: 'array', items });

/** An object with these fields; every field required unless named in `optional`. */
function obj(fields: Record<string, JsonSchema>, optional: string[] = []): JsonSchema {
  return {
    type: 'object',
    properties: fields,
    required: Object.keys(fields).filter((key) => !optional.includes(key)),
  };
}

const courseRow = obj({
  id: str,
  title: str,
  title_en: strOrNull,
  professors: list(str),
  college: strOrNull,
  term: strOrNull,
  classrooms: list(str),
  participants: orNull(num),
});

const streams = obj({ screen: bool, camera: bool });

const sessionRow = obj({
  id: str,
  title: str,
  week: orNull(num),
  day: orNull(num),
  started_at: strOrNull,
  ended_at: strOrNull,
  duration: num,
  streams,
});

/** `autoslides`: the app's signed-in account. */
const appAccount = orNull(obj({ name: str, badge: str }));
/** `yhdl`: where the token came from. */
const terminalAuth = obj({ source: str, account: strOrNull });

const searchSource = oneOfStrings('yanhekt', 'local', 'online');
const searchPage = obj({
  keyword: str,
  term: strOrNull,
  source: searchSource,
  page: int,
  last_page: int,
  total: int,
  courses: list(courseRow),
});
/** `search --each`. */
const searchEach = obj({
  searches: list(obj({ keyword: str, term: strOrNull, source: searchSource, total: int, returned: int })),
  failed: list(obj({ keyword: str, term: strOrNull, code: str, message: str })),
  terms: list(obj({
    term: strOrNull,
    courses: list(obj(
      { id: str, title: str, professors: list(str), college: str, participants: num, matched: list(str) },
      ['college', 'participants'],
    )),
  })),
});
export const SEARCH_SCHEMA: JsonSchema = { anyOf: [searchPage, searchEach] };

const mineFields = { page: int, last_page: int, total: int, courses: list(courseRow), note: str };
export const MINE_SCHEMA_TERMINAL = obj({ ...mineFields, auth: terminalAuth }, ['note']);
export const MINE_SCHEMA_APP = obj({ ...mineFields, account: appAccount }, ['note']);

const courseFields = {
  course: obj({ id: str, title: str, title_en: strOrNull, professors: list(str), college: strOrNull, level: strOrNull, term: strOrNull }),
  sessions: orNull(list(sessionRow)),
  note: str,
};
export const COURSE_SCHEMA_TERMINAL = obj({ ...courseFields, auth: orNull(terminalAuth) }, ['note']);
export const COURSE_SCHEMA_APP = obj({ ...courseFields, account: appAccount }, ['note']);

export const SESSION_SCHEMA = obj({
  session: obj({
    id: str,
    title: str,
    week: orNull(num),
    day: orNull(num),
    started_at: strOrNull,
    ended_at: strOrNull,
    duration: num,
    streams,
    mic: bool,
  }),
  course: obj({ id: str, title: str, title_en: strOrNull, college: strOrNull, term: strOrNull }),
});

export const TERMS_SCHEMA = obj({
  terms: list(obj({ id: strOrNull, term: str, label: str, label_en: str, current: bool })),
});

export const WHOAMI_SCHEMA_TERMINAL = obj({ source: oneOfStrings('flag', 'account', 'env', 'app'), account: strOrNull, badge: strOrNull });
export const WHOAMI_SCHEMA_APP = obj({ signed_in: { const: true }, account: strOrNull, badge: strOrNull });

/** A pinned course or one in a playlist (`app/courseRefs.ts`). */
const storedCourse = {
  id: str,
  yanhe2_id: strOrNull,
  title: str,
  title_en: strOrNull,
  professors: list(str),
  college: strOrNull,
  term: strOrNull,
};
const addedCourses = list(obj({ ...storedCourse, level: strOrNull, changed: bool }));
const removedCourses = list(obj({ ...storedCourse, changed: bool }));

export const PINS_SCHEMA = {
  anyOf: [
    obj({ pins: list(obj(storedCourse)), account: appAccount }),
    obj({ action: { const: 'add' }, items: addedCourses, account: appAccount }),
    obj({ action: { const: 'remove' }, items: removedCourses, account: appAccount }),
  ],
};

const playlist = obj({ id: strOrNull, name: str, courses: list(obj(storedCourse)) });
/** One shape per `playlists` action; `show` answers without `action`. */
export const PLAYLISTS_SCHEMA = {
  anyOf: [
    obj({ playlists: list(obj({ id: str, name: str, course_count: int })), account: appAccount }),
    obj({ action: oneOfStrings('create', 'add'), dry_run: bool, playlist, items: addedCourses, account: appAccount }),
    obj({ action: { const: 'remove' }, playlist, items: removedCourses, account: appAccount }),
    obj({ action: oneOfStrings('move', 'rename', 'delete'), playlist, account: appAccount }),
    obj({ playlist, account: appAccount }),
  ],
};

/** Post-processing after an extraction or a task (`app/extraction.ts`). */
const postProcessing = orNull(
  obj(
    {
      state: oneOfStrings('queued', 'running', 'completed', 'failed'),
      phase: orNull(oneOfStrings('duplicates', 'exclusions', 'ai')),
      done: int,
      total: int,
      removed: obj({ duplicates: int, excluded: int, ai: int }),
      failed: int,
      ai_cancellable: bool,
      ai_cancel_requested: bool,
      error: str,
    },
    ['error'],
  ),
);

/** Slide extraction after an app download (`app/extraction.ts`). */
const extraction = orNull(
  obj(
    {
      state: oneOfStrings('pending', 'extracting', 'normalizing', 'post_processing', 'completed', 'error', 'cancelled'),
      progress: num,
      error: str,
      slides_dir: strOrNull,
      post_processing: postProcessing,
    },
    ['error'],
  ),
);

/** A lecture of `extract` / `yanhe2 extract` (`app/extractRun.ts`). */
const extractItem = obj(
  {
    session_id: str,
    course_id: strOrNull,
    course_title: strOrNull,
    session_title: strOrNull,
    task_id: strOrNull,
    method: orNull(oneOfStrings('playback', 'server_slides')),
    status: oneOfStrings('extracted', 'skipped', 'planned', 'queued', 'failed'),
    slides_dir: strOrNull,
    slide_count: int,
    post_processing: postProcessing,
    error: obj({ code: str, message: str }),
  },
  ['slide_count', 'error'],
);

const extractData = obj({ output_dir: str, dry_run: bool, started: bool, waited: bool, items: list(extractItem) });
export const DATA_SCHEMAS_EXTRACT = extractData;

const taskFields = {
  status: oneOfStrings('queued', 'in_progress', 'completed', 'failed', 'removed'),
  progress: num,
  error: str,
  slides_dir: strOrNull,
  post_processing: postProcessing,
};
const taskRow = obj(
  {
    task_id: str,
    kind: oneOfStrings('playback', 'server_slides'),
    source: oneOfStrings('yanhekt', 'yanhe2'),
    yanhe2: orNull(obj({ course_id: str, session_id: str })),
    session_id: str,
    course_id: strOrNull,
    course_title: str,
    session_title: str,
    ...taskFields,
    added_at: str,
    completed_at: strOrNull,
  },
  ['error'],
);

/** `tasks`, by action: list/wait, start/pause, remove/cancel, clear. */
export const TASKS_SCHEMA = {
  anyOf: [
    obj({ output_dir: strOrNull, running: bool, items: list(taskRow) }),
    obj({ action: oneOfStrings('start', 'pause'), running: bool }),
    obj({ action: oneOfStrings('remove', 'cancel'), target: oneOfStrings('task', 'ai_filter'), items: list({ allOf: [taskRow, obj({ changed: bool })] }) }),
    obj({ removed: int }),
  ],
};

const extractionPlan = {
  anyOf: [
    obj({ will_extract: { const: true }, post_process: bool }),
    obj({ will_extract: { const: false }, reason: oneOfStrings('not_screen', 'setting_off', 'extractor_not_ready', 'not_taken') }),
  ],
};

const downloadItem = (statuses: string[]): JsonSchema =>
  obj(
    {
      session_id: str,
      course_id: strOrNull,
      course_title: strOrNull,
      session_title: strOrNull,
      stream: orNull(oneOfStrings('screen', 'camera', 'audio')),
      status: oneOfStrings(...statuses),
      path: strOrNull,
      error: obj({ code: str, message: str }),
    },
    ['error'],
  );

export const DOWNLOAD_SCHEMA_TERMINAL = obj({
  output_dir: str,
  dry_run: bool,
  items: list(downloadItem(['downloaded', 'skipped', 'planned', 'failed', 'interrupted'])),
});
export const DOWNLOAD_SCHEMA_APP = obj({
  output_dir: str,
  dry_run: bool,
  waited: bool,
  items: list({
    allOf: [
      downloadItem(['downloaded', 'skipped', 'planned', 'queued', 'failed']),
      obj({ extraction_plan: extractionPlan, extraction }, ['extraction_plan', 'extraction']),
    ],
  }),
});

const downloadRow = obj(
  {
    item_id: str,
    session_id: str,
    course_id: strOrNull,
    course_title: str,
    session_title: str,
    kind: oneOfStrings('screen', 'camera', 'audio', 'subtitles'),
    source: oneOfStrings('yanhekt', 'yanhe2'),
    yanhe2: orNull(obj({ course_id: str, session_id: str })),
    status: oneOfStrings('queued', 'downloading', 'processing', 'completed', 'failed', 'cancelled', 'removed'),
    progress: num,
    path: strOrNull,
    error: str,
    added_at: str,
    completed_at: strOrNull,
    extraction,
  },
  ['error'],
);

/** One of three shapes, by action: list/wait, cancel/retry, clear. */
export const DOWNLOADS_SCHEMA = {
  anyOf: [
    obj({ output_dir: strOrNull, items: list(downloadRow) }),
    obj({
      action: oneOfStrings('cancel', 'retry'),
      target: oneOfStrings('download', 'extraction', 'ai_filter'),
      items: list({ allOf: [downloadRow, obj({ changed: bool })] }),
    }),
    obj({ removed: int }),
  ],
};

const yanhe2Course = obj({ id: str, title: str, teacher: str, college: str, term: str });
const yanhe2Session = obj({
  id: str,
  course_id: str,
  title: str,
  subtitle: str,
  teacher: str,
  room: str,
  started_at: strOrNull,
  ended_at: strOrNull,
  status: oneOfStrings('upcoming', 'live', 'processing', 'playable', 'ended', 'unknown'),
});
const yanhe2Page = { page: int, last_page: int, total: int, courses: list(yanhe2Course) };
const yanhe2Item = obj(
  {
    item_id: strOrNull,
    course_id: str,
    session_id: str,
    course_title: strOrNull,
    session_title: strOrNull,
    stream: orNull(oneOfStrings('screen', 'camera', 'audio', 'subtitles')),
    status: oneOfStrings('downloaded', 'skipped', 'planned', 'queued', 'failed'),
    path: strOrNull,
    delay: obj({ seconds: num, source: oneOfStrings('measured', 'fixed', 'fallback') }),
    extraction_plan: extractionPlan,
    extraction,
    error: obj({ code: str, message: str }),
  },
  ['delay', 'extraction_plan', 'extraction', 'error'],
);

/** One shape per `yanhe2` action; a bare `yanhe2` answers with the action names. */
export const YANHE2_SCHEMA = {
  anyOf: [
    obj({ actions: list(str) }),
    obj({ signed_in: bool, account: strOrNull, badge: strOrNull, expires_at: strOrNull }),
    obj({ terms: list(obj({ id: str, name: str, current: bool })) }),
    obj({ keyword: str, term_id: strOrNull, ...yanhe2Page }),
    obj({ account: strOrNull, ...yanhe2Page }),
    obj({ course: yanhe2Course, sessions: list(yanhe2Session), note: str }, ['note']),
    obj({
      session: obj({
        id: str,
        course_id: str,
        title: str,
        subtitle: str,
        teacher: str,
        room: str,
        started_at: strOrNull,
        ended_at: strOrNull,
        duration: num,
        status: oneOfStrings('upcoming', 'live', 'processing', 'playable', 'ended', 'unknown'),
        streams: obj({ screen: bool, camera: bool, mic: bool }),
      }),
    }),
    obj({
      view: { const: 'all_courses' },
      date: str,
      page: int,
      last_page: int,
      total: int,
      periods: list(obj({ name: str, begin: str, end: str, sessions: list(yanhe2Session) })),
    }),
    obj({
      view: { const: 'my_courses' },
      start: str,
      end: str,
      days: list(obj({ date: str, sessions: list(yanhe2Session) })),
    }),
    obj({ output_dir: str, dry_run: bool, waited: bool, items: list(yanhe2Item) }),
    extractData,
  ],
};

const settingValue: JsonSchema = { anyOf: [str, num, bool, { type: 'null' }] };
/** `config`, `config <key>` or `config <key> <value>`. */
export const CONFIG_SCHEMA = {
  anyOf: [
    obj({ settings: { type: 'object', additionalProperties: settingValue } }),
    obj({ key: str, value: settingValue, previous: settingValue, changed: bool, setting: str }),
    obj({ key: str, value: settingValue, setting: str }),
  ],
};

/** `schema` describes itself: an object, not checked field by field. */
export const SCHEMA_SCHEMA = obj({ program: str, version: str, commands: list({ type: 'object' }) });
