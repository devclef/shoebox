# Design: 01 Weekly review

How the weekly review flow in `requirements.md` is built. Each `## D<n>`
heading is stable: tasks in `tasks.md` point to them by number and title.

All examples use made-up data: boxes "Sample Lake Trip" and "Test Birthday",
event "Fake Camp Week", files `CLIP_0001.MP4` to `CLIP_0009.MP4`.

## D1. Overview

The redesign turns shoebox from a search grid into one loop:

```
Home ──Watch──▶ WatchDayPage ──last clip──▶ EndOfDay ──Next day──▶ WatchDayPage
  │                 │ F/B, 1-9, N, X, →                     │
  │                 ▼                                       ▼
  ├──▶ BoxPage ──Send to Resolve──▶ copy under EXPORT_BASE_PATH
  └──▶ BestOfYearPage ──Send to Resolve──▶ copy under EXPORT_BASE_PATH
```

Building blocks:

| Part | Where it lives |
|------|----------------|
| Clip state (best, reviewed, thrown out, hidden override) | new columns on `videos` (D2.1) |
| Clip day | generated column `videos.local_date` (D2.2) |
| Note on a clip | existing `videos.description`, unchanged (D2.1) |
| Box | existing `shoeboxes` and `video_shoeboxes`, unchanged |
| Event | new `events` table with a day span (D2.3) |
| Day note | new `day_notes` table (D2.4) |
| Short-clip setting | new `settings` table (D2.5) |
| Pure rules | new Rust module `src/review/` (D5) and TS module `frontend/src/review/` (D7.9) |
| Day API | new `src/routes/day.rs` (D4.2) |
| Pages | new pages under `frontend/src/pages/` (D7) |

Nothing is deleted from the database. The rating column, the people tables,
tags, location and `missing` stay as they are (R8.8, R8.9).

### D1.1 Where this design settles a choice

The step plan for this design listed some ideas that `requirements.md` (the
contract) words differently. Where they differ, the requirement wins:

| Step plan idea | This design | Why |
|----------------|-------------|-----|
| `day_events(local_date, event_id)` table | `events` with `first_day`/`last_day` (D2.3); `PUT /api/days/{date}/events` edits spans (D4.2.4) | R1.3 and R1.11 define an Event as a day span |
| Each person becomes a box | People data kept as is, not copied | R8.2 says `shoeboxes` and `video_shoeboxes` row counts stay the same; R8.8 keeps people |
| `DELETE` tag sets `discarded_at` | No clip thrown out by the migration | R8.7; no `DELETE` tag exists in the code. Optional SQL in D3.4 for the owner |
| `short_clip_seconds` default 2 | default 3 | R7.1 |
| Keyboard `F` for Best | `B` for Best (R3.8), `F` accepted as an alias | R3.8 names `B`; the alias costs nothing |
| Settings page | settings panel on `/system` | R7.4 |
| Year-qualified event names | Only when one old `event` value spans more than one calendar year (D3.2) | R8.5 keeps one Event per value; a span over years would pull in unrelated days |

Additions that the step plan asked for and `requirements.md` does not forbid:
day notes (D2.4), the Loose clips view (D7.8), the Hidden and Thrown out views
(D7.8), the AroundThisDay strip (D7.3.4) and export options
`number_by_date`, `notes_file`, `best_only` (D4.6).

## D2. Data model

All new tables follow the existing schema: `VARCHAR(36)` UUID ids made with
`uuid::Uuid::new_v4().to_string()` in Rust (or `gen_random_uuid()::text` in
SQL; the Compose file runs Postgres 15, which has it), `TIMESTAMP` audit
columns, and `ON DELETE CASCADE` on any foreign key. The two tables keyed by
a natural key (`day_notes` by date, `settings` by key) have no UUID.

### D2.1 New columns on `videos`

| Column | Type | Meaning |
|--------|------|---------|
| `reviewed_at` | `TIMESTAMPTZ NULL` | set when the clip is reviewed (R1.8); NULL = not reviewed |
| `is_best` | `BOOLEAN NOT NULL DEFAULT false` | Best (R1.4) |
| `discarded_at` | `TIMESTAMPTZ NULL` | set when thrown out (R1.6); NULL = not thrown out |
| `hidden_override` | `BOOLEAN NOT NULL DEFAULT false` | true = never treat as a short clip, even if shorter than the setting (D5.4) |
| `local_date` | `DATE`, generated, stored | the clip's day (D2.2) |

The Note is `videos.description`. No column is added for it; the UI calls it
"Note". R8.4 holds by construction. The API caps it at 10,000 characters
(R1.5) and returns 400 above that.

`rating`, `event`, `location` stay. The API stops writing `rating` (R10.2)
and `event` (the Event is now derived from the day). `rating` is still
returned on read.

### D2.2 The clip day and time zone

R1.9: the day is the date part of `created_date`, else of `created_at`.

- `created_date` is the FFprobe `creation_time` string, for example
  `2026-07-04T18:22:05.000000Z`. Cameras mostly write their wall-clock time
  and label it `Z`. So the day is the first 10 characters **as written**,
  with no time zone conversion. Converting would move evening clips to the
  wrong day.
- If `created_date` is NULL, does not start with `YYYY-MM-DD`, or that
  date is invalid (for example `2026-02-30`), the day is `created_at::date`.
  `created_at` is `TIMESTAMP` (no zone), written as UTC by the backend.
- `created_at` is `NOT NULL`, so every clip has a day. R8.5's "day cannot be
  found" case cannot happen, and no direct clip-to-event link is needed.

Stored as a generated column so every query, index and sort agrees:

```sql
CREATE OR REPLACE FUNCTION shoebox_clip_day(p_created_date VARCHAR, p_created_at TIMESTAMP)
RETURNS DATE LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
    IF p_created_date ~ '^\d{4}-\d{2}-\d{2}' THEN
        RETURN substring(p_created_date FROM 1 FOR 10)::date;
    END IF;
    RETURN p_created_at::date;
EXCEPTION WHEN others THEN
    RETURN p_created_at::date;
END $$;
```

The same rule in Rust is `review::day::clip_day` (D5.1), with unit tests.

**Time of day** for a clip is characters 12-16 (`HH:MM`) of `created_date`
when it parses, else NULL. Clips in a day sort by `created_date` string,
then `created_at`, then `file_name`.

**Today** (for the 14-day window) is the browser's local date, sent as
`?today=YYYY-MM-DD`. Without it the server uses
`chrono::Local::now().date_naive()`.

### D2.3 `events` table

```sql
CREATE TABLE IF NOT EXISTS events (
    id VARCHAR(36) PRIMARY KEY NOT NULL,
    name VARCHAR(300) NOT NULL UNIQUE,
    first_day DATE NOT NULL,
    last_day DATE NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (first_day <= last_day)
);
CREATE INDEX IF NOT EXISTS idx_events_span ON events (first_day, last_day);
```

- A clip is in an Event when `first_day <= local_date <= last_day` (R1.3).
  Membership is never stored, so there is no junction table and deleting an
  Event cannot delete clips (R1.11).
- Events may overlap. A day can be in several Events; lists show them by
  `first_day`, then name.
- `name` is 300 long to fit migrated names plus ` (YYYY)` (D3.2). The API
  limits new names to 1-100 characters, trimmed.

### D2.4 `day_notes` table

```sql
CREATE TABLE IF NOT EXISTS day_notes (
    local_date DATE PRIMARY KEY NOT NULL,
    note TEXT NOT NULL CHECK (char_length(note) <= 10000),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
```

One optional note per day ("Rainy morning at Sample Lake"). Saving an empty
note deletes the row. Shown on the end-of-day screen and in the export
`notes.txt` (D4.6.3).

### D2.5 `settings` table

```sql
CREATE TABLE IF NOT EXISTS settings (
    key VARCHAR(100) PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO settings (key, value) VALUES ('short_clip_seconds', '3')
ON CONFLICT (key) DO NOTHING;
```

Only `short_clip_seconds` exists (R7.1). The Rust side reads it into a typed
struct `Settings { short_clip_seconds: u32 }` and falls back to 3 if the row
is missing or not a number 0-60.

### D2.6 Rust models

New file `src/models/review.rs`, re-exported from `src/models.rs`:

- `Event { id, name, first_day: NaiveDate, last_day: NaiveDate, created_at, updated_at }`
- `EventRef { id, name }`, `BoxRef { id, name }`
- `DayNote { local_date: NaiveDate, note }`
- `Settings { short_clip_seconds: u32 }`
- `Clip` (the API clip shape, D4.1)

`Video` in `src/models/video.rs` gains `reviewed_at: Option<DateTime<Utc>>`,
`is_best: bool`, `discarded_at: Option<DateTime<Utc>>`,
`hidden_override: bool`, `local_date: NaiveDate`. `CreateVideoDto`,
`UpdateVideoDto` and `VideoSearchParams` lose `rating` and `people`
(R10.2); `VideoSearchParams` loses `unreviewed`. `VideoWithMetadata` keeps
`people` on read until a later spec, so old data stays visible in JSON.

## D3. Migrations

Two new files. No file already in `migrations/` is edited (R8.1). sqlx runs
each file in its own transaction, so a failed check rolls the whole file
back.

| Order | File | Content |
|-------|------|---------|
| 1 | `migrations/20261220000000_weekly_review_schema.sql` | D2.1-D2.5: function, columns, indexes, tables, setting row |
| 2 | `migrations/20261220000001_weekly_review_data.sql` | D3.1-D3.3, then the check in D3.5 |

The schema file only adds. The data file only runs `UPDATE videos SET` on
the new columns and `INSERT INTO events`. Neither file has `DELETE`, `DROP`
or `TRUNCATE`, so the row counts of `videos`, `shoeboxes`,
`video_shoeboxes`, `video_tags`, `video_people`, `people` and `tags` stay
the same (R8.2). Indexes added by the schema file:

```sql
CREATE INDEX IF NOT EXISTS idx_videos_local_date ON videos (local_date);
CREATE INDEX IF NOT EXISTS idx_videos_review_queue ON videos (local_date)
    WHERE reviewed_at IS NULL AND discarded_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_videos_best ON videos (local_date) WHERE is_best;
```

### D3.1 Rating to Best (R8.3)

```sql
UPDATE videos SET is_best = true WHERE rating IN (4, 5);
```

| file | rating before | is_best after |
|------|---------------|---------------|
| CLIP_0001.MP4 | 5 | true |
| CLIP_0002.MP4 | 4 | true |
| CLIP_0003.MP4 | 3 | false |
| CLIP_0004.MP4 | NULL | false |

### D3.2 Old event values to Events (R8.5)

Each distinct trimmed, non-empty `videos.event` value becomes one Event
whose span is the first to last day of its clips. If one value's clips fall
in more than one calendar year, it becomes one Event per year, named
`<value> (<year>)`, so a span never runs across years of unrelated clips.

```sql
WITH tagged AS (
    SELECT btrim(event) AS name, local_date
    FROM videos
    WHERE event IS NOT NULL AND btrim(event) <> ''
),
per_value AS (
    SELECT name, COUNT(DISTINCT EXTRACT(YEAR FROM local_date)) AS year_count
    FROM tagged GROUP BY name
),
groups AS (
    SELECT CASE WHEN p.year_count > 1
                THEN t.name || ' (' || EXTRACT(YEAR FROM t.local_date)::int || ')'
                ELSE t.name END AS event_name,
           MIN(t.local_date) AS first_day,
           MAX(t.local_date) AS last_day
    FROM tagged t JOIN per_value p USING (name)
    GROUP BY 1
)
INSERT INTO events (id, name, first_day, last_day)
SELECT gen_random_uuid()::text, event_name, first_day, last_day FROM groups
ON CONFLICT (name) DO UPDATE
    SET first_day = LEAST(events.first_day, EXCLUDED.first_day),
        last_day  = GREATEST(events.last_day, EXCLUDED.last_day);
```

The `ON CONFLICT` widens a span if a split name equals another value (for
example a value already called `Fake Camp Week (2025)`), so no clip falls
outside its Event.

| file | local_date | event before | Event after |
|------|------------|--------------|-------------|
| CLIP_0005.MP4 | 2025-07-01 | Fake Camp Week | Fake Camp Week (2025-07-01 to 2025-07-03) |
| CLIP_0006.MP4 | 2025-07-03 | Fake Camp Week | same |
| CLIP_0007.MP4 | 2026-08-10 | Test Party | Test Party (2026) (2026-08-10 to 2026-08-10) |
| CLIP_0008.MP4 | 2025-12-31 | Test Party | Test Party (2025) (2025-12-31 to 2025-12-31) |
| CLIP_0009.MP4 | 2025-07-02 | NULL | in Fake Camp Week by its day |

The last row shows the cost of spans: a clip with no old event, shot inside
a span, now belongs to that Event. That is what R1.3 asks for.

The same grouping is `review::events::migration_event_spans` in Rust (D5.3)
so it is unit-tested; the SQL must match it.

### D3.3 Reviewed state (R8.6)

A clip that today's `unreviewed` filter (`src/services/video.rs`, the
`params.unreviewed` block) would not return becomes reviewed at its
`updated_at`, read as UTC:

```sql
UPDATE videos v SET reviewed_at = v.updated_at AT TIME ZONE 'UTC'
WHERE v.rating IS NOT NULL
   OR v.description IS NOT NULL
   OR v.location IS NOT NULL
   OR v.event IS NOT NULL
   OR EXISTS (SELECT 1 FROM video_tags WHERE video_id = v.id)
   OR EXISTS (SELECT 1 FROM video_people WHERE video_id = v.id);
```

| file | rating | description | tags | reviewed_at after |
|------|--------|-------------|------|-------------------|
| CLIP_0001.MP4 | 5 | NULL | none | its updated_at |
| CLIP_0003.MP4 | NULL | "Fake note" | none | its updated_at |
| CLIP_0004.MP4 | NULL | NULL | "sample-tag" | its updated_at |
| CLIP_0002.MP4 | NULL | NULL | none | NULL |

Box membership alone does not count, matching today's filter. The rule is
`review::state::legacy_is_reviewed` in Rust (D5.2).

### D3.4 Not migrated, on purpose

- No clip gets `discarded_at` (R8.7). If the owner used a tag named
  `DELETE` and wants it to mean "thrown out", this can go in a later, new
  migration (not planned in `tasks.md`):
  `UPDATE videos SET discarded_at = now() WHERE id IN (SELECT vt.video_id FROM video_tags vt JOIN tags t ON t.id = vt.tag_id WHERE t.name = 'DELETE');`
- People are not copied into boxes (R8.2, R8.8). `people` and
  `video_people` stay; only `/api/people` and the People UI go.
- `videos.event` keeps its old values for reference. The API stops writing
  it.

### D3.5 Check at the end of the data migration

```sql
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM videos v
        WHERE v.event IS NOT NULL AND btrim(v.event) <> ''
          AND NOT EXISTS (
              SELECT 1 FROM events e
              WHERE e.name IN (btrim(v.event),
                               btrim(v.event) || ' (' || EXTRACT(YEAR FROM v.local_date)::int || ')')
                AND v.local_date BETWEEN e.first_day AND e.last_day)
    ) THEN
        RAISE EXCEPTION 'weekly review migration: a clip is outside its migrated Event';
    END IF;
END $$;
```

## D4. API

All routes are under `/api`, use Axum 0.8 `{param}` paths, return JSON and
map errors through `AppError` (`src/error.rs`): bad input is 400, unknown id
is 404, a name clash is 409. Dates are `YYYY-MM-DD`; a bad date is 400.

### D4.1 The clip shape

Every route below that returns clips uses this `Clip` shape. It is `Video`
(all of today's fields, `rating` read-only) plus:

```json
{
  "id": "00000000-0000-4000-8000-000000000001",
  "file_name": "CLIP_0001.MP4",
  "title": null,
  "description": "Jumped off the fake dock",
  "created_date": "2026-07-04T18:22:05.000000Z",
  "duration": 12400,
  "thumbnail_path": "/app/thumbnails/00000000-0000-4000-8000-000000000001.jpg",
  "original_file_path": null,
  "rating": null,
  "local_date": "2026-07-04",
  "time_of_day": "18:22",
  "is_best": true,
  "reviewed_at": "2026-12-20T15:10:00Z",
  "discarded_at": null,
  "hidden_override": false,
  "is_short": false,
  "boxes": [{ "id": "00000000-0000-4000-8000-0000000000b1", "name": "Sample Lake Trip" }],
  "events": [{ "id": "00000000-0000-4000-8000-0000000000e1", "name": "Fake Camp Week" }]
}
```

`duration` is in milliseconds, as stored today. `is_short` uses the current
setting (D5.4). The stream URL is `/api/videos/{id}/stream`, as today.

### D4.2 Day routes (new `src/routes/day.rs`, nested at `/days`)

#### D4.2.1 `GET /api/days?today=YYYY-MM-DD`

Home's data (R2). Only days with at least one not-thrown-out clip appear.

```json
{
  "today": "2026-12-20",
  "window_days": 14,
  "new": [
    {
      "date": "2026-12-19",
      "clip_count": 9,
      "unreviewed_count": 7,
      "reviewed_count": 2,
      "best_count": 1,
      "short_count": 2,
      "thrown_out_count": 1,
      "total_duration_ms": 184000,
      "events": [{ "id": "…", "name": "Fake Camp Week" }],
      "has_note": false,
      "review_state": "in_progress"
    }
  ],
  "older": {
    "day_count": 3,
    "clip_count": 41,
    "days": [ { "date": "2026-11-02", "...": "same DaySummary shape" } ]
  },
  "boxes": [{ "id": "…", "name": "Sample Lake Trip", "clip_count": 12 }],
  "best_years": [2026, 2025]
}
```

- `new`: days in `[today - 13, today]` (and any later day, for clock skew)
  with `unreviewed_count > 0`, newest first. `older`: earlier days with
  `unreviewed_count > 0`, newest first. Split by `review::day::split_piles`
  (D5.1).
- Counts leave out thrown-out clips except `thrown_out_count`.
  `unreviewed_count` counts short clips too (they still need a decision,
  R7.2).
- `review_state`: `not_started` (no clip reviewed), `in_progress`, `done`
  (no unreviewed clip).
- `boxes` and `best_years` serve R2.6 without more calls.

#### D4.2.2 `GET /api/days/{date}?today=YYYY-MM-DD`

The watch flow and end-of-day data for one day (R3, R4).

```json
{
  "day": { "date": "2026-12-19", "...": "DaySummary as above" },
  "note": "Rainy morning at Sample Lake",
  "clips": [ "Clip, not short, not thrown out, oldest first" ],
  "short_clips": [ "Clip, short, not thrown out, oldest first" ],
  "thrown_out": [ "Clip, thrown out" ],
  "summary": {
    "reviewed": 7,
    "boxed": [{ "id": "…", "name": "Sample Lake Trip", "count": 4 }],
    "best": 1,
    "with_note": 3,
    "thrown_out": 1,
    "still_unreviewed": 2
  },
  "next_day": "2026-12-17",
  "previous_day": "2026-12-20"
}
```

`next_day` is the next older day with unreviewed clips in the same pile
(new or older) as this day, or `null` (R4.4). `previous_day` is the next
newer such day, or `null`. A day with no clips returns 200 with empty lists.

#### D4.2.3 `GET /api/days/strip?around=YYYY-MM-DD&days=14`

The AroundThisDay strip. `days` is 1-60, default 14. Returns that many
consecutive dates: `days / 2` before `around`, then `around`, then the
rest after it. Days with no clips are included, so the strip has no gaps.
Built by `review::strip::build_strip` (D5.5). Register this route before
`/{date}`.

```json
{
  "around": "2026-12-19",
  "days": [
    { "date": "2026-12-12", "clip_count": 0, "unreviewed_count": 0, "best_count": 0, "events": [], "is_around": false },
    { "date": "2026-12-19", "clip_count": 9, "unreviewed_count": 7, "best_count": 1, "events": [{ "id": "…", "name": "Fake Camp Week" }], "is_around": true }
  ]
}
```

#### D4.2.4 `PUT /api/days/{date}/events`

Sets which Events cover a day. Request `{ "event_ids": ["…"] }`. Response:
the new `events` list for the day, `[{ "id", "name", "first_day", "last_day" }]`.

Rules, in `review::events::apply_day_events` (D5.3):

- A listed Event that does not cover the day is widened to include it.
- An unlisted Event that covers the day and has the day as `first_day` or
  `last_day` is narrowed by one day.
- An unlisted Event with the day strictly inside its span, or a one-day
  Event on that day, is not changed; the route returns 409
  `{ "error": "day is inside the event span; edit the event's days instead" }`
  and changes nothing.
- An unknown id is 404 and changes nothing.

#### D4.2.5 `PUT /api/days/{date}/note`

Request `{ "note": "Rainy morning at Sample Lake" }`. Trimmed. Empty
deletes the row. Over 10,000 characters is 400. Response
`{ "date": "2026-12-19", "note": "…" | null }`.

### D4.3 Clip decision routes (in `src/routes/video.rs`)

Each returns the updated `Clip`. Each is idempotent.

| Route | Body | Effect |
|-------|------|--------|
| `PUT /api/videos/{id}/best` | none | `is_best = true`; sets `reviewed_at` if NULL |
| `DELETE /api/videos/{id}/best` | none | `is_best = false`; sets `reviewed_at` if NULL |
| `POST /api/videos/{id}/discard` | none | `discarded_at = now()` if NULL; sets `reviewed_at` if NULL. Never touches the file, boxes, best or note (R1.7) |
| `POST /api/videos/{id}/restore` | none | `discarded_at = NULL`; nothing else changes |
| `POST /api/videos/{id}/reviewed` | none | `reviewed_at = now()` if NULL |
| `DELETE /api/videos/{id}/reviewed` | none | `reviewed_at = NULL` (used by undo) |
| `PUT /api/videos/{id}/hidden-override` | `{ "hidden_override": true }` | sets the flag |
| `PUT /api/videos/{id}/state` | see below | undo: writes a whole saved state in one transaction (R3.7) |
| `POST /api/videos/bulk-discard` | `{ "video_ids": ["…"] }` | discard each; returns `{ "discarded_count": 2 }` (R7.2 "throw out all") |

`PUT /api/videos/{id}/state` body:

```json
{
  "box_ids": ["00000000-0000-4000-8000-0000000000b1"],
  "is_best": false,
  "note": null,
  "discarded": false,
  "reviewed_at": null
}
```

Box add and remove use the existing `PUT` and
`DELETE /api/shoeboxes/{id}/videos/{video_id}`. The Note uses the existing
`PUT /api/videos/{id}` with `{ "description": "…" }`. After either, the
watch flow calls `POST /api/videos/{id}/reviewed` (R1.8). "Keep and go
next" calls only `POST /api/videos/{id}/reviewed`.

### D4.4 Events routes (replace `src/routes/event.rs` and `src/services/event.rs`)

The old string routes `GET /api/events` (distinct values), `/usage`,
`/update` and `DELETE /{event}` are replaced:

| Route | Request | Response |
|-------|---------|----------|
| `GET /api/events` | none | `[{ "id", "name", "first_day", "last_day", "clip_count" }]`, by `first_day` desc |
| `POST /api/events` | `{ "name": "Fake Camp Week", "first_day": "2026-07-01", "last_day": "2026-07-03" }` | the Event, 201 |
| `PUT /api/events/{id}` | same as POST | the Event |
| `DELETE /api/events/{id}` | none | 204; clips untouched |
| `GET /api/events/{id}/summary` | none | see below |

Name 1-100 characters after trim, unique (409). `first_day > last_day` is
400 (R1.11).

`GET /api/events/{id}/summary` gives the bracket totals over the Event's
days, built by `review::events::bracket_totals` (D5.3):

```json
{
  "event": { "id": "…", "name": "Fake Camp Week", "first_day": "2026-07-01", "last_day": "2026-07-03" },
  "day_count": 3,
  "days_with_clips": 2,
  "clip_count": 14,
  "unreviewed_count": 3,
  "best_count": 2,
  "thrown_out_count": 1,
  "total_duration_ms": 301000,
  "boxes": [{ "id": "…", "name": "Sample Lake Trip", "count": 9 }]
}
```

### D4.5 Settings, shoeboxes and video list

`GET /api/settings` → `{ "short_clip_seconds": 3 }`.
`PUT /api/settings` with the same shape → the saved settings. A value that
is not a whole number 0-60 is 400 (R7.5). New `src/routes/settings.rs` and
`src/services/settings.rs`.

`GET /api/shoeboxes` keeps today's fields and adds, per box:
`clip_count` (not thrown out), `best_count`, `total_duration_ms`,
`newest_day` (date or null). R2.6, R5.1.

`GET /api/videos` keeps returning a JSON array, so today's
`videoApi.getVideos` still works; each item is now a `Clip` (D4.1). New
query filters, all optional and combined with AND:

| Param | Values | Meaning |
|-------|--------|---------|
| `box` | box id, or `none` | in that Box; `none` = in no Box (Loose clips) |
| `event` | event id | day inside the Event's span |
| `year` | `2026` | `local_date` in that year |
| `day` | `2026-07-04` | that day |
| `best` | `true`/`false` | `is_best` |
| `hidden` | `true`/`false` | is short (D5.4) |
| `discarded` | `true`/`false`, default `false` | thrown out or not (R1.6) |
| `order` | `oldest`/`newest`, default `newest` | by day, then time |
| `limit`, `offset` | as today | default 100 |

`GET /api/videos/best-years` → `[2026, 2025]`: years with at least one Best,
not-thrown-out clip, newest first (R6.2). Register before `/{id}`.

`POST /api/videos/search` drops `rating`, `people` and `unreviewed`
(R10.2) and gains `discarded` (default `false`). The `rating` sort is
removed.

`/api/people` is removed from `src/routes/mod.rs` (R10.7). `src/routes/person.rs`
is deleted. `PersonService` stays, as `VideoService` reads people for the
read-only `people` field.

### D4.6 Export: `POST /api/export`

Copy only, never move or delete. Request:

```json
{
  "project_name": "Sample Lake Trip",
  "video_ids": null,
  "filter": { "box": "00000000-0000-4000-8000-0000000000b1", "event": null, "year": null },
  "use_original_files": false,
  "number_by_date": true,
  "notes_file": true,
  "best_only": false
}
```

- Exactly one of `video_ids` or `filter` is given, else 400. `filter` takes
  the D4.5 `box`, `event` and `year` params. Thrown-out clips are always left
  out (R1.6), also when listed in `video_ids`.
- `best_only` keeps only Best clips. New fields default to `false`, so
  today's `ExportPage.tsx` request still works.
- Response keeps today's fields and adds two:
  `{ "export_path": "…", "video_count": 9, "files": ["001_2026-07-04_CLIP_0001.MP4"], "notes_file": "notes.txt" | null }`.
  `video_count` is the number of files copied.

#### D4.6.1 Folder and safety

- Folder: `<EXPORT_BASE_PATH>/<YYYY-MM-DD_HH-MM-SS>_<project>`, as today
  (R5.4). Best of year uses project `Best of 2026` (R6.4).
- `project_name` is cleaned by `review::export_plan::safe_project_name`
  (D5.6): trimmed; spaces to `_`; only letters, digits, `_`, `-`, `.`,
  `(`, `)` kept; no leading `.`; 1-100 characters; empty after cleaning
  is 400.
- Each destination name is `Path::file_name()` of the source only; a name
  with `/`, `\` or `..` after that is 400.
- Before writing, the folder is canonicalised and must start with the
  canonical `EXPORT_BASE_PATH`, else 400. An existing file is never
  overwritten: names are made unique first (D5.6).

#### D4.6.2 File names

With `number_by_date`, clips are ordered by day then time, and named
`<n>_<YYYY-MM-DD>_<original name>`, where `<n>` is zero-padded to
`max(3, digits(count))`: `001_2026-07-04_CLIP_0001.MP4`. Without it, the
original name. Duplicates get `_2`, `_3` before the extension:
`CLIP_0001_2.MP4`. Rule: `review::export_plan::plan_file_names` (D5.6).

#### D4.6.3 `notes.txt` and `metadata.json`

With `notes_file`, `notes.txt` (UTF-8, `\n` line ends) is written by
`review::export_plan::render_notes` (D5.6):

```
Sample Lake Trip
Exported 2026-12-20, 2 clips

== 2026-07-04 · Fake Camp Week ==
Day note: Rainy morning at Sample Lake

001_2026-07-04_CLIP_0001.MP4  [Best]
    Jumped off the fake dock

002_2026-07-04_CLIP_0002.MP4
```

Days in date order; a day's Events joined by `, `; `[Best]` only on Best
clips; the note indented four spaces, each line; no note line when empty.

`metadata.json` per clip (R5.5): `id`, `file_name`, `exported_file_name`,
`title`, `day`, `created_date`, `duration_ms`, `file_size`, `best`, `note`,
`boxes` (names), `events` (names), `tags`. `rating` and `people` are gone.

## D5. Backend pure logic (`src/review/`)

New module `src/review/mod.rs`, declared in `src/main.rs`. No `sqlx`, no
`tokio`, no file system, no FFmpeg: plain functions on plain structs, each
file with `#[cfg(test)] mod tests`. Routes and services call these.

### D5.1 `src/review/day.rs`

- `clip_day(created_date: Option<&str>, created_at: NaiveDateTime) -> NaiveDate` (D2.2, R1.9).
- `time_of_day(created_date: Option<&str>) -> Option<String>`.
- `split_piles(days: &[DaySummary], today: NaiveDate, window_days: u32) -> Piles { new, older }` (R2.1, R2.4, R2.7).
- `next_day_in_pile(days, current, today, window_days) -> Option<NaiveDate>` and `previous_day_in_pile(...)` (R4.4).

Tests: valid string, invalid date `2026-02-30`, garbage, NULL; window edges
`today - 13` (new) and `today - 14` (older); a future day is new; days with
no unreviewed clips are in neither pile; ordering newest first.

### D5.2 `src/review/state.rs`

- `is_reviewed(reviewed_at: Option<DateTime<Utc>>) -> bool` (R1.8).
- `legacy_is_reviewed(&LegacyClip) -> bool`, the D3.3 rule (R8.6), where
  `LegacyClip { rating, description, location, event, tag_count, person_count }`.
- `review_state(clip_count, unreviewed_count, reviewed_count) -> ReviewState`.

### D5.3 `src/review/events.rs`

- `validate_span(first, last) -> Result<(), SpanError>`.
- `event_contains(&Event, day) -> bool` and `events_for_day(&[Event], day) -> Vec<EventRef>` (R1.3).
- `bracket_totals(&Event, &[DayStats]) -> EventTotals` (D4.4).
- `apply_day_events(&[Event], day, wanted: &[String]) -> Result<Vec<SpanChange>, DayEventError>` (D4.2.4).
- `migration_event_spans(&[(String, NaiveDate)]) -> Vec<(String, NaiveDate, NaiveDate)>` (D3.2).

### D5.4 `src/review/short.rs`

- `is_short(duration_ms: Option<i64>, short_clip_seconds: u32, hidden_override: bool) -> bool`:
  false when the setting is 0 (R7.3), the duration is unknown (R7.6) or
  `hidden_override` is true; else `duration_ms < seconds * 1000`.
- `split_short(clips) -> (long, short)`, keeping order (R7.2, R7.7).

SQL uses the same rule:
`v.duration IS NOT NULL AND $s > 0 AND NOT v.hidden_override AND v.duration < $s * 1000`.

### D5.5 `src/review/strip.rs`

- `build_strip(around: NaiveDate, days: u32, stats: &[DayStats], events: &[Event]) -> Vec<StripDay>` (D4.2.3).
  Tests: even and odd `days`, `days = 1`, gaps filled with zero counts,
  month and year boundaries.

### D5.6 `src/review/export_plan.rs`

- `safe_project_name(&str) -> Result<String, ExportError>` (D4.6.1).
- `safe_file_name(&str) -> Result<String, ExportError>`: rejects
  separators, `..`, empty.
- `plan_file_names(&[ExportItem], number_by_date: bool) -> Vec<String>` (D4.6.2).
- `render_notes(project: &str, export_date: NaiveDate, items: &[ExportItem], day_notes: &[DayNote]) -> String` (D4.6.3).

Tests cover `../x`, `a/b`, `.hidden`, an all-symbol name, padding at 999
and 1000 clips, duplicate names, a note with two lines, and an empty note.

## D6. Backend wiring

| File | Change |
|------|--------|
| `src/main.rs` | `mod review;` |
| `src/routes/mod.rs` | nest `/days`, `/settings`; drop `/people` |
| `src/routes/day.rs`, `src/services/day.rs` | D4.2 |
| `src/routes/settings.rs`, `src/services/settings.rs` | D4.5 |
| `src/routes/event.rs`, `src/services/event.rs` | rewritten for D4.4 |
| `src/routes/video.rs`, `src/services/video.rs` | D4.3, D4.5 filters, drop rating/people writes |
| `src/routes/shoebox.rs`, `src/services/shoebox.rs` | counts in `GET /` (D4.5) |
| `src/routes/export.rs`, `src/services/export.rs`, `src/models/video.rs` (`ExportRequest`) | D4.6 |
| `src/models/review.rs` | D2.6 |
| `src/routes/location.rs` | unchanged |

Existing scanner code needs no change: `local_date` is generated, and new
columns have defaults.

## D7. Frontend

React 19, TypeScript, Chakra UI 2, React Router 7 (see D10 for the
versions). New API calls go in `frontend/src/api/client.ts` as
`dayApi`, `eventApi` (rewritten), `settingsApi`, and new methods on
`videoApi`, `shoeboxApi`, `exportApi`, with types `Clip`, `DaySummary`,
`DayDetail`, `StripDay`, `EventSpan`, `EventSummary`, `Settings`.

### D7.1 Routes and navigation

`frontend/src/App.tsx` routes:

| Path | Page |
|------|------|
| `/` | `HomePage` (rewritten) |
| `/watch/:day` | `WatchDayPage` |
| `/boxes` | `BoxesPage` |
| `/boxes/:id` | `BoxPage` |
| `/loose` | `LooseClipsPage` |
| `/best/:year` | `BestOfYearPage` |
| `/hidden` | `HiddenClipsPage` |
| `/thrown-out` | `ThrownOutPage` |
| `/videos/:id` | `VideoDetailPage` (kept) |
| `/export`, `/bulk-edit`, `/missing`, `/manage`, `/system` | kept |
| `/unreviewed`, `/timeline` | `<Navigate to="/" replace />` (R10.5) |

`frontend/src/components/Layout.tsx` nav:

- Main items: **Home** (`/`), **Boxes** (`/boxes`), **Loose clips** (`/loose`).
- One menu button **More** (Chakra `Menu`, icon `FaEllipsisH`,
  `aria-label="More"`) holding: Bulk Edit, Missing, Manage, System, then a
  divider, then Export, Hidden, Thrown out.
- The mobile drawer lists the same items in the same order.
- Timeline and Unreviewed items are removed.

### D7.2 HomePage

`frontend/src/pages/HomePage.tsx`, data from `GET /api/days?today=` (local
date from `new Date()`).

```
┌ New since last time ───────────────────────────────┐
│ Sat 19 Dec · Fake Camp Week   9 clips · 3:04  [Watch] │
│ Thu 17 Dec                    4 clips · 0:51  [Watch] │
└────────────────────────────────────────────────────┘
┌ The older pile: 41 clips on 3 days  [Show] ────────┐
Boxes: Sample Lake Trip (12) · Test Birthday (5)  →  All boxes
Best of 2026 →
```

- `DayRow` component: date (`Intl.DateTimeFormat`, weekday short), event
  names, count, duration `m:ss`, review state as text ("2 of 9 done"),
  Watch button linking to `/watch/<date>` (R2.2, R2.3).
- Older pile is a collapsed section; Show expands to `DayRow`s (R2.4).
- Empty state: one line "Nothing new to watch." with a link to `/boxes`
  (R2.5).
- Box links and Best of <current year> link (R2.6).

### D7.3 WatchDayPage

`frontend/src/pages/WatchDayPage.tsx`, route `/watch/:day`. Loads
`GET /api/days/{day}` and `GET /api/days/strip?around={day}&days=14`.

Layout at `lg` (1024px) and up:

```
┌ AroundThisDay strip (14 days) ──────────────────────────────┐
├──────────────────────────────────────┬──────────────────────┤
│                                      │ ControlColumn        │
│ VideoPlayer (16:9)                   │  clip 3 of 9         │
│                                      │  CLIP_0003 · 18:22   │
│                                      │  [★ Best  B]         │
│                                      │  Boxes 1-9           │
│                                      │  Note (Caveat)       │
│                                      │  [Throw out X]       │
│                                      │  [Keep & next →]     │
├──────────────────────────────────────┴──────────────────────┤
│ ThisDay thumbnails (current outlined, done ones ticked)      │
└──────────────────────────────────────────────────────────────┘
```

Grid columns `minmax(0, 2fr) minmax(320px, 1fr)`. Below `lg` the control
column stacks under the player and a sticky bottom bar holds Best, Throw
out and Keep & next.

Page state: `index`, `clips`, `boxSlots` (D7.9), `lastUndo` (a saved
`PUT /state` body plus the clip id), `saving`, `phase: 'clips' | 'short' | 'end'`.
Order: `clips`, then the short-clips tray if `short_clips` is not empty,
then `EndOfDay`.

#### D7.3.1 `VideoPlayer`

`frontend/src/components/watch/VideoPlayer.tsx`. A `<video controls>` with
`src=/api/videos/{id}/stream`, `poster` = thumbnail, `autoPlay` on clip
change, exposes `togglePlay()` through a ref. `aria-label` "Clip
CLIP_0003.MP4".

#### D7.3.2 `ControlColumn`

`frontend/src/components/watch/ControlColumn.tsx`. Shows (R3.3): "clip N
of M" (R3.2), file name, time of day, duration, Events, Boxes, Best, Note,
and a "Shortcuts (?)" toggle listing D7.4. Controls (R3.4, R3.9):

- Best toggle button, star icon plus the word "Best" (R9.4).
- Box slots 1-9 as toggle buttons, each "1 Sample Lake Trip" with a check
  icon when the clip is in it; a "Box…" button (`/`) opens `BoxPicker`.
- `BoxPicker`: a combobox to search boxes; Enter on a new name creates it
  with `POST /api/shoeboxes` then adds the clip (R3.5).
- `NoteField`: a `Textarea` in Caveat, saves on blur and on Esc, max 10,000.
- Throw out button (R3.6), Keep & next, Previous, Undo (disabled when there
  is nothing to undo).

Each control awaits its request; on failure it shows a toast and the live
region says "Could not save. Try again." and the clip stays (R3.4, R9.8).

#### D7.3.3 `ThisDay`

`frontend/src/components/watch/ThisDay.tsx`. A horizontal list of the day's
clip thumbnails; the current one has a 3px `accent` outline and
`aria-current="true"`; reviewed ones show a check icon; click jumps to that
clip (R3.3).

#### D7.3.4 `AroundThisDay`

`frontend/src/components/watch/AroundThisDay.tsx`. One cell per strip day:
weekday letter, day number, a dot sized by `clip_count`, the number of
unreviewed clips as text. The current day is outlined. Cells with clips
link to `/watch/<date>`. Event spans show as a labelled bar above their
cells.

#### D7.3.5 `ShortClipsTray`

`frontend/src/components/watch/ShortClipsTray.tsx` (R7.2): grid of the
day's short clips with hover/focus preview, per clip "Keep" (marks
reviewed) and "Throw out", and "Throw out all short clips" calling
`POST /api/videos/bulk-discard` after a confirm.

#### D7.3.6 `EndOfDay`

`frontend/src/components/watch/EndOfDay.tsx` (R4). Refetches
`GET /api/days/{day}` and shows `summary` as a list of counts, the Boxes
with their counts, the day note field (D2.4), thrown-out thumbnails each
with "Undo throw out" (`POST /restore`), the still-unreviewed count with
"Watch them", "Next day" (hidden if `next_day` is null) and "Back to Home".

### D7.4 Keyboard map

Pure function in `frontend/src/review/keymap.ts` (R3.11):

```ts
export type WatchAction =
  | 'togglePlay' | 'next' | 'previous' | 'toggleBest' | 'focusNote'
  | 'leaveNote' | 'throwOut' | 'openBoxPicker' | 'undo' | 'toggleHelp'
  | { type: 'toggleBox'; slot: number };

export function keyToAction(
  e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean },
  inEditable: boolean,
): WatchAction | null;

export function isEditableTarget(t: EventTarget | null): boolean;
```

| Key | Action |
|-----|--------|
| Space | `togglePlay` |
| → or `l` | `next` (keep and go next) |
| ← or `h` | `previous` |
| `b` (or `f`) | `toggleBest` |
| `n` | `focusNote` |
| Esc | `leaveNote` |
| `x` | `throwOut` |
| `1`-`9` | `toggleBox` slot 1-9 |
| `/` | `openBoxPicker` |
| `u` | `undo` |
| `?` | `toggleHelp` |

- Letters match either case.
- With Ctrl, Meta or Alt held, return `null` (browser shortcuts win).
- When `inEditable` is true (`input`, `textarea`, `select`, or
  `contenteditable`), every key returns `null` except Esc → `leaveNote`.
- The page binds one `keydown` listener on `window`, calls
  `preventDefault()` only when an action is returned, and ignores keys while
  a request is saving.

### D7.5 BoxesPage and BoxPage

- `frontend/src/pages/BoxesPage.tsx` (R5.1): table of boxes from
  `GET /api/shoeboxes` (name, clip count, newest day), Create, Rename (inline)
  and Delete with an `AlertDialog` that says clips and files stay.
- `frontend/src/pages/BoxPage.tsx` (R5.2, R5.3): `GET /api/videos?box={id}&order=oldest`,
  grouped by day; each row has thumbnail, duration, Best toggle, Note
  (inline edit), Take out of box, Open (to `/videos/:id`). The
  `SendToResolvePanel` sits at the top with project name = box name.

### D7.6 BestOfYearPage

`frontend/src/pages/BestOfYearPage.tsx` (R6): title "Best of 2026";
`GET /api/videos?best=true&year=2026&order=oldest&limit=1000` grouped by
month (`Intl` month name); previous and next year buttons from
`GET /api/videos/best-years`, disabled when there is none; each clip shows
thumbnail, day, Events, Boxes, Note and opens `/videos/:id`.
`SendToResolvePanel` with `filter.year` plus `best_only: true`, project
name "Best of 2026".

### D7.7 SendToResolvePanel

`frontend/src/components/SendToResolvePanel.tsx`. Props:
`{ filter: ExportFilter; projectName: string; showBestOnly: boolean; hasOriginals: boolean }`.
Controls: project name input; checkboxes "Number files by date" (on),
"Write notes.txt" (on), "Best clips only" (off, hidden when
`showBestOnly` is false), "Use original files" (shown only when
`hasOriginals`, R5.6). Button "Send to Resolve". On success it shows
"Copied 9 clips to" plus the `export_path` in a monospace box with a copy
button; on failure the server's `error` text (R5.7).

### D7.8 Loose clips, Hidden and Thrown out views

One shared component `frontend/src/components/ClipList.tsx` (thumbnails by
day, with an actions slot), used by:

- `LooseClipsPage` (`/loose`): `GET /api/videos?box=none`. Action: put in a
  box (`BoxPicker`).
- `HiddenClipsPage` (`/hidden`): `GET /api/videos?hidden=true`. Actions:
  "Show as normal" (`PUT /hidden-override` true) and Throw out.
- `ThrownOutPage` (`/thrown-out`): `GET /api/videos?discarded=true`.
  Action: Restore (`POST /restore`). The page says files were never deleted.

### D7.9 Pure frontend helpers (`frontend/src/review/`)

- `keymap.ts` (D7.4).
- `boxSlots.ts`: `nextSlots(recent: string[], used: string[]): string[]`,
  most-recent first, max 9, no duplicates. The page applies it only when
  moving to another clip, so numbers do not move while a clip is on screen
  (R3.10). Stored in `localStorage` key `shoebox.boxSlots`.
- `format.ts`: `formatDuration(ms)`, `formatDay(date)`, `localToday()`.

There is no frontend test runner; these are checked by `tsc --noEmit` and
review. Keep them free of React imports.

### D7.10 Settings panel

`frontend/src/components/SettingsPanel.tsx` on `SystemInfoPage` (R7.4): a
`NumberInput` "Short clip (seconds)", 0-60, help text "Clips shorter than
this are shown together at the end of each day. 0 turns this off.", Save
button calling `PUT /api/settings`, showing the server's 400 text.

### D7.11 ManagementPage

`frontend/src/pages/ManagementPage.tsx`: the People tab goes (R10.6). The
Events tab becomes a table of `name`, `first_day`, `last_day`, clip count,
with Create, Edit (name and both days, date inputs) and Delete with a
confirm (R1.11). Tags, Locations and Shoeboxes tabs stay.

## D8. Visual design tokens

The issue's token table was not in the worktree when this was written. The
table below is the design's set. Values are checked for WCAG AA (R9.3) on
the surface they sit on. It is added to the existing theme in
`frontend/src/theme.ts` as `semanticTokens`; existing `brand`, `accent`,
`success`, `warning`, `error` scales stay so other pages keep working (R9.9).

### D8.1 Color tokens

| Token | Light | Dark | Use | Contrast |
|-------|-------|------|-----|----------|
| `bg.canvas` | `#FAF7F2` | `#1C1917` | page | — |
| `bg.surface` | `#FFFFFF` | `#292524` | cards, control column | — |
| `bg.raised` | `#F5F0E8` | `#44403C` | hover, selected slot | — |
| `text.primary` | `#1C1917` | `#FAFAF9` | body text | ≥ 15:1 |
| `text.muted` | `#57534E` | `#D6D3D1` | secondary text | 7.6:1 / 9.8:1 |
| `box.fg` | `#8A5A1F` | `#D6A461` | Box chips, primary buttons | 5.5:1 / 7.8:1 |
| `box.onSolid` | `#FFFFFF` | `#1C1917` | text on a `box.fg` button | 5.9:1 / 7.8:1 |
| `best.fg` | `#A16207` | `#FACC15` | Best star and label | 4.6:1 / ≥ 10:1 |
| `discard.fg` | `#B91C1C` | `#F87171` | Throw out | 6.5:1 / 6.4:1 |
| `focus.ring` | `#2563EB` | `#60A5FA` | focus ring | 5.2:1 / 6.9:1 (needs 3:1) |
| `border.subtle` | `#E7E0D6` | `#44403C` | dividers (not for meaning) | — |

Contrast figures are against `bg.canvas` or `bg.surface`, whichever is
lower. Best, Box and Thrown out always carry an icon and a word too (R9.4).

### D8.2 Type

| Token | Value |
|-------|-------|
| `fonts.body`, `fonts.heading` | `"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif` |
| `fonts.note` | `"Caveat", "Comic Sans MS", cursive` |
| Note text size | `xl` (1.25rem) minimum, so Caveat stays readable |
| Day heading | `2xl`, weight 600 |

Fonts are self-hosted with `@fontsource/dm-sans` (400, 500, 600, 700) and
`@fontsource/caveat` (400, 600), imported in `frontend/src/main.tsx`. No
web font is loaded from a remote host.

### D8.3 Size, focus and motion

- Touch targets: Button, IconButton and box slot `minH` and `minW` `11`
  (2.75rem = 44px) in all sizes used on the new pages (R9.6). Theme:
  `components.Button.sizes.md = { h: '11', minW: '11' }`, `sm` keeps
  `h: '11'` with smaller text.
- Focus: global `*:focus-visible { outline: 3px solid var(--chakra-colors-focus-ring); outline-offset: 2px; }`
  and Button `_focusVisible` with the same; the existing `outline: 'none'`
  in `Button.baseStyle` is removed (R9.2).
- Radius `lg` on cards, `full` on chips.
- Motion: wrap the app in framer-motion `<MotionConfig reducedMotion="user">`
  and set `transition: none` under `@media (prefers-reduced-motion: reduce)`
  in the global styles (R9.7).
- Live region: one visually hidden `<div role="status" aria-live="polite">`
  in `WatchDayPage` for "Saved", "Thrown out", "Undone", errors (R9.8).
- Every icon-only button has `aria-label` (R9.5).

## D9. What is removed

| Item | Files |
|------|-------|
| Unreviewed page | `frontend/src/pages/UnreviewedPage.tsx`, its route and nav item, the `unreviewed` block in `frontend/src/config.ts` (R10.3) |
| Rated Videos Timeline | `frontend/src/pages/RatedVideosTimelinePage.tsx`, its route and nav item (R10.4) |
| Star rating UI | stars in `VideoCard.tsx`, `VideoForm.tsx`, `SearchFilters.tsx`, `VideoDetailPage.tsx`, `BulkEditPage.tsx`, `ExportPage.tsx`; `rating` in client types for writes and search (R10.1) |
| People UI | People tab in `ManagementPage.tsx`, people picker in `VideoForm.tsx`, people filter in `SearchFilters.tsx`, people chips in `VideoCard.tsx`, `personApi` in `client.ts` (R10.6) |
| People API | `/people` nest in `src/routes/mod.rs`, `src/routes/person.rs` (R10.7) |
| Rating writes | `rating` in `CreateVideoDto`, `UpdateVideoDto`, `VideoSearchParams`, the rating sort (R10.2) |
| `unreviewed` search | the `params.unreviewed` block in `src/services/video.rs` (replaced by `reviewed_at`) |
| Old event routes | `/api/events/usage`, `/api/events/update`, `DELETE /api/events/{event}` (D4.4) |

Kept: the data (D3.4), `/missing`, Tags, Locations, `/export`, `/bulk-edit`,
`/videos/:id` (R10.9).

## D10. CLAUDE.md drift

`CLAUDE.md` is owner-only. Differences found in step 1 (`requirements.md`,
"CLAUDE.md is out of date with the code") and while writing this design:

1. Lists `locations`, `events`, `video_locations`, `video_events` tables.
   None exist; location and event are `VARCHAR` columns on `videos`
   (`migrations/20250524000000_add_location_and_event_columns.sql`). After
   this spec an `events` table exists, but with day spans, not a junction.
2. Says `shoeboxes` has `path`. It has `description` and `updated_at`.
3. Leaves out `videos` columns `exif_data`, `duration` (milliseconds),
   `original_file_path`, `location`, `event`, `missing`.
4. Says `MEDIA_SOURCE_PATHS` is semicolon-separated. Entries are
   comma-separated; each is `name:path;original_path;original_extension;default_shoebox`,
   name optional (`src/config.rs`).
5. Says `SERVER_HOST` defaults to `0.0.0.0`; the code default is
   `127.0.0.1`.
6. Routes: scan status is `GET /api/scan/status`; system info is
   `GET /api/system`; `/api/events` and `/api/locations` have no POST but
   have `/usage`, `/update`, `DELETE /{name}`; tags, people, shoeboxes also
   have `GET`/`PUT /{id}`, `/usage`, `/cleanup`; shoeboxes have
   `/{id}/videos` routes; videos have `/search`, `/bulk-delete`,
   `/missing`, `/{id}/path`, `/{id}/stream`.
7. Route paths use Axum 0.8 `{id}`, not `:id`.
8. Frontend tree leaves out `MissingVideosPage.tsx`, `components/Layout.tsx`,
   `VideoCard.tsx`, `VideoForm.tsx`, `theme.ts`, `styles/selectStyles.ts`.
9. Export's `use_original_files` and `metadata.json` are not described.
10. Says React 18 and Vite 6. `frontend/package.json` has React 19,
    React Router 7, Vite 8 and TypeScript 7.
11. `GET /api/videos` returns a plain `Video[]` (no tags or boxes); only
    `GET /api/videos/{id}` and search return `VideoWithMetadata`.

After this spec lands, `CLAUDE.md` should also list the new tables (D2),
routes (D4), pages (D7.1) and the `src/review/` module (D5).
