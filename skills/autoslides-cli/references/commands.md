# Command reference

Every command takes `--json` and `-h/--help`. `autoslides schema` and `yhdl schema` print this as JSON from the code itself; when the two disagree, trust `schema`. Each command there also has `data_schema`, the JSON Schema of its `data` (`data_schema_version` 1): fields may be added within a version, never removed or retyped.

## `autoslides` (drives the app)

| Command | Arguments and options | Sign-in | `data` with `--json` |
|---|---|---|---|
| `search <keyword…>` | `--term <term>` (e.g. `2025-2026-1` or a name from `terms`; default the current term), `--limit <1-100>` (default 20), `--page <n>`, `--each` (below) | yes | the courses found, with paging, and `source`: `yanhekt`, `local` or `online` |
| `mine` | `--limit`, `--page` | yes | the account's enrolled courses, plus `account: {name, badge}` |
| `course <course id or link>` | `--no-sessions` | yes | the course, its `sessions` (each with `id`), plus `account` |
| `session <session id or link>` | — | yes | the session and which recordings it has |
| `terms` | — | yes | `{ terms }`, the values `search --term` accepts: the current term (`current: true`) and every earlier one back to `2023-2024-1` |
| `whoami` | — | yes | `{ signed_in: true, account, badge }` |
| `download <session…\|->` | `-s/--stream screen\|camera\|audio\|both` (default screen; audio = the classroom mic as `.aac`; both = screen + camera), `--course <id or link>`, `--dry-run`, `-f/--force`, `--no-wait`, `--wait-extraction` | yes | `{ output_dir, dry_run, waited, items: [Item] }` |
| `downloads [action] [row…]` | actions `list` (default), `wait`, `cancel`, `retry`, `clear`; `--all` with cancel or retry; `--wait-extraction` with wait; `--extraction` or `--ai-filter` with cancel | only `retry` | see below |
| `extract <session…\|->` | `--course <id or link>`, `--dry-run`, `--no-wait`, `--no-start` | yes | `{ output_dir, dry_run, started, waited, items: [ExtractItem] }` |
| `tasks [action] [task…]` | actions `list` (default), `wait`, `start`, `pause`, `remove`, `cancel --ai-filter`, `clear`; `--all` with remove or cancel | only `start` | see below |
| `pins [action] [course…]` | actions `list` (default), `add`, `remove` | yes | see below |
| `playlists [action] …` | actions `list` (default), `show`, `create`, `add`, `remove`, `move`, `rename`, `delete`; `--dry-run` with create or add; `--to <n>` with move | yes | see below |
| `config [key [value]]` | — | no | see below |
| `yanhe2 <action>` | see "`yanhe2`" below | yes, plus a Yanhe 2.0 session | by action |
| `schema` | — | no | the full contract |

With no arguments, `autoslides` just opens the app.

### Where `search` looks

The current term is searched on Yanhekt, unless the app's Settings > General > Search picks the course index for it. Earlier terms (back to `2023-2024-1`) always come from the course index: the copy on this computer, then the AutoSlides Index online (or online only, per that setting). Index results have no `title_en`, `college`, `classrooms` or `participants`; `course <id>` gives the details. A term the chosen index does not hold is `term_unavailable` (exit 3). The AutoSlides Index online needs a Yanhekt sign-in: `autoslides search` uses the app's account; `yhdl search` reads a token (below) only when it goes online, and fails with `auth_required` (exit 4) when there is none. Too many online searches in a minute give `rate_limited` (exit 5); wait as `error.hint` says, then search again. The copy on this computer needs no sign-in.

Yanhekt no longer serves earlier terms' sessions by id. For such a session, `session` and `download` find its course in the course index on this computer and take the session from that course's session list, which needs a sign-in: `autoslides` uses the app's account; `yhdl` reads a token (below) only then, and fails with `auth_required` (exit 4) when there is none. A session the index on this computer does not list, or that the list does not give, is `expired` (exit 3). Current-term sessions still need no sign-in. An expired course's `course` details come from the index (no `title_en` or `college`).

### `search --each`

`search --each <keyword…> [--term <term>]… [--limit <n>]` searches every argument as its own keyword (quote one with spaces), in every `--term` given (default the current term): at most 60 searches a run, with a pause between those that go online. `--limit` is per keyword and term, 50 by default; `--page` does not apply.

`{ searches: [{ keyword, term, source, total, returned }], failed: [{ keyword, term, code, message }], terms: [{ term, courses: [{ id, title, professors, college?, participants?, matched }] }] }`

A course is listed once per term; `matched` is the keywords that found it. `college` and `participants` are left out where the source has none (earlier terms). `total` above `returned` means there are more courses than shown. When only some searches fail, the answer is `ok: false` with the first failure's code, and `data` holds the rest; `not searched` in `failed` marks those skipped after a limit or repeated failures in that term.

### Where `mine` looks

Both commands read the selected saved account's cached enrolled courses (all known terms, newest first), with local `--page` / `--limit` paging. Only Yanhekt courses are returned, in the same data shape as before.

- **`autoslides mine`** starts the app's enrolled-list refresh in the background and returns the cached snapshot without waiting. With no cached courses, it waits only for Yanhekt's current-term list; earlier terms continue filling in after the command exits. Run `mine` again later to see them.
- **`yhdl mine`** only reads the cache; it never builds, refreshes or writes it. If the selected account has no cached courses, it asks Yanhekt for the current term only. An explicit or environment token uses the cache only if it matches a saved account; an unknown token never reads another account's cache.
- A sign-in token not matched to a saved account uses Yanhekt's current-term list directly in either command.

### `download` items

`Item = { session_id, course_id, course_title, session_title, stream: "screen"|"camera"|"audio"|null, status, path, error?: { code, message } }`

Only some rooms record a classroom mic. With `--stream audio`, a session without one is `failed` with `no_recording` (exit 3 when it is the only reason). `session` reports whether it has one (`session.mic`). A mic track can be silence when the room's microphone was off; the command line does not check.

`status` is `downloaded`, `skipped` (the file already exists), `planned` (`--dry-run`), `queued` (`--no-wait`) or `failed`. The command exits 1 if any item failed; the other items are still in `data.items`.

Items the app queued (or already had) also carry `extraction_plan` and `extraction` (see "Slide extraction" below). With `--wait-extraction` (not with `--no-wait`) the command waits until each screen item's extraction and post-processing settle, prints the slides folder after the video path, and exits 1 with `extraction_failed` if every download completed but an extraction did not.

### Slide extraction

After a screen download the app may extract slides with the C++ extractor and post-process them (duplicate removal, exclusion list, AI filtering). That is the app's settings' call (`extract_after_download`, `post_process_after_extraction`), never a per-run option.

`ExtractionPlan = { will_extract: true, post_process } | { will_extract: false, reason }`. Whether the row is extracted is decided when it is queued; `post_process` is the setting at that moment, read again when the extraction ends. `reason`: `not_screen` (only screen recordings are extracted), `setting_off` (`extract_after_download` is off), `extractor_not_ready` (the extractor is not installed or did not verify; Settings > Download & Playback), `not_taken` (the row was already in the panel, queued without extraction).

`Extraction = { state, progress: 0-100, error?, slides_dir, post_processing } | null` (null when none was taken). `state`: `pending` (waiting for the download or its turn), `extracting`, `normalizing` (reducing PNG colours), `post_processing`, then `completed`, `error` or `cancelled`. `slides_dir` is the slides folder once the extractor named it. `post_processing = { state: "queued"|"running"|"completed"|"failed", phase: "duplicates"|"exclusions"|"ai"|null, done, total, removed: { duplicates, excluded, ai }, failed, ai_cancellable, ai_cancel_requested, error? } | null`: `done`/`total` count the running phase, `removed` the slides each phase moved to the app's trash, `failed` the images the AI could not classify (kept). Cancelling AI filtering still ends `completed`: what was classified stays sorted and the rest stay slides.

### `extract`

Adds each recorded Yanhekt lecture to the Task panel, as a course page's Add to Tasks does, presses Start (unless `--no-start`, which also means `--no-wait`) and waits until every task has settled, post-processing included. A playback task plays the screen recording in a tab of the window at the task speed (16× by default), as many at once as Parallel Tasks allows (both in Settings > General), and extracts slides with the built-in extractor; post-processing follows when `post_process_after_task` is on, with the phases chosen in Settings > Image Processing. Without `--json` it prints each slides folder.

`ExtractItem = { session_id, course_id, course_title, session_title, task_id, method: "playback"|"server_slides"|null, status, slides_dir, slide_count?, post_processing: PostProcessing, error? }`. `status` is `extracted`, `skipped` (already extracted: `slides_dir` and `slide_count` are that folder's; or no recording yet in a `--course` list), `planned` (`--dry-run`), `queued` (`--no-wait`) or `failed`. A session with no screen recording is `failed` with `no_recording`. A task that fails is `failed` with `extraction_failed`; one whose slides came but whose post-processing failed is `extracted` with an `error`, and the run exits 1 with `extraction_failed`. Re-extracting a lecture moves its old folder to the system trash, so the command never does it; the user does it from the app, which asks first.

### `tasks`

Name tasks by `task_id` (from `tasks --json`) or by a Yanhekt session id or link, which takes every task of that session; a Yanhe 2.0 lecture with no Yanhekt session only by its `task_id`.

- `list` and `wait`: `{ output_dir, running, items: [TaskRow] }`. `running` is whether the queue runs (Start). `wait` with no tasks named waits for every task running or waiting, post-processing included, and prints each slides folder; it says so if the queue is paused. It exits 1 (`extraction_failed`) if a task failed or its post-processing did.
- `start` / `pause`: `{ action, running }`, the panel's Start and Pause. Pausing sends running tasks back to waiting. `start` needs the app signed in.
- `remove` and `cancel --ai-filter`: `{ action, target: "task"|"ai_filter", items: [TaskRow & { changed }] }`. `remove` takes tasks off the list; a running task is not removed (`changed: false`; pause first). `cancel --ai-filter` cancels AI filtering where the panel offers it (`ai_cancellable`); what was classified stays sorted and the job still completes. `--all` takes every task it applies to.
- `clear`: `{ removed }`, the panel's Clear Completed.

`TaskRow = { task_id, kind: "playback"|"server_slides", source: "yanhekt"|"yanhe2", yanhe2: { course_id, session_id } | null, session_id, course_id, course_title, session_title, status: "queued"|"in_progress"|"completed"|"failed"|"removed", progress: 0-100, error?, slides_dir, post_processing: PostProcessing, added_at, completed_at }`. `PostProcessing` is as under "Slide extraction" above.

### `downloads`

Name rows by `item_id` (from `downloads --json`) or by a Yanhekt session id or link, which takes every row of that session. A session with no rows is `not_found`. A number here is never a Yanhe 2.0 id: name a Yanhe 2.0 row by its `item_id`.

- `list` and `wait`: `{ output_dir, items: [Row] }`. `wait` with no rows named waits for everything unfinished; if nothing is running it answers at once with "Nothing is downloading." It exits 1 if a row it waited for failed. With `--wait-extraction`, `wait` also waits for each row's extraction (rows downloaded already but still extracting count as unfinished), prints each slides folder, and exits 1 with `extraction_failed` when an extraction did not complete. Without `--json`, `wait` prints each finished file's path on stdout; with `--json`, stdout is the one JSON answer and the paths are in `items[].path`.
- `cancel` and `retry`: `{ action, target, items: [Row & { changed: boolean }] }`. `changed: false` means the row was already finished (cancel) or was not failed or cancelled (retry). One of `--all` or a row is required. `target` is `download`, or with `cancel --extraction` `extraction` (the panel's Cancel on a waiting, extracting or colour-reducing extraction; the download is kept) and with `cancel --ai-filter` `ai_filter` (the Cancel on AI filtering, offered only while an LLM classifier runs it: `ai_cancellable`). With `--all` these take every row the panel offers that Cancel for; `changed: false` means it offered none.
- `clear`: `{ removed }`. It removes every finished and failed row, like the panel's Clear Completed.

`Row = { item_id, session_id, course_id, course_title, session_title, kind: "screen"|"camera"|"audio"|"subtitles", source: "yanhekt"|"yanhe2", yanhe2: { course_id, session_id } | null, status, progress: 0-100, path, error?, added_at, completed_at, extraction: Extraction }`

Row `status` is `queued`, `downloading`, `processing`, `completed`, `failed`, `cancelled` or `removed`. A row's `path` is the file the download wrote, in the folder it started with (`output_dir` cannot change while a row is unfinished); it is `null` until the row is `completed`. On a `yanhe2` row, `session_id` and `course_id` are the same lecture's Yanhekt ids (`""` / empty when Yanhekt lacks it); its Yanhe 2.0 ids are in `yanhe2`.

### `yanhe2`

Yanhe 2.0 as the account signed in to the app. That account needs a Yanhe 2.0 session; without one, every action but `status` fails with `yanhe2_sign_in_required` (exit 4). The command never starts a sign-in. Ids are Yanhe 2.0's own, and links are not accepted.

| Action | Arguments and options | `data` |
|---|---|---|
| `status` | — | `{ signed_in, account, badge, expires_at }` |
| `terms` | — | `{ terms: [{ id, name, current }] }` |
| `search <keyword…>` | `--term <id from terms>` (default every term), `--page <n>` | `{ keyword, term_id, page, last_page, total, courses: [Course] }` |
| `mine` | `--limit <1-100>` (default 20), `--page <n>` | `{ account, page, last_page, total, courses: [Course] }` |
| `course <course>` | — | `{ course: Course, sessions: [Session], note? }` |
| `session <course> <session>` | — | `{ session: Session & { duration, streams: { screen, camera, mic } } }` |
| `calendar [YYYY-MM-DD]` | the Calendar page's two views. Default **My Courses**: your classes in the Monday-Sunday week of that date (today in Beijing). `--all` **All Courses**: every class that day, often hundreds, paged with `--limit <1-100>` (default 20) and `--page <n>` | `{ view: "my_courses", start, end, days: [{ date, sessions }] }`, or with `--all` `{ view: "all_courses", date, page, last_page, total, periods: [{ name, begin, end, sessions }] }` |
| `extract <course> <session…>` or `extract <course> --all` | `--server-only`, `--dry-run`, `--no-wait`, `--no-start` | `{ output_dir, dry_run, started, waited, items: [ExtractItem] }` (see `extract`; ids are Yanhe 2.0's) |
| `download <course> <session…>` or `download <course> --all` | `-s/--stream screen\|camera\|audio\|both\|subtitles` (default screen; both = screen + camera; subtitles = the transcript as `.srt`), `--fallback-delay` (subtitles), `--dry-run`, `-f/--force`, `--no-wait`, `--wait-extraction` | `{ output_dir, dry_run, waited, items: [{ item_id, course_id, session_id, course_title, session_title, stream, status, path, delay?, extraction_plan?, extraction?, error? }] }` |

`Course = { id, title, teacher, college, term }`. `Session = { id, course_id, title, subtitle, teacher, room, started_at, ended_at, status }`, with `status` one of `upcoming`, `live`, `processing`, `playable`, `ended`, `unknown`. Only `playable` sessions can be downloaded; `--all` takes those. Yanhe 2.0 can list a stream it does not have: `session` still shows it, and its download fails with `no_recording` (exit 3), so try another `--stream`. In `download` items, `course_id` and `session_id` are Yanhe 2.0's, and `item_id` is the Download panel row (null when nothing was queued). Files are named as the same lecture's Yanhekt download, so both sites share one file; a lecture Yanhekt lacks has no ids in its name.

`--stream subtitles` saves the session's transcript as a SubRip `.srt` with the same stem as the screen file (`screen_….srt`), so players load it with the video. Its times carry the delay the app's captions use: the fixed one when the user set Yanhe 2.0 captions to a fixed delay, otherwise one measured for that lecture against the recording's audio. The first measurement of a lecture reads minutes of audio, so expect a wait before the row is queued; after that (or once the player has shown captions for it) it is instant. A lecture whose delay cannot be measured is `failed` with `caption_timing_unknown` (exit 1) and no file is written; one with no transcript is `failed` with `no_transcript` (exit 3). `--dry-run` measures nothing. With `--fallback-delay` (subtitles only), a lecture whose delay cannot be measured is written anyway with the fixed delay (`yanhe2_caption_delay`); its times may be early or late, so use it only when the user accepts that. A queued subtitles item carries `delay: { seconds, source }`, `source` being `measured`, `fixed` (`yanhe2_caption_mode` is `offset`) or `fallback`. Subtitle rows appear in `downloads` with `kind: "subtitles"`.

`extract` adds each lecture as the Curriculum list's Add to Tasks does: when Yanhe 2.0 has server slides for it, they are saved into the same lecture's Yanhekt slides folder (`method: "server_slides"`, no playback, no Start needed); otherwise a task plays the screen recording in the Yanhe 2.0 player and extracts its slides (`method: "playback"`). `--server-only` is the player's Save Slides: a lecture without server slides is `failed` with `no_server_slides` (exit 3). A lecture whose folder already holds slides is `skipped`. `--dry-run` asks whether each has server slides and says which way it would go (with `slides_dir` for server slides). Unlike Yanhekt `extract`, an already-extracted lecture is not looked up first, as in the app.

### `pins`

The account's pinned courses (its Yanhekt subscriptions). `add` and `remove` take course ids or links; `remove` also takes `yanhe2:<id>`, the id `list` prints for a course only Yanhe 2.0 has.

- `list`: `{ pins: [StoredCourse], account }`
- `add`: `{ action, items: [StoredCourse & { level, changed }], account }`. A course already pinned stays pinned (`changed: false`).
- `remove`: `{ action, items: [StoredCourse & { changed }], account }`. A course that is not pinned is `changed: false` with an empty title.

`StoredCourse = { id, yanhe2_id, title, title_en, professors, college, term }`. `level` is `本科`, `研究生` or null: Yanhekt gives it for current-term courses only. `course <id> --no-sessions` reports it too.

### `playlists`

Named, ordered lists of courses, at most 100 courses each and 40 characters in a name. Name a playlist by its `id` or its exact name.

- `list`: `{ playlists: [{ id, name, course_count }], account }`
- `show <playlist>`: `{ playlist: Playlist, account }`
- `create <name> [course…]`, `add <playlist> <course…>`: `{ action, dry_run, playlist, items: [StoredCourse & { level, changed }], account }`. Courses go in the order given; `add` appends, and a course already there keeps its place. `create` with a name in use is `already_exists` (exit 1).
- `remove <playlist> <course…>`: `{ action, playlist, items: [StoredCourse & { changed }], account }`
- `move <playlist> <course> --to <n>` (1 = first), `rename <playlist> <new name>`, `delete <playlist>`: `{ action, playlist, account }`

`Playlist = { id, name, courses: [StoredCourse] }`; `id` is null for a `create --dry-run`.

For both commands, `add` and `create` look every course up first; if one does not exist, the answer is `not_found` with the wrong ids and nothing is saved. An earlier term's course must be in the course index on this computer. The answer comes once the change is saved in the app; sending it to Yanhekt and the account's other devices follows in the background.

### `config`

- `config`: `{ settings: { key: value, … } }`
- `config <key>`: prints just the value (empty when unset); with `--json`, `{ key, value, setting }`
- `config <key> <value>`: saves it; `{ key, value, previous, changed, setting }`. A value the setting does not take is `usage` (exit 2), and nothing is saved.

| Key | Settings location | Takes |
|---|---|---|
| `output_dir` | General > Output Directory | an absolute path to an existing folder (`~` works); never created. Refused with `output_folder_busy` while the app has unfinished downloads, extractions, tasks, post-processing or Lectures slide videos |
| `connection_mode` | General > Connection Mode | `auto`, `internal` (campus intranet) or `external` (public network) |
| `intranet_interface` | Network > Intranet Network Interface | an interface name (`en0`) or one of this computer's IPv4 addresses; `default` for the system default |
| `extract_after_download` | Download & Playback > Run C++ Slide Extraction Automatically After Download | `true` / `false` |
| `post_process_after_extraction` | Download & Playback > Run Post-Processing After Extraction | `true` / `false` |
| `post_process_after_task` | Image Processing > Auto Post-Processing > Task Mode (After Each Task Completes) | `true` / `false` |
| `yanhe2_caption_mode` | Download & Playback > Yanhe 2.0 Captions | `auto` (each lecture's delay measured) or `offset` (`yanhe2_caption_delay` on every lecture). Applies to the player's captions and to subtitles |
| `yanhe2_caption_delay` | Download & Playback > Caption Delay | seconds, -600 to 600, kept to a tenth (negative: earlier). Used in `offset` mode and by `--fallback-delay` |

Booleans also take `on`/`off`, `yes`/`no` and `1`/`0`. These are the only settings the command line reads or changes: the ones a command run needs. Everything else is configurable only in the AutoSlides window: proxies and other network details (Settings > Network), download and task tuning (concurrent downloads, worker threads, retries, task speed, parallel tasks), and the core image processing settings (SSIM threshold and preset, downsampling, PNG colour reduction, the post-processing phases — duplicate removal, exclusion list, AI filtering — and the AI classifier; Settings > Image Processing and AI). If the user wants one changed, tell them where it is.

## `yhdl` (terminal only)

The same lookup commands (`search`, `mine`, `course`, `session`, `terms`, `whoami`, `schema`) and `download`, run without the app. It has no `downloads`, `extract`, `tasks`, `config` or `yanhe2`: those answer "needs the AutoSlides app".

- **Anonymous by default.** A token is read only when a request needs one: `mine`, the session list of `course`, `download --course`, `search` when it reads the online Index, and `session` / `download` for an earlier term's session (see "Where `search` looks"). Without one these fail with `auth_required` (exit 4). The token comes from, in order: `--token <token>`, `--account <name or student number>` (an account saved in AutoSlides), `YANHEKT_TOKEN`, then the account signed in to the app. A token is never saved or printed. `whoami` reports which one would be used, offline.
- **Route.** Public network unless `--intranet` (strict: no fallback to public). `--interface <name or IPv4>` picks the interface, only with `--intranet`. The app's Connection Mode is ignored; its proxy settings (`proxy_campus`, `proxy_other`, `proxy_url`) apply.
- **`download`.** Takes `-o/--output <dir>` for this run (created if needed); otherwise the app's output folder. Same `--stream`, `--course`, `--dry-run`, `--force`. Item `status` can also be `interrupted`; running the same command again resumes.
- `-v/--verbose` prints diagnostic logs to stderr.

```bash
# Every session of a course, piped into a download to a folder of your choice
yhdl course 70101 --json | jq -r '.data.sessions[].id' | yhdl download - -o ~/Lectures --json
```
