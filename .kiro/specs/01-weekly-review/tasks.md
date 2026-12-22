# Tasks: 01 Weekly review

Tickets for the redesign in `requirements.md` and `design.md` in this folder.
Backend tasks come first; each frontend task depends on the backend tasks whose
API it calls.

## Rules for every task

- Read `requirements.md` and the `design.md` sections the task names under
  **Design** before you start. Where the two differ, `requirements.md` wins.
- Change only the paths in the task's **Scope**, and only paths your role owns
  in `.github/agents.json`. If the task needs a change outside them, finish the
  rest and say so in your final message.
- There is no database and no FFmpeg where the agents run. Put rules in pure
  functions (Rust: `src/review/`, no `sqlx`, `tokio` or file system; TypeScript:
  `frontend/src/review/`, no React imports) and unit-test them with
  `cargo test`. On the frontend, `tsc --noEmit` and the Vite build must pass.
  SQL is checked by a reviewer against `design.md`.
- `bash scripts/check.sh` must pass: `cargo clippy -D warnings`, `cargo test`,
  the frontend type check and the build.
- Pure functions in `src/review/` that have no caller yet would fail clippy's
  `dead_code` check. Task 2 declares the module in `src/main.rs` as
  `#[allow(dead_code)] // removed in task 14` above `mod review;`. Task 14
  removes that line. No other `allow` is added to get past a lint.
- Never edit a migration that is already in `migrations/` on `main`. A schema
  or data change is a new file. No migration deletes, drops or truncates.
- Use fake data only in code, tests and fixtures: boxes "Sample Lake Trip" and
  "Test Birthday", event "Fake Camp Week", files `CLIP_0001.MP4` and up.
- Keep the owner's names in UI text: Box, Event, Best, Note, Thrown out,
  New since last time, the older pile, Send to Resolve, Best of <year>.
- One concern per task. Stay well under `max_changed_lines` (1500) in
  `.github/agents.json`.
- Each task leaves the app building and the existing pages working, except
  what the task removes on purpose.

- [x] 1. Add the weekly review schema migration
  - Agent: `backend-dev` · Depends on: none
  - Scope: `migrations/20261220000000_weekly_review_schema.sql`
  - Design: D2.1 New columns on `videos`, D2.2 The clip day and time zone, D2.3 `events` table, D2.4 `day_notes` table, D2.5 `settings` table, D3. Migrations
  - Acceptance:
    - One new file in `migrations/`; no existing migration changed (`git diff origin/main --stat -- migrations` lists only the new file).
    - It creates the `shoebox_clip_day` function, the columns `reviewed_at`, `is_best`, `discarded_at`, `hidden_override` and the generated stored column `local_date` on `videos`, the tables `events`, `day_notes`, `settings`, the three indexes in D3, and the `short_clip_seconds` = `3` row, exactly as written in D2 and D3.
    - `events` has `CHECK (first_day <= last_day)` and a unique `name`; `day_notes.note` has the 10,000-character check.
    - The file has no `DELETE`, `DROP`, `TRUNCATE` or `UPDATE`; every `CREATE` uses `IF NOT EXISTS` (or `OR REPLACE` for the function).
    - `cargo build` passes (`sqlx::migrate!` embeds the file).
  - _Requirements: R1.3, R1.4, R1.6, R1.8, R1.9, R7.1, R8.1_

- [x] 2. Add the data migration and its pure mapping rules
  - Agent: `backend-dev` · Depends on: 1
  - Scope: `migrations/20261220000001_weekly_review_data.sql`, `src/review/mod.rs`, `src/review/state.rs`, `src/review/events.rs`, `src/main.rs`
  - Design: D3.1 Rating to Best (R8.3), D3.2 Old event values to Events (R8.5), D3.3 Reviewed state (R8.6), D3.4 Not migrated, on purpose, D3.5 Check at the end of the data migration, D5. Backend pure logic (`src/review/`), D5.2 `src/review/state.rs`, D5.3 `src/review/events.rs`
  - Acceptance:
    - The new migration holds the SQL of D3.1, D3.2, D3.3 and the check of D3.5, in that order, and nothing else. It has no `DELETE`, `DROP` or `TRUNCATE`, never sets `discarded_at`, and never writes `description`, `tags`, `location`, `missing`, `people`, `video_people` or `video_shoeboxes`.
    - `src/main.rs` declares `mod review;` under `#[allow(dead_code)] // removed in task 14`.
    - `review::state::legacy_is_reviewed(&LegacyClip)` returns false only when rating, description, location and event are all `None` and tag and person counts are 0. Unit tests cover each field alone making it true, and a clip with only a Box staying false.
    - `review::state::is_reviewed` and `review::state::review_state` exist with unit tests for `not_started`, `in_progress` and `done`.
    - `review::events::migration_event_spans` trims names, skips empty ones, gives one span per name in one year and `<name> (<year>)` spans when a name's days fall in more than one year. Unit tests use the rows of the D3.2 table and check every span.
    - A unit test feeds the D3.1 sample rows through a `rating_to_best(Option<i32>) -> bool` helper: 4 and 5 are true; 1, 2, 3 and `None` are false.
  - _Requirements: R1.8, R1.10, R8.1, R8.2, R8.3, R8.4, R8.5, R8.6, R8.7, R8.8, R8.9, R8.10_

- [x] 3. Add best, reviewed and thrown out fields to the models
  - Agent: `backend-dev` · Depends on: 1
  - Scope: `src/models/video.rs`, `src/models/review.rs`, `src/models.rs`, `src/services/video.rs`, `src/services/shoebox.rs`, `src/services/scanner.rs`
  - Design: D2.1 New columns on `videos`, D2.6 Rust models, D4.1 The clip shape
  - Acceptance:
    - `Video` gains `reviewed_at: Option<DateTime<Utc>>`, `is_best: bool`, `discarded_at: Option<DateTime<Utc>>`, `hidden_override: bool` and `local_date: NaiveDate`, serialised with those names.
    - New `src/models/review.rs` defines `Event`, `EventRef`, `BoxRef`, `DayNote`, `Settings` and `Clip` as in D2.6 and D4.1, re-exported from `src/models.rs`.
    - Every query that maps rows into `Video` selects the new columns (a reviewer checks each `SELECT` with an explicit column list).
    - A unit test serialises a sample `Clip` with fake values and checks the JSON keys match D4.1, including `local_date`, `time_of_day`, `is_short`, `boxes` and `events`.
    - `cargo clippy` and `cargo test` pass.
  - _Requirements: R1.4, R1.6, R1.8_

- [x] 4. Add the best, throw out, restore and reviewed routes
  - Agent: `backend-dev` · Depends on: 3
  - Scope: `src/routes/video.rs`, `src/services/video.rs`, `src/review/state.rs`
  - Design: D4.3 Clip decision routes (in `src/routes/video.rs`), D2.1 New columns on `videos`
  - Acceptance:
    - The routes in the D4.3 table exist with those methods, paths and bodies, each returning the updated `Clip`: `PUT`/`DELETE /{id}/best`, `POST /{id}/discard`, `POST /{id}/restore`, `POST`/`DELETE /{id}/reviewed`, `PUT /{id}/hidden-override`, `PUT /{id}/state`, `POST /bulk-discard`. `/bulk-discard` is registered before `/{id}`.
    - Discard and restore SQL change only `discarded_at` (and `reviewed_at` if NULL on discard); no file operation is called (a reviewer checks there is no `std::fs` or `tokio::fs` in these handlers).
    - `PUT /{id}/state` writes boxes, best, note, discarded and `reviewed_at` in one transaction.
    - The Note limit is a pure `review::state::validate_note(&str) -> Result<(), NoteError>`: 10,000 characters pass, 10,001 fail, counted in characters, not bytes (unit test with a multi-byte character). `PUT /api/videos/{id}` and `PUT /{id}/state` return 400 above the limit.
    - An unknown id returns 404.
  - _Requirements: R1.4, R1.5, R1.6, R1.7, R1.8, R3.4, R3.6, R3.7, R7.2_

- [x] 5. Add the settings store and the short-clip rule
  - Agent: `backend-dev` · Depends on: 3
  - Scope: `src/review/short.rs`, `src/review/mod.rs`, `src/services/settings.rs`, `src/services/mod.rs`, `src/routes/settings.rs`, `src/routes/mod.rs`
  - Design: D2.5 `settings` table, D4.5 Settings, shoeboxes and video list, D5.4 `src/review/short.rs`
  - Acceptance:
    - `GET /api/settings` returns `{ "short_clip_seconds": <n> }`; `PUT /api/settings` saves it and returns it. Both are nested in `src/routes/mod.rs`.
    - A pure `parse_short_clip_seconds` returns 400-style errors for -1, 61, 2.5 and a string, and accepts 0, 3 and 60 (unit tests). A stored value that is missing or invalid reads as 3 (unit test).
    - `review::short::is_short` is false for setting 0, for unknown duration and for `hidden_override`, and true for 2,999 ms at 3 s but false for 3,000 ms (unit tests).
    - `review::short::split_short` keeps the input order in both lists (unit test).
  - _Requirements: R7.1, R7.3, R7.4, R7.5, R7.6, R7.7_

- [x] 6. Replace the event routes with Event day spans
  - Agent: `backend-dev` · Depends on: 3
  - Scope: `src/review/events.rs`, `src/services/event.rs`, `src/routes/event.rs`
  - Design: D2.3 `events` table, D4.4 Events routes (replace `src/routes/event.rs` and `src/services/event.rs`), D5.3 `src/review/events.rs`
  - Acceptance:
    - `GET /api/events`, `POST /api/events`, `PUT /api/events/{id}` and `DELETE /api/events/{id}` work as in the D4.4 table. The old `/usage`, `/update` and `DELETE /{event}` string routes are gone.
    - `review::events::validate_span` rejects a first day after the last day; the routes return 400 for it and 409 for a duplicate name. Names are trimmed and must be 1-100 characters (400 otherwise).
    - `review::events::event_contains` is inclusive at both ends and `events_for_day` lists overlapping Events by `first_day`, then name (unit tests for both edges, the day before and after, and two overlapping Events).
    - `DELETE` removes only the `events` row; no `videos` row is touched (reviewer checks the SQL).
  - _Requirements: R1.3, R1.10, R1.11_

- [x] 7. Add the days list with the new and older piles
  - Agent: `backend-dev` · Depends on: 4, 5, 6
  - Scope: `src/review/day.rs`, `src/review/mod.rs`, `src/services/day.rs`, `src/services/mod.rs`, `src/routes/day.rs`, `src/routes/mod.rs`
  - Design: D2.2 The clip day and time zone, D4.2.1 `GET /api/days?today=YYYY-MM-DD`, D5.1 `src/review/day.rs`
  - Acceptance:
    - `GET /api/days?today=YYYY-MM-DD` returns the D4.2.1 shape: `new`, `older` (with `day_count`, `clip_count`, `days`), `boxes` with not-thrown-out clip counts, and `best_years`. A bad `today` is 400; no `today` uses the server's local date.
    - `review::day::clip_day` passes the D5.1 tests: a valid `created_date` gives its first 10 characters with no zone change; `2026-02-30`, garbage and `None` fall back to `created_at`'s date.
    - `review::day::split_piles` puts `today - 13` and a future day in `new`, `today - 14` in `older`, leaves days with no unreviewed clips out of both, and sorts each newest first (unit tests).
    - Each day summary carries date, clip count, total duration, the Events it falls in and `review_state`; thrown out clips count only in `thrown_out_count`.
  - _Requirements: R1.9, R1.10, R2.1, R2.2, R2.4, R2.6, R2.7_

- [x] 8. Add the one-day route for the watch flow and end of day
  - Agent: `backend-dev` · Depends on: 7
  - Scope: `src/review/day.rs`, `src/services/day.rs`, `src/routes/day.rs`
  - Design: D4.2.2 `GET /api/days/{date}?today=YYYY-MM-DD`, D5.1 `src/review/day.rs`, D5.4 `src/review/short.rs`
  - Acceptance:
    - `GET /api/days/{date}` returns the D4.2.2 shape: `day`, `note`, `clips` (not short, not thrown out, oldest first), `short_clips`, `thrown_out`, `summary` and `next_day`/`previous_day`. A day with no clips returns 200 with empty lists; a bad date is 400.
    - Clips sort by `created_date` string, then `created_at`, then `file_name` (a pure sort helper with a unit test).
    - `review::day::next_day_in_pile` and `previous_day_in_pile` stay inside the day's pile and return `None` at the end (unit tests for a new-pile day, an older-pile day and the last day).
    - A pure `day_summary` builds `summary` (reviewed, boxed per Box, best, with note, thrown out, still unreviewed) from a list of clips; unit test with fake clips.
  - _Requirements: R3.1, R3.2, R4.2, R4.4, R4.5, R7.2_

- [x] 9. Add the day strip and the Event summary
  - Agent: `backend-dev` · Depends on: 7
  - Scope: `src/review/strip.rs`, `src/review/events.rs`, `src/review/mod.rs`, `src/services/day.rs`, `src/routes/day.rs`, `src/services/event.rs`, `src/routes/event.rs`
  - Design: D4.2.3 `GET /api/days/strip?around=YYYY-MM-DD&days=14`, D4.4 Events routes (replace `src/routes/event.rs` and `src/services/event.rs`), D5.3 `src/review/events.rs`, D5.5 `src/review/strip.rs`
  - Acceptance:
    - `GET /api/days/strip?around=&days=` returns `days` consecutive dates with no gaps, as in D4.2.3; `days` outside 1-60 is 400. The route is registered before `/{date}`.
    - `review::strip::build_strip` unit tests cover even and odd `days`, `days = 1`, zero-count gap days, and a month and a year boundary.
    - `GET /api/events/{id}/summary` returns the D4.4 summary shape; unknown id is 404.
    - `review::events::bracket_totals` sums only days inside the span (unit test with days before, inside and after).
  - _Requirements: R1.3, R1.10, R3.3_

- [x] 10. Add the day Events and day note routes
  - Agent: `backend-dev` · Depends on: 7
  - Scope: `src/review/events.rs`, `src/services/day.rs`, `src/routes/day.rs`, `src/models/review.rs`
  - Design: D2.4 `day_notes` table, D4.2.4 `PUT /api/days/{date}/events`, D4.2.5 `PUT /api/days/{date}/note`, D5.3 `src/review/events.rs`
  - Acceptance:
    - `PUT /api/days/{date}/events` follows the D4.2.4 rules and changes nothing when it returns 404 or 409.
    - `review::events::apply_day_events` unit tests: widen a listed Event to the day; narrow an unlisted Event at its first day and at its last day; 409 error for a day strictly inside an unlisted span and for a one-day Event; unknown id error.
    - `PUT /api/days/{date}/note` trims the note, deletes the row when empty, returns 400 over 10,000 characters, and returns `{ "date", "note" }`.
  - _Requirements: R1.3, R1.11_

- [x] 11. Add clip counts to the shoebox list
  - Agent: `backend-dev` · Depends on: 3
  - Scope: `src/services/shoebox.rs`, `src/routes/shoebox.rs`, `src/models/shoebox.rs`
  - Design: D4.5 Settings, shoeboxes and video list, D1.1 Where this design settles a choice
  - Acceptance:
    - `GET /api/shoeboxes` keeps today's fields and adds `clip_count` (thrown out clips not counted), `best_count`, `total_duration_ms` and `newest_day` per Box.
    - Box names are trimmed and must be 1-100 characters; a pure validator has unit tests for 0, 1, 100 and 101 characters. A duplicate name is 409.
    - Adding a clip to a Box it is already in returns success and leaves one `video_shoeboxes` row (reviewer checks the `ON CONFLICT DO NOTHING` or equivalent).
    - Deleting a Box deletes only the `shoeboxes` row and its `video_shoeboxes` links, never `videos` rows or files.
    - People are not copied into Boxes (D1.1); no route exposes a people-to-box merge.
  - _Requirements: R1.1, R1.2, R2.6, R5.1_

- [x] 12. Add Box, Event, year, Best and thrown out filters to the video list
  - Agent: `backend-dev` · Depends on: 5, 6
  - Scope: `src/services/video.rs`, `src/routes/video.rs`, `src/models/video.rs`
  - Design: D4.1 The clip shape, D4.5 Settings, shoeboxes and video list
  - Acceptance:
    - `GET /api/videos` returns a JSON array of `Clip` and accepts `box` (id or `none`), `event`, `year`, `day`, `best`, `hidden`, `discarded` (default `false`), `order`, `limit` and `offset` as in D4.5, combined with AND.
    - By default thrown out clips are left out of `GET /api/videos` and `POST /api/videos/search`.
    - `GET /api/videos/best-years` returns years with a Best, not-thrown-out clip, newest first; registered before `/{id}`.
    - Filter parsing is a pure function with unit tests: bad `year`, bad `day`, bad `order` and unknown `best` value each give an error that the route turns into 400.
    - All filter values reach SQL as bound parameters, never by string formatting (reviewer checks).
  - _Requirements: R1.6, R5.2, R6.1, R6.2_

- [x] 13. Stop writing rating, people and event, and remove the people routes
  - Agent: `backend-dev` · Depends on: 12
  - Scope: `src/models/video.rs`, `src/services/video.rs`, `src/routes/video.rs`, `src/routes/mod.rs`, `src/routes/person.rs`
  - Design: D2.6 Rust models, D4.5 Settings, shoeboxes and video list, D9. What is removed
  - Acceptance:
    - `CreateVideoDto`, `UpdateVideoDto` (so also `BulkUpdateVideoDto.update`) and `VideoSearchParams` no longer have `rating` or `people`; `VideoSearchParams` has no `unreviewed`; the `rating` sort is gone. The `params.unreviewed` block in `src/services/video.rs` is removed.
    - The API no longer writes `videos.event`; reading a clip still returns `rating` and `people`.
    - `src/routes/person.rs` is deleted and the `/people` nest is gone from `src/routes/mod.rs`. `PersonService`, the `people` and `video_people` tables and the `rating` column are kept.
    - A unit test deserialises an update body containing `"rating": 5` and checks the value is ignored (no field to receive it) or rejected, as the DTO chooses.
  - _Requirements: R8.8, R10.2, R10.7_

- [x] 14. Export by filter with date numbering and notes.txt
  - Agent: `backend-dev` · Depends on: 10, 12
  - Scope: `src/review/export_plan.rs`, `src/review/mod.rs`, `src/services/export.rs`, `src/routes/export.rs`, `src/models/video.rs`, `src/main.rs`
  - Design: D4.6 Export: `POST /api/export`, D4.6.1 Folder and safety, D4.6.2 File names, D4.6.3 `notes.txt` and `metadata.json`, D5.6 `src/review/export_plan.rs`
  - Acceptance:
    - `POST /api/export` accepts exactly one of `video_ids` or `filter` (else 400), plus `number_by_date`, `notes_file` and `best_only` defaulting to `false`, so today's `ExportPage.tsx` request still works. Thrown out clips are never exported.
    - Files are copied, never moved; no existing file is overwritten; the export folder must be inside the canonical `EXPORT_BASE_PATH` (400 otherwise).
    - `metadata.json` per clip has the D4.6.3 fields and no `rating` or `people`.
    - Unit tests for `safe_project_name` (`../x`, `a/b`, `.hidden`, all symbols, `Best of 2026`), `safe_file_name`, `plan_file_names` (padding at 999 and 1000 clips, duplicate names get `_2`), and `render_notes` (matches the D4.6.3 sample byte for byte, a two-line note, an empty note).
    - The `#[allow(dead_code)]` line above `mod review;` in `src/main.rs` is removed and clippy still passes.
  - _Requirements: R1.6, R5.4, R5.5, R5.6, R5.7, R6.4_

- [x] 15. Add the theme tokens, fonts, focus ring and reduced motion
  - Agent: `frontend-dev` · Depends on: none
  - Scope: `frontend/src/theme.ts`, `frontend/src/main.tsx`, `frontend/package.json`, `frontend/yarn.lock`
  - Design: D8. Visual design tokens, D8.1 Color tokens, D8.2 Type, D8.3 Size, focus and motion
  - Acceptance:
    - `theme.ts` adds every D8.1 token as `semanticTokens` with the listed light and dark values; the existing `brand`, `accent`, `success`, `warning` and `error` scales stay.
    - `fonts.body`, `fonts.heading` and `fonts.note` match D8.2; `@fontsource/dm-sans` and `@fontsource/caveat` are dependencies and imported in `main.tsx`; no remote font URL is added.
    - `Button.baseStyle` no longer sets `outline: 'none'`; a global `*:focus-visible` rule uses `focus.ring`; Button `md` and `sm` sizes have `h: '11'` and `minW: '11'`.
    - The app is wrapped in `<MotionConfig reducedMotion="user">` and global styles set `transition: none` under `prefers-reduced-motion: reduce`.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R9.2, R9.3, R9.6, R9.7, R9.9_

- [x] 16. Restructure the navigation with a More menu
  - Agent: `frontend-dev` · Depends on: 15
  - Scope: `frontend/src/components/Layout.tsx`
  - Design: D7.1 Routes and navigation
  - Acceptance:
    - The top bar shows Home and a **More** menu button (Chakra `Menu`, `FaEllipsisH`, `aria-label="More"`) holding Bulk Edit, Missing, Manage, System, a divider, then Export. Items for pages that do not exist yet are added by the task that adds the page.
    - The mobile drawer lists the same items in the same order.
    - The menu opens, moves and closes with the keyboard (Chakra `Menu` default) and each item has a visible focus ring.
    - Unreviewed and Timeline stay in the nav until tasks 31 and 32 remove them.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R9.1, R9.2, R9.5, R9.6, R10.9_

- [x] 17. Add the API client types and calls for the review flow
  - Agent: `frontend-dev` · Depends on: 4, 5, 6, 7, 8, 9, 10, 11, 12, 14
  - Scope: `frontend/src/api/client.ts`
  - Design: D4.1 The clip shape, D4.2 Day routes (new `src/routes/day.rs`, nested at `/days`), D4.3 Clip decision routes (in `src/routes/video.rs`), D4.4 Events routes (replace `src/routes/event.rs` and `src/services/event.rs`), D4.5 Settings, shoeboxes and video list, D4.6 Export: `POST /api/export`, D7. Frontend
  - Acceptance:
    - Types `Clip`, `DaySummary`, `DayDetail`, `StripDay`, `EventSpan`, `EventSummary`, `Settings`, `ExportFilter` match the JSON in D4.
    - `dayApi` (list, get, strip, setEvents, setNote), `settingsApi` (get, update), `eventSpanApi` (list, create, update, delete, summary) and new `videoApi` methods (setBest, discard, restore, markReviewed, unmarkReviewed, setHiddenOverride, setState, bulkDiscard, list with filters, bestYears) call the D4 paths and methods.
    - `exportApi` accepts the new request fields; `shoeboxApi` list returns the new count fields.
    - Existing exports (`videoApi`, `eventApi`, `personApi`, `rating` fields) stay, so every existing page still compiles; later tasks remove them.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R1.4, R1.6, R1.8, R2.1, R3.4, R5.4, R6.1, R7.4_

- [x] 18. Rewrite HomePage around New since last time
  - Agent: `frontend-dev` · Depends on: 16, 17
  - Scope: `frontend/src/pages/HomePage.tsx`, `frontend/src/components/home/DayRow.tsx`, `frontend/src/review/format.ts`
  - Design: D7.2 HomePage, D7.9 Pure frontend helpers (`frontend/src/review/`), D8.1 Color tokens
  - Acceptance:
    - Home calls `dayApi.list` with `localToday()` and shows a "New since last time" section of `DayRow`s, newest first: date, Event names, clip count, total duration, progress text, and a Watch link to `/watch/<date>`.
    - "The older pile" shows its clip and day count, collapsed; Show expands the same `DayRow`s.
    - With nothing new and an empty older pile, one line "Nothing new to watch." links to `/boxes`.
    - Box links with clip counts and a "Best of <current year>" link to `/best/<year>` are shown.
    - `format.ts` exports `formatDuration`, `formatDay`, `localToday` with no React import.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R2.1, R2.2, R2.3, R2.4, R2.5, R2.6, R9.9_

- [x] 19. Add the keyboard map and Box slot helpers
  - Agent: `frontend-dev` · Depends on: none
  - Scope: `frontend/src/review/keymap.ts`, `frontend/src/review/boxSlots.ts`
  - Design: D7.4 Keyboard map, D7.9 Pure frontend helpers (`frontend/src/review/`)
  - Acceptance:
    - `keyToAction` returns the D7.4 action for every key in the table, either letter case, `f` as an alias for Best; `null` with Ctrl, Meta or Alt held; and only `leaveNote` (for Esc) when `inEditable` is true.
    - `isEditableTarget` is true for `input`, `textarea`, `select` and `contenteditable` elements.
    - `nextSlots(recent, used)` returns most-recent first, at most 9, no duplicates.
    - Neither file imports React. The `WatchAction` type is exhaustive: a `switch` over it with a `never` check compiles.
    - `tsc --noEmit` passes.
  - _Requirements: R3.8, R3.10, R3.11_

- [x] 20. Build WatchDayPage with the player and control column
  - Agent: `frontend-dev` · Depends on: 16, 17, 19
  - Scope: `frontend/src/pages/WatchDayPage.tsx`, `frontend/src/components/watch/VideoPlayer.tsx`, `frontend/src/components/watch/ControlColumn.tsx`, `frontend/src/components/watch/BoxPicker.tsx`, `frontend/src/components/watch/NoteField.tsx`, `frontend/src/App.tsx`
  - Design: D7.3 WatchDayPage, D7.3.1 `VideoPlayer`, D7.3.2 `ControlColumn`, D7.4 Keyboard map, D7.9 Pure frontend helpers (`frontend/src/review/`), D8.3 Size, focus and motion
  - Acceptance:
    - `/watch/:day` plays the day's `clips` one at a time, oldest first, and shows "clip N of M".
    - The control column shows file name, time of day, duration, Events, Boxes, Best and Note, and a Shortcuts toggle listing the D7.4 keys.
    - Best, Box slots 1-9, Box picker (search and create), Note, Throw out, Keep & next, Previous and Undo each have a visible button and the D7.4 key, handled through `keyToAction` from one `window` `keydown` listener.
    - Each decision awaits its request before showing as done; on failure a toast shows and the clip stays. Throw out moves to the next clip. Undo sends the saved state to `PUT /api/videos/{id}/state`.
    - Box slot numbers change only when moving to another clip (`nextSlots`).
    - A visually hidden `role="status"` `aria-live="polite"` region announces Saved, Thrown out, Undone and errors. Best and Box state show an icon and a word, not color alone; icon-only buttons have `aria-label`.
    - After the last clip the page moves to the `'end'` phase (a placeholder until task 24).
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R3.1, R3.2, R3.3, R3.4, R3.5, R3.6, R3.7, R3.8, R3.9, R3.10, R4.1, R9.1, R9.4, R9.5, R9.8_

- [x] 21. Add the AroundThisDay strip to the watch page
  - Agent: `frontend-dev` · Depends on: 9, 20
  - Scope: `frontend/src/components/watch/AroundThisDay.tsx`, `frontend/src/pages/WatchDayPage.tsx`
  - Design: D7.3.4 `AroundThisDay`, D4.2.3 `GET /api/days/strip?around=YYYY-MM-DD&days=14`
  - Acceptance:
    - The strip loads `dayApi.strip(day, 14)` and shows one cell per day: weekday letter, day number, a dot sized by clip count, and the unreviewed count as text.
    - The current day is outlined and has `aria-current="date"`; cells with clips are links to `/watch/<date>`, reachable with Tab.
    - Event spans show as a labelled bar above their cells.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R3.3, R9.1, R9.4_

- [x] 22. Add the ThisDay thumbnail strip to the watch page
  - Agent: `frontend-dev` · Depends on: 20
  - Scope: `frontend/src/components/watch/ThisDay.tsx`, `frontend/src/pages/WatchDayPage.tsx`
  - Design: D7.3.3 `ThisDay`
  - Acceptance:
    - A horizontal list shows the day's clip thumbnails; the current one has a 3px outline and `aria-current="true"`; reviewed ones show a check icon.
    - Clicking or pressing Enter on a thumbnail jumps to that clip; each thumbnail button has an `aria-label` with the file name.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R3.3, R9.1, R9.4, R9.5_

- [x] 23. Add the short clips tray to the watch page
  - Agent: `frontend-dev` · Depends on: 20
  - Scope: `frontend/src/components/watch/ShortClipsTray.tsx`, `frontend/src/pages/WatchDayPage.tsx`
  - Design: D7.3 WatchDayPage, D7.3.5 `ShortClipsTray`
  - Acceptance:
    - When `short_clips` is not empty, the `'short'` phase comes after the last clip and shows them in a grid titled "Short clips".
    - Each clip has Keep (marks reviewed) and Throw out; "Throw out all short clips" asks to confirm, then calls `videoApi.bulkDiscard`.
    - With no short clips the page goes straight to the end of day.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R7.2, R7.3, R9.1_

- [x] 24. Add the end of day screen
  - Agent: `frontend-dev` · Depends on: 20, 23
  - Scope: `frontend/src/components/watch/EndOfDay.tsx`, `frontend/src/pages/WatchDayPage.tsx`
  - Design: D7.3.6 `EndOfDay`, D4.2.2 `GET /api/days/{date}?today=YYYY-MM-DD`, D4.2.5 `PUT /api/days/{date}/note`
  - Acceptance:
    - After the last clip (and the short clips tray), the page refetches the day and shows: clips reviewed, clips per Box by name, Best, with a Note, thrown out.
    - Thrown out clips show as thumbnails, each with "Undo throw out" calling `videoApi.restore`.
    - Still-unreviewed clips are counted with a "Watch them" action that restarts the flow on them.
    - "Next day" links to `/watch/<next_day>` and is hidden when `next_day` is null; "Back to Home" links to `/`.
    - The day note field saves through `dayApi.setNote`.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R4.1, R4.2, R4.3, R4.4, R4.5, R1.7, R9.1_

- [ ] 25. Add the Boxes list and Box page
  - Agent: `frontend-dev` · Depends on: 16, 17
  - Scope: `frontend/src/pages/BoxesPage.tsx`, `frontend/src/pages/BoxPage.tsx`, `frontend/src/App.tsx`, `frontend/src/components/Layout.tsx`
  - Design: D7.5 BoxesPage and BoxPage, D7.1 Routes and navigation
  - Acceptance:
    - `/boxes` lists every Box with name, clip count and newest day, and can create, rename and delete a Box. Delete asks to confirm in an `AlertDialog` that says clips and files stay.
    - `/boxes/:id` lists the Box's clips by day, oldest first, with thumbnail, duration, Best and Note, using `videoApi.list({ box: id, order: 'oldest' })`.
    - From the Box page a clip can be taken out of the Box, marked or unmarked Best, have its Note edited, and be opened at `/videos/:id`.
    - "Boxes" is added to the main nav and the mobile drawer.
    - Best shows an icon and a word; icon-only buttons have `aria-label`.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R1.1, R1.2, R5.1, R5.2, R5.3, R9.1, R9.4, R9.5_

- [ ] 26. Add the Send to Resolve panel to the Box page
  - Agent: `frontend-dev` · Depends on: 14, 25
  - Scope: `frontend/src/components/SendToResolvePanel.tsx`, `frontend/src/pages/BoxPage.tsx`
  - Design: D7.7 SendToResolvePanel, D4.6 Export: `POST /api/export`
  - Acceptance:
    - The panel takes `filter`, `projectName`, `showBestOnly` and `hasOriginals` props and shows: project name, "Number files by date" (on), "Write notes.txt" (on), "Best clips only" (only when `showBestOnly`), "Use original files" (only when `hasOriginals`).
    - "Send to Resolve" posts the export with `filter.box` and shows "Copied N clips to" plus the `export_path` with a copy button; a failure shows the server's `error` text.
    - The Box page shows the panel with the Box name as project name, and `hasOriginals` true when any clip has `original_file_path`.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R5.4, R5.6, R5.7, R9.1_

- [ ] 27. Add the Best of year page
  - Agent: `frontend-dev` · Depends on: 26
  - Scope: `frontend/src/pages/BestOfYearPage.tsx`, `frontend/src/App.tsx`
  - Design: D7.6 BestOfYearPage, D7.7 SendToResolvePanel
  - Acceptance:
    - `/best/:year` is titled "Best of <year>" and lists Best clips of that year grouped by month, oldest first, each with thumbnail, day, Events, Boxes and Note, opening `/videos/:id`.
    - Previous and next year buttons use `videoApi.bestYears()` and are disabled when there is no such year.
    - The page shows `SendToResolvePanel` with `filter.year`, `best_only: true` and project name "Best of <year>".
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R6.1, R6.2, R6.3, R6.4, R9.1_

- [x] 28. Add the short clip setting to the System page
  - Agent: `frontend-dev` · Depends on: 17
  - Scope: `frontend/src/components/SettingsPanel.tsx`, `frontend/src/pages/SystemInfoPage.tsx`
  - Design: D7.10 Settings panel
  - Acceptance:
    - `/system` shows a "Short clip (seconds)" number input limited to 0-60, with the D7.10 help text and a Save button calling `settingsApi.update`.
    - A 400 from the server shows its message; a saved value reloads from `settingsApi.get`.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R7.1, R7.3, R7.4, R7.5_

- [x] 29. Add the Loose clips, Hidden and Thrown out views
  - Agent: `frontend-dev` · Depends on: 16, 17
  - Scope: `frontend/src/components/ClipList.tsx`, `frontend/src/pages/LooseClipsPage.tsx`, `frontend/src/pages/HiddenClipsPage.tsx`, `frontend/src/pages/ThrownOutPage.tsx`, `frontend/src/App.tsx`, `frontend/src/components/Layout.tsx`
  - Design: D7.8 Loose clips, Hidden and Thrown out views, D7.1 Routes and navigation
  - Acceptance:
    - `ClipList` shows thumbnails grouped by day with an actions slot.
    - `/loose` lists clips in no Box with a put-in-Box action; `/hidden` lists short clips with "Show as normal" and Throw out; `/thrown-out` lists thrown out clips with Restore and says files were never deleted.
    - "Loose clips" is in the main nav; Hidden and Thrown out are in the More menu after Export; the mobile drawer matches.
    - Thrown out state shows an icon and a word, not color alone.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R1.6, R1.7, R7.2, R9.1, R9.4_

- [ ] 30. Move Events to day spans in the Manage page and drop the free-text event field
  - Agent: `frontend-dev` · Depends on: 13, 17
  - Scope: `frontend/src/pages/ManagementPage.tsx`, `frontend/src/components/VideoForm.tsx`, `frontend/src/components/SearchFilters.tsx`, `frontend/src/pages/BulkEditPage.tsx`, `frontend/src/api/client.ts`
  - Design: D7.11 ManagementPage, D4.4 Events routes (replace `src/routes/event.rs` and `src/services/event.rs`), D2.1 New columns on `videos`
  - Acceptance:
    - The Events tab is a table of name, first day, last day and clip count, with Create, Edit (name and both days as date inputs) and Delete with a confirm, using `eventSpanApi`.
    - A first day after the last day shows the server's 400 message.
    - The free-text event picker is gone from `VideoForm.tsx`, `SearchFilters.tsx` and `BulkEditPage.tsx`; the old `eventApi` is removed from `client.ts` and no file imports it.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R1.11, R9.1_

- [x] 31. Remove the Unreviewed page
  - Agent: `frontend-dev` · Depends on: 18
  - Scope: `frontend/src/pages/UnreviewedPage.tsx`, `frontend/src/App.tsx`, `frontend/src/components/Layout.tsx`, `frontend/src/config.ts`
  - Design: D9. What is removed, D7.1 Routes and navigation
  - Acceptance:
    - `UnreviewedPage.tsx` is deleted, its nav item is gone, and the `unreviewed` block in `config.ts` is removed.
    - `/unreviewed` renders `<Navigate to="/" replace />`.
    - `grep -rn "UnreviewedPage\|config.unreviewed" frontend/src` finds nothing.
    - The Missing page and Tags still work (`/missing` route and nav item stay).
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R10.3, R10.5, R10.8, R10.9_

- [x] 32. Remove the Rated Videos Timeline page
  - Agent: `frontend-dev` · Depends on: 31
  - Scope: `frontend/src/pages/RatedVideosTimelinePage.tsx`, `frontend/src/App.tsx`, `frontend/src/components/Layout.tsx`
  - Design: D9. What is removed, D7.1 Routes and navigation
  - Acceptance:
    - `RatedVideosTimelinePage.tsx` is deleted and its nav item is gone.
    - `/timeline` renders `<Navigate to="/" replace />`.
    - `grep -rn "RatedVideosTimelinePage" frontend/src` finds nothing.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R10.4, R10.5, R10.8_

- [ ] 33. Remove the star rating from the UI
  - Agent: `frontend-dev` · Depends on: 13, 30, 32
  - Scope: `frontend/src/components/VideoCard.tsx`, `frontend/src/components/VideoForm.tsx`, `frontend/src/components/SearchFilters.tsx`, `frontend/src/pages/VideoDetailPage.tsx`, `frontend/src/pages/BulkEditPage.tsx`, `frontend/src/pages/ExportPage.tsx`, `frontend/src/pages/MissingVideosPage.tsx`, `frontend/src/api/client.ts`
  - Design: D9. What is removed
  - Acceptance:
    - No star rating display, input, filter or sort is left in the scoped files.
    - `client.ts` write and search types have no `rating`; the read type may keep `rating?: number` as read-only data.
    - `grep -rn "rating" frontend/src` finds only the read-only field in `client.ts`.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R10.1, R10.2, R10.8_

- [ ] 34. Remove the People UI
  - Agent: `frontend-dev` · Depends on: 13, 30, 33
  - Scope: `frontend/src/pages/ManagementPage.tsx`, `frontend/src/components/VideoForm.tsx`, `frontend/src/components/SearchFilters.tsx`, `frontend/src/components/VideoCard.tsx`, `frontend/src/pages/BulkEditPage.tsx`, `frontend/src/pages/VideoDetailPage.tsx`, `frontend/src/api/client.ts`
  - Design: D9. What is removed, D7.11 ManagementPage
  - Acceptance:
    - The People tab, the people picker, the people filter and the people chips are gone; `personApi` is removed from `client.ts`.
    - Write and search types in `client.ts` have no `people`; no file calls `/people`.
    - `grep -rn "personApi\|/people" frontend/src` finds nothing.
    - Tags, Locations and Shoeboxes tabs on `/manage` still work.
    - `tsc --noEmit` and the Vite build pass.
  - _Requirements: R10.6, R10.8, R10.9_
