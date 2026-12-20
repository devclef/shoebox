# Requirements: 01 Weekly review

Source: GitHub issue #149, "Redesign around a weekly review flow: watch, box,
mark best, note, throw out". The issue body was not in the worktree when this
was written; the names and scope below come from the ticket that asked for this
spec. Names of things (Box, Event, Best, Note, Thrown out, New since last time,
the older pile, Send to Resolve, Best of <year>) are the owner's.

All examples use made-up data: boxes "Sample Lake Trip" and "Test Birthday",
event "Fake Camp Week", file `CLIP_0001.MP4`.

## Summary

Today shoebox is built around a search grid, a 1-5 star rating, an Unreviewed
page and a Rated Videos Timeline. The owner wants one weekly habit instead:
open Home, see what is new, watch it day by day, and for each clip put it in a
Box, mark it Best, write a Note, or throw it out. Finished boxes go to
DaVinci Resolve. At year end, Best of <year> shows the best clips.

## Where the code stands today

What the redesign builds on, read from `main` at commit `7ba4211`:

| Part | Today |
|------|-------|
| Clip | row in `videos` (`src/models/video.rs`) |
| Box | row in `shoeboxes`, linked by `video_shoeboxes` |
| Default box | `default_shoebox`, 4th `;` field of a media source entry (`src/config.rs`), applied in `src/services/scanner.rs` |
| Event | free-text column `videos.event`; `/api/events` lists distinct values (`src/services/event.rs`) |
| Rating | `videos.rating` 1-5 or NULL |
| Note | nearest field is `videos.description` |
| Unreviewed | `search` with `unreviewed=true` in `src/services/video.rs`: rating, description, location, event all NULL, and no tags or people |
| Day | `videos.created_date`, an ISO-8601 string from FFprobe `creation_time` |
| Export | `POST /api/export` copies files and writes `metadata.json` (`src/services/export.rs`) |
| Pages | `frontend/src/App.tsx` routes `/`, `/videos/:id`, `/unreviewed`, `/export`, `/bulk-edit`, `/manage`, `/missing`, `/system`, `/timeline` |

## Glossary

- **Clip**: one video file shoebox knows about (a `videos` row).
- **Box**: a named group of clips meant to become one edit. Today's
  "shoebox". A clip can be in more than one Box.
- **Event**: a named span of days, such as "Fake Camp Week", that clips fall
  into by their day.
- **Best**: a yes/no mark on a clip meaning "one of my best".
- **Note**: free text the owner writes on a clip.
- **Thrown out**: a mark meaning "I do not want this clip". It hides the clip.
  It never deletes the file.
- **Reviewed**: the owner has made a decision on the clip in the watch flow.
- **Day**: the calendar day a clip was shot.

## R1. The concepts

- R1.1 A Box has a name (unique, 1-100 characters) and an optional
  description. Existing shoeboxes are Boxes, with their names unchanged.
- R1.2 A clip can be in zero or more Boxes. Adding a clip to a Box it is
  already in changes nothing and is not an error.
- R1.3 An Event has a unique name, a first day and a last day, with first day
  on or before last day. A clip belongs to an Event when its day falls
  between those days, inclusive.
- R1.4 Best is a yes/no value on each clip, "no" by default.
- R1.5 A Note is free text on a clip, empty by default, at most 10,000
  characters.
- R1.6 Thrown out is a yes/no value on each clip, "no" by default. A thrown
  out clip does not appear on Home, in the watch flow, on a Box page, in Best
  of <year> or in a Send to Resolve export.
- R1.7 Throwing out a clip never deletes, moves or renames its file, and
  keeps its Boxes, Best and Note. Un-throwing it brings it back as it was.
- R1.8 A clip is reviewed once it has a reviewed time. Any decision on the
  clip in the watch flow (R3.4) sets that time if it is not set.
- R1.9 A clip's day is the date part of `created_date`. If `created_date` is
  missing or cannot be read, the day is the date part of `created_at`.
- R1.10 The day rule (R1.9), the reviewed rule (R1.8) and the Event
  membership rule (R1.3) are pure functions with unit tests that need no
  database.
- R1.11 On the Events tab of the Manage page (`/manage`), an Event can be
  created, renamed, have its first and last day changed, and be deleted.
  Deleting an Event never deletes clips. The server rejects a first day after
  the last day with a 400 response.

## R2. Home: New since last time

- R2.1 Home (`/`) shows a section titled "New since last time". It lists the
  not-reviewed, not-thrown-out clips whose day is within the last 14 days,
  counting today.
- R2.2 The section groups clips by day, newest day first. Each day shows its
  date, its clip count, its total duration, and the Event it falls in, if any.
- R2.3 Each day has a "Watch" action that opens the watch flow (R3) for that
  day.
- R2.4 Home shows "the older pile": the count of not-reviewed, not-thrown-out
  clips older than the 14-day window. Opening it lists those clips by day,
  newest first, with the same "Watch" action.
- R2.5 When there is nothing new and the older pile is empty, Home says so in
  one line and links to the Boxes list.
- R2.6 Home links to every Box with its clip count (thrown out clips not
  counted) and to Best of <current year>.
- R2.7 The window is a fixed 14 days (see Open questions, Q1). The window
  logic is a pure function with a unit test.

## R3. Watch and box

- R3.1 The watch flow (`/watch/:day`, day as `YYYY-MM-DD`) plays the day's
  not-thrown-out clips one at a time, oldest first, in one large player.
- R3.2 The flow shows progress as "clip N of M" for the day.
- R3.3 A context panel beside the player shows, for the current clip: file
  name, time of day, duration, the Event it falls in, its Boxes, Best, and
  Note. It also shows a strip of the day's clips with the current one marked,
  and the keyboard shortcuts.
- R3.4 Decisions on the current clip: put in a Box, take out of a Box, mark or
  unmark Best, write or edit the Note, throw out, and "keep and go next" with
  no other change. Each decision is saved to the server before the flow
  shows it as done; a failed save shows an error and keeps the clip on screen.
- R3.5 Putting a clip in a Box can create a new Box by typing a name that
  does not exist yet.
- R3.6 Throwing out a clip moves to the next clip.
- R3.7 The last decision can be undone with one key. Undo restores the clip's
  Boxes, Best, Note, Thrown out and reviewed time as they were before it.
- R3.8 Keyboard shortcuts work whenever focus is not in a text field:

  | Key | Action |
  |-----|--------|
  | Space | play / pause |
  | → or L | next clip (keep and go next) |
  | ← or H | previous clip |
  | B | mark / unmark Best |
  | N | focus the Note field |
  | Esc | leave the Note field |
  | X | throw out |
  | 1-9 | put in / take out of the Box with that number in the panel |
  | / | open the Box picker to search or create a Box |
  | U | undo last decision |
  | ? | show / hide the shortcut list |

- R3.9 Every shortcut action also has a visible button or control with the
  same effect, so the flow works with mouse or touch alone.
- R3.10 Box numbers 1-9 are the Boxes used most recently in the flow, shown
  with their numbers in the panel. The order does not change while a clip is
  on screen.
- R3.11 Key-to-action mapping is a plain function with a unit test or type
  check, separate from the page component.

## R4. End of day

- R4.1 After the last clip of a day, the flow shows the end-of-day screen.
- R4.2 It shows, for that day: clips reviewed, clips put in each Box (by Box
  name), clips marked Best, clips with a Note, and clips thrown out.
- R4.3 It lists the thrown out clips as thumbnails, each with an "Undo throw
  out" action.
- R4.4 It offers "Next day" (the next older day with not-reviewed clips in the
  same pile) and "Back to Home". "Next day" is hidden when there is none.
- R4.5 Clips of that day still not reviewed (skipped with ←) are counted, with
  a "Watch them" action.

## R5. Box page and Send to Resolve

- R5.1 A Boxes list (`/boxes`) shows every Box with name, clip count and
  newest clip day. A Box can be created, renamed and deleted there. Deleting a
  Box asks for confirmation and never deletes clips or files.
- R5.2 A Box page (`/boxes/:id`) lists the Box's not-thrown-out clips by day,
  oldest first, with thumbnail, duration, Best and Note.
- R5.3 From the Box page a clip can be taken out of the Box, marked or
  unmarked Best, its Note edited, or opened in the player.
- R5.4 The Box page has a "Send to Resolve" action. It exports the Box's
  not-thrown-out clips with the existing export (`POST /api/export`): files
  copied into a new folder under `EXPORT_BASE_PATH`, named with the date and
  the Box name.
- R5.5 The export's `metadata.json` includes, per clip, its day, Best, Note,
  Boxes and Event, and no longer includes `rating` or `people`.
- R5.6 Send to Resolve offers "use original files" when any clip has an
  `original_file_path`, as `ExportPage.tsx` does today.
- R5.7 After export the page shows the export folder path and the clip count.
  A failed export shows the server's error.

## R6. Best of <year>

- R6.1 A page `/best/:year` titled "Best of <year>" lists every Best,
  not-thrown-out clip whose day is in that year, grouped by month, oldest
  first.
- R6.2 The page lets the owner step to the previous and next year that has
  Best clips.
- R6.3 Each clip shows thumbnail, day, Event, Boxes and Note, and opens in the
  player.
- R6.4 The page has a "Send to Resolve" action that exports those clips as in
  R5.4-R5.7, with the folder named "Best of <year>".

## R7. Short-clip setting

- R7.1 There is one setting, "Short clip", in seconds: a whole number from 0
  to 60, default 3.
- R7.2 In the watch flow, clips shorter than the setting are left out of the
  one-by-one order and shown together at the end of the day as "Short clips",
  where each can be thrown out or kept, and all can be thrown out at once.
- R7.3 A value of 0 turns this off: every clip is watched one by one.
- R7.4 The setting is edited on the System page (`/system`) and kept on the
  server, so it survives a restart and is the same in every browser.
- R7.5 The server rejects a value outside 0-60 with a 400 response.
- R7.6 Clips with no known duration are never treated as short.
- R7.7 The short/long split is a pure function with a unit test.

## R8. Migration of existing data

- R8.1 Schema changes are new files in `migrations/`. No migration already on
  `main` is edited.
- R8.2 No clip, Box, Note or Box membership is lost. The count of rows in
  `videos`, `shoeboxes` and `video_shoeboxes` is the same before and after.
- R8.3 Every clip with `rating` 4 or 5 becomes Best. Clips with `rating` 1-3
  or NULL do not (see Open questions, Q3).
- R8.4 Each clip's `description` becomes its Note, character for character.
- R8.5 Each distinct non-empty `videos.event` value becomes an Event, with its
  first and last day set to the earliest and latest day of the clips that had
  it. If a clip's day cannot be found, the Event still exists and keeps the
  clip, by a direct link, so no tag of a clip to an Event is lost.
- R8.6 Clips that today's rule (the `unreviewed` filter in
  `src/services/video.rs`) does not count as unreviewed become reviewed, with
  their `updated_at` as reviewed time. All others stay not reviewed.
- R8.7 No clip is thrown out by the migration.
- R8.8 The `rating` column and the `people` and `video_people` tables are
  kept, unchanged, so the data is still there. The API stops writing them.
- R8.9 Tags, location and the `missing` flag are unchanged.
- R8.10 The mapping rules in R8.3, R8.5 and R8.6 are written as SQL in the
  migration and also described in `design.md` with sample rows before and
  after.

## R9. Visual and accessibility rules

- R9.1 Every action in the watch flow, the end-of-day screen, the Box page and
  Best of <year> can be done with the keyboard alone.
- R9.2 Every focusable control shows a visible focus ring.
- R9.3 Text and icons meet WCAG 2.1 AA contrast (4.5:1 for text, 3:1 for
  large text and icons) in both light and dark color modes.
- R9.4 Best, Thrown out and Box membership are each shown by an icon or text
  as well as color, never by color alone.
- R9.5 Every icon-only button has an `aria-label`.
- R9.6 Click and touch targets are at least 44 by 44 CSS pixels.
- R9.7 Animations are off when the browser asks for reduced motion
  (`prefers-reduced-motion`).
- R9.8 Saves and errors in the watch flow are announced to screen readers
  through a live region.
- R9.9 The new pages use the existing Chakra theme in
  `frontend/src/theme.ts` and its color tokens; `design.md` lists any new
  tokens.

## R10. Removals

- R10.1 The star rating is gone from the UI: no stars in `VideoCard.tsx`,
  `VideoForm.tsx`, `SearchFilters.tsx`, `VideoDetailPage.tsx`,
  `BulkEditPage.tsx` or `ExportPage.tsx`.
- R10.2 The API no longer accepts `rating` in create, update or bulk update,
  and no longer offers `rating` as a search filter or sort. Reading a clip
  still works.
- R10.3 The Unreviewed page is gone: `UnreviewedPage.tsx`, its `/unreviewed`
  route, its nav item, and the `unreviewed` block in `frontend/src/config.ts`.
- R10.4 The Rated Videos Timeline page is gone: `RatedVideosTimelinePage.tsx`,
  its `/timeline` route and its nav item.
- R10.5 Opening `/unreviewed` or `/timeline` sends the browser to `/`.
- R10.6 The People UI is gone: the People tab in `ManagementPage.tsx`, the
  people picker in `VideoForm.tsx`, the people filter in `SearchFilters.tsx`,
  people chips in `VideoCard.tsx`, and `personApi` in
  `frontend/src/api/client.ts`.
- R10.7 The `/api/people` routes are removed from `src/routes/mod.rs`. The
  data stays (R8.8).
- R10.8 After the removals, `tsc --noEmit`, the Vite build, `cargo clippy`
  and `cargo test` pass, and no import of a removed file or API is left.
- R10.9 The Missing page (`/missing`) and Tags stay.

## CLAUDE.md is out of date with the code

For the owner to fix (`CLAUDE.md` is owner-only):

1. It lists `locations` and `events` tables and `video_locations` and
   `video_events` junction tables. There are none: location and event are
   VARCHAR columns on `videos` (`20250524000000_add_location_and_event_columns.sql`).
2. It says `shoeboxes` has a `path` column. It has `description` and
   `updated_at`, and no `path`.
3. It does not list the `videos` columns `exif_data`, `duration`,
   `original_file_path`, `location`, `event` and `missing`.
4. It says `MEDIA_SOURCE_PATHS` is semicolon-separated. Entries are
   comma-separated; each entry is `name:path;original_path;original_extension;default_shoebox`
   with the name part optional (`src/config.rs`).
5. It says `SERVER_HOST` defaults to `0.0.0.0`. The code defaults to
   `127.0.0.1`.
6. Routes: scan status is `GET /api/scan/status`, not `GET /api/scan`; system
   info is `GET /api/system`, not `/api/system/info`; `/api/events` and
   `/api/locations` have no POST (they have `/usage`, `/update` and
   `DELETE /{name}`); tags, people and shoeboxes also have `GET /{id}`,
   `PUT /{id}`, `/usage` and `/cleanup`; shoeboxes have `/{id}/videos`
   routes; videos have `/search`, `/bulk-delete`, `/missing`, `/{id}/path`
   and `/{id}/stream`.
7. Route paths use Axum 0.8 `{id}` syntax, not `:id`.
8. The frontend tree leaves out `MissingVideosPage.tsx`,
   `components/Layout.tsx`, `VideoCard.tsx`, `VideoForm.tsx`, `theme.ts` and
   `styles/selectStyles.ts`.
9. Export also has `use_original_files` and writes `metadata.json`; this is
   not described.

## Open questions

The owner asked these. Each has a default this spec assumes, so `design.md`
and `tasks.md` can go ahead; changing a default later changes only the parts
named.

- **Q1. Is "New since last time" a fixed window, or since the last review?**
  Default: a fixed 14-day window counted from today (R2.1, R2.7). Changing it
  touches the window function and the Home query only.
- **Q2. Can Event spans be edited from the timeline?**
  Default: not in this spec. An Event's first and last day are set by the
  migration (R8.5) and edited on a plain form; dragging span edges on a
  timeline is left for a later spec.
- **Q3. How do star ratings map to Best?**
  Default: rating 4 or 5 becomes Best; 1-3 and unrated do not (R8.3). The
  rating values are kept in the database (R8.8), so a different mapping can be
  run later.
