---
name: autoslides-cli
description: Drive the AutoSlides desktop app and fetch Yanhekt (www.yanhekt.cn) and Yanhe 2.0 (aita.yanhekt.cn) lecture recordings from the command line with `autoslides` and `yhdl`. Use when asked to find a Yanhekt or Yanhe 2.0 course or session, list enrolled courses, pin (subscribe to) courses, suggest or build a course playlist (课程清单) such as the courses of a major, download recorded lectures, extract their slides, watch or manage the AutoSlides Download or Task panel, or read or change AutoSlides settings such as the output folder or connection mode.
---

# AutoSlides command line

AutoSlides installs two commands (Settings > Add-ons > Command Line > Install):

| Command | Runs | Account and settings | Use it for |
|---|---|---|---|
| `autoslides` | inside the running AutoSlides app; starts the app if it is closed | the app's signed-in account, its network route and its output folder | anything the user should see in the app: downloads in the Download panel (with auto-extraction), slide extraction tasks in the Task panel, the panels themselves, app settings |
| `yhdl` | in the terminal, with no window | anonymous where possible; its own flags (`--output`, `--intranet`, `--token`) | one-off downloads to another folder or route, scripts on a machine where the app is not open |

Prefer `autoslides` unless the user asks for a separate folder or route for one run, or the app is unavailable. `autoslides` takes no per-run overrides (no `--output`, `--intranet`, `--token`); those exist only on `yhdl`.

Yanhe 2.0 (aita.yanhekt.cn) is under `autoslides yanhe2` only: browsing, recording downloads, subtitles (`--stream subtitles`) and slide extraction (`yanhe2 extract`: its server slides when it has them, else a task that plays the recording). `yhdl` is Yanhekt only and extracts nothing. Its ids are not Yanhekt ids, so never pass one to a command outside `yanhe2`.

## Always use `--json`

Every command takes `--json`. Then stdout is exactly one object:

```json
{"ok": true, "data": {}}
{"ok": false, "error": {"code": "not_found", "message": "…", "hint": "…"}, "data": {}}
```

Progress and notices go to stderr; ignore them or show them to the user. Branch on `error.code` (or the exit code), never on message text. Pass `error.hint` on to the user; it says what to do next.

| Exit | `error.code` | What to do |
|---|---|---|
| 0 | — | done |
| 1 | `failed`, `extraction_failed`, `output_folder_busy`, `caption_timing_unknown`, `already_exists` | read the message; `already_exists`: a playlist has that name, so add to it or ask for another name; for downloads, `data.items` says which failed. `search --each` with some searches failed: `data` still has the courses the others found, and `data.failed` says which to run again. `extraction_failed`: a slide extraction or its post-processing failed or was cancelled (with `download --wait-extraction` the video files are fine; `items[]` says which and why). `caption_timing_unknown`: the Yanhe 2.0 transcript could not be matched to the recording, so no subtitles were written; retrying gives the same answer. Ask the user before rerunning with `--fallback-delay`, which writes them with a fixed, guessed delay. `output_folder_busy`: `output_dir` was not changed because downloads, extractions, tasks, post-processing or Lectures slide videos are still running; wait for them (`autoslides downloads wait`) or ask the user before cancelling anything |
| 2 | `usage` | the command line was wrong and nothing ran; fix the arguments (see `--help`) |
| 3 | `not_found`, `no_recording`, `no_transcript`, `no_server_slides`, `expired`, `term_unavailable` | wrong id, the session has no recording yet (or, for subtitles, no transcript), an earlier-term session that the course index on this computer or its course's session list cannot supply, or the course index does not hold that term; do not retry unchanged |
| 4 | `sign_in_required` (autoslides), `auth_required` (yhdl), `yanhe2_sign_in_required` (`autoslides yanhe2`) | ask the user to sign in to Yanhekt, or for the last code to Yanhe 2.0, in the AutoSlides window, then run it again |
| 5 | `network`, `rate_limited` | `network`: Yanhekt, Yanhe 2.0 or the AutoSlides Index could not be reached; check the connection or `connection_mode`. `rate_limited`: the AutoSlides Index is limiting this account's searches; wait as long as `error.hint` says (usually a minute) before running it again, and do not loop |
| 6 | `app_not_running`, `cli_control_disabled`, `app_version_mismatch` | the app could not start, the user turned off Allow Command-Line Control, or the running app is another version than the command (an update waiting for a restart); ask the user |
| 130 | `interrupted` | stopped by Ctrl-C. An `autoslides` download keeps going in the app |

`autoslides schema` (or `yhdl schema`) prints every command, option, data shape and code as JSON. Use it as the source of truth if anything here disagrees.

## Ids and links

- Courses and sessions are numbers. Outside `yanhe2`, a Yanhekt link works anywhere the id does: `https://www.yanhekt.cn/course/<id>`, `https://www.yanhekt.cn/session/<id>`. `yanhe2` takes ids only, no links.
- A bare number means whatever the command expects: a course for `course`, a session for `session` and `download`. Use `download --course <id>` for a whole course.
- `download -` reads session ids from stdin, one per line.

## Common tasks

```bash
# Find a course, then list its sessions
autoslides search 微积分 --json
# Several keywords, in several terms, in one run
autoslides search --each 代数 几何 概率 --term 2026-2027-1 --term 2025-2026-2 --json
autoslides course 70101 --json

# Download one lecture into the Download panel and wait until it finishes
autoslides download 850101 --json

# A whole course, screen and camera, without waiting
autoslides download --course 70101 --stream both --no-wait --json

# The classroom mic track (.aac) of every session of a course
autoslides download --course 70101 --stream audio --json

# See what would be written first; queues nothing
autoslides download --course 70101 --dry-run --json

# Extract a lecture's slides as a task (the Task panel's Start is pressed for you), waiting for them
autoslides extract 850101 --json
autoslides extract --course 70101 --dry-run --json

# Yanhe 2.0: server slides when it has them, else extracted from the recording
autoslides yanhe2 extract 70101 850101 --json

# Follow the Task panel
autoslides tasks --json
autoslides tasks wait --json

# Download and wait for the slides the app extracts afterwards (when extract_after_download is on)
autoslides download 850101 --wait-extraction --json

# Follow, cancel or retry what is in the panel
autoslides downloads --json
autoslides downloads wait --json
autoslides downloads wait --wait-extraction --json
autoslides downloads retry --all --json

# Cancel a slide extraction, or the AI filtering of its post-processing, keeping the download
autoslides downloads cancel --extraction 850101 --json
autoslides downloads cancel --ai-filter --all --json

# Yanhe 2.0: a session is always named with its course
autoslides yanhe2 status --json
autoslides yanhe2 mine --json
autoslides yanhe2 course 70101 --json
autoslides yanhe2 download 70101 850101 --stream both --json
autoslides yanhe2 download 70101 850101 --stream subtitles --json

# Yanhe 2.0 Calendar: your classes this week, or one page of every class that day
autoslides yanhe2 calendar --json
autoslides yanhe2 calendar 2026-09-21 --all --limit 20 --page 1 --json

# Pinned courses (Yanhekt subscriptions), and playlists
autoslides pins add 70101 --json
autoslides playlists create "数学专业" 70101 70102 --dry-run --json
autoslides playlists --json

# Settings the commands follow
autoslides config --json
autoslides config output_dir ~/Lectures
autoslides config connection_mode internal
```

A finished download's `path` is the absolute path of the `.mp4` (`.aac` for audio rows, `.srt` for subtitles) in the output folder it started with; in `downloads` it is `null` until the row is `completed`. Files that already exist are `skipped`, not downloaded again, unless you pass `--force`.

## Building a playlist

A playlist is a named, ordered list of courses, such as another major's. It does not pin or subscribe to its courses. When asked to suggest or build one:

1. **Plan the subjects from what you know**, in the order they are studied. Tell the user this order is general knowledge, not the school's official plan.
2. **Search this term and the last one** (`terms`, then `search --term`): some courses run only in autumn or only in spring. Search all the keywords in one run: `search --each 代数 几何 微分方程 概率 --term <this> --term <last> --json`. Use broad keywords, one per subject area, not one per course. It paces its requests, so it can take a minute or two. `searches` shows where `total` is more than `returned`: that keyword was too broad, so search a narrower one.
3. **Choose one class per subject.** Prefer classes of the major's own school: `college` says so for the current term. Earlier terms have no `college`, but one school's classes tend to have neighbouring ids, so compare with ones you are sure of. The same name may be taught to other majors, or to postgraduates.
4. **Check the choice.** `playlists create <name> <ids…> --dry-run --json` reports each current-term course's `level` (`本科` / `研究生`). For the main courses, `course <id> --json` shows whether the sessions have recordings; keep this to about 15 courses.
5. **Show the list and what you were unsure of, then create it** once the user agrees: the same command without `--dry-run`.

## Rules

- **Sign-in.** Every `autoslides` command that talks to Yanhekt needs the app signed in. `config` and `downloads` (except `retry`) stay inside the app and work signed out. Never ask the user for a token or password, and never pass one to `autoslides`.
- **Waiting.** `download` and `downloads wait` block until the downloads end, which can take many minutes per lecture. Use `--no-wait` and then `downloads wait` (or `downloads --json` to poll) when you need to do other work meanwhile.
- **Extracting slides.** `extract` / `yanhe2 extract` add tasks to the Task panel, as Add to Tasks does, and press Start (`--no-start` only queues). A playback task plays the recording in a window tab at the app's task speed (16× by default), so a lecture takes its length divided by the speed, plus post-processing (`post_process_after_task`). A Yanhekt lecture already extracted is `skipped` with its folder; re-extracting moves the old folder to the trash, so leave that to the user in the app. For Yanhe 2.0, server slides are saved without playback; `--server-only` asks for nothing else. The other route, the C++ extractor on a downloaded video, is `download` with `extract_after_download` on.
- **Slide extraction after a download.** Whether `autoslides` downloads are followed by slide extraction and post-processing is the app's settings' call (`extract_after_download`, `post_process_after_extraction`); there is no per-run option. Each queued item's `extraction_plan` says whether slides will come and, if not, why (`setting_off`, `extractor_not_ready`, `not_screen`, `not_taken`). `--wait-extraction` (on `download`, `yanhe2 download`, `downloads wait`) waits for them too and prints the slides folder; extraction plus AI filtering can take as long again as the download. Turn `extract_after_download` on only when the user asks.
- **Stopping.** Ctrl-C on `autoslides` stops waiting and queues nothing more (lectures and streams not yet added are skipped); what is already queued keeps going in the app. To stop a download, use `downloads cancel <item or session>`; to stop only its slide extraction, `downloads cancel --extraction <row>`; to stop only AI filtering, `downloads cancel --ai-filter <row>`. `tasks pause` stops the task queue; `tasks remove <task>` takes a task that is not running off the list; `tasks cancel --ai-filter <task>` stops only its AI filtering. Cancel anything only when the user asks.
- **Pins and playlists.** Change them only when the user asks. `playlists delete` deletes the playlist on all the user's devices and cannot be undone, and `pins remove` unsubscribes on Yanhekt too: do either only on an explicit request, never to tidy up.
- **Settings the command line cannot change.** `config` lists only the settings a command run needs. Proxies and other network details, download and task tuning (concurrent downloads, retries, task speed, parallel tasks) and the core image processing settings (SSIM, downsampling, the post-processing phases, AI filtering and its classifier) are configurable only in the app's Settings; if the user wants one changed, tell them where (Settings > Network, General, Download & Playback, Image Processing or AI).
- **Changing settings.** `autoslides config <key> <value>` saves at once, as if the user pressed Save in Settings, and the app uses it straight away. Change a setting only when the user asks for that change. For a different folder or route on one run, use `yhdl download … -o <dir>` or `--intranet` instead.
- **Output folder missing.** If `download` fails with "the AutoSlides output folder is not available", ask the user which folder to use, then run `autoslides config output_dir <absolute path>`. The folder must already exist.

Full options, data shapes and config keys: [references/commands.md](references/commands.md).
