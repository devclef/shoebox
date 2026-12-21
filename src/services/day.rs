//! Days-list queries and the D4.2.1 response shape.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Duration, NaiveDate, NaiveDateTime, Utc};
use serde::Serialize;
use sqlx::{FromRow, Pool, Postgres};

use crate::error::{AppError, Result};
use crate::models::{BoxRef, Clip, DayEvent, DayNote, Event, EventRef, PutDayEventsResponse};
use crate::review::day::{
    day_summary, next_day_in_pile, previous_day_in_pile, sort_clips_oldest_first, split_piles,
    time_of_day, ClipSortKey, DaySummary, DaySummaryCounts, Piles,
};
use crate::review::events::{apply_day_events, events_for_day, DayEventsError, DayStats};
use crate::review::short::{is_short, split_short};
use crate::review::state::review_state;
use crate::review::strip::{build_strip, StripResponse};
use crate::services::settings::get_settings;

/// R2.7: the Home window is fixed at fourteen days, including today.
pub const DAYS_WINDOW_DAYS: u32 = 14;

// D4.2.2 also needs days whose clips are all thrown out, so there is no
// HAVING filter here. Home's `split_piles` still leaves those days out
// because they have no unreviewed clips.
const DAY_AGGREGATES_SQL: &str = "SELECT local_date,
        COUNT(*) FILTER (WHERE discarded_at IS NULL) AS clip_count,
        COUNT(*) FILTER (WHERE discarded_at IS NULL AND reviewed_at IS NULL)
            AS unreviewed_count,
        COUNT(*) FILTER (WHERE discarded_at IS NULL AND reviewed_at IS NOT NULL)
            AS reviewed_count,
        COUNT(*) FILTER (WHERE discarded_at IS NULL AND is_best) AS best_count,
        COUNT(*) FILTER (
            WHERE discarded_at IS NULL
              AND duration IS NOT NULL
              AND $1 > 0
              AND NOT hidden_override
              AND duration < $1 * 1000
        ) AS short_count,
        COUNT(*) FILTER (WHERE discarded_at IS NOT NULL) AS thrown_out_count,
        COALESCE(SUM(duration) FILTER (WHERE discarded_at IS NULL), 0)::BIGINT
            AS total_duration_ms
     FROM videos
     GROUP BY local_date
     ORDER BY local_date DESC";

// D4.2.3 only shows clip, unreviewed and Best counts. Thrown-out clips are
// left out of all three, as in DAY_AGGREGATES_SQL.
const STRIP_STATS_SQL: &str = "SELECT local_date,
        COUNT(*) FILTER (WHERE discarded_at IS NULL) AS clip_count,
        COUNT(*) FILTER (WHERE discarded_at IS NULL AND reviewed_at IS NULL)
            AS unreviewed_count,
        COUNT(*) FILTER (WHERE discarded_at IS NULL AND is_best) AS best_count
     FROM videos
     WHERE local_date >= $1 AND local_date <= $2
     GROUP BY local_date";

const DAY_CLIPS_SQL: &str = "SELECT id, file_name, title, description, created_date, duration,
        thumbnail_path, original_file_path, rating, local_date, is_best, reviewed_at,
        discarded_at, hidden_override, created_at
     FROM videos
     WHERE local_date = $1";

const DAY_CLIP_BOXES_SQL: &str = "SELECT vs.video_id, s.id, s.name
     FROM video_shoeboxes vs
     JOIN shoeboxes s ON s.id = vs.shoebox_id
     JOIN videos v ON v.id = vs.video_id
     WHERE v.local_date = $1
     ORDER BY s.name, s.id";

const DAY_NOTE_SQL: &str = "SELECT note FROM day_notes WHERE local_date = $1";

const EVENTS_SQL: &str = "SELECT id, name, first_day, last_day, created_at, updated_at FROM events";

const NOTE_DAYS_SQL: &str = "SELECT local_date FROM day_notes";

const BOX_COUNTS_SQL: &str = "SELECT s.id, s.name,
            COUNT(v.id) FILTER (WHERE v.discarded_at IS NULL) AS clip_count
     FROM shoeboxes s
     LEFT JOIN video_shoeboxes vs ON vs.shoebox_id = s.id
     LEFT JOIN videos v ON v.id = vs.video_id
     GROUP BY s.id, s.name
     ORDER BY s.name";

const BEST_YEARS_SQL: &str = "SELECT DISTINCT EXTRACT(YEAR FROM local_date)::INTEGER AS year
     FROM videos
     WHERE is_best AND discarded_at IS NULL
     ORDER BY year DESC";

/// The older-pile totals and their day rows (D4.2.1).
#[derive(Debug, Clone, Serialize)]
pub struct OlderPile {
    pub day_count: i64,
    pub clip_count: i64,
    pub days: Vec<DaySummary>,
}

/// A Box link on Home. Thrown-out clips do not count (R2.6).
#[derive(Debug, Clone, Serialize, FromRow)]
pub struct BoxSummary {
    pub id: String,
    pub name: String,
    pub clip_count: i64,
}

/// The response of `GET /api/days` (D4.2.1).
#[derive(Debug, Clone, Serialize)]
pub struct DaysResponse {
    pub today: NaiveDate,
    pub window_days: u32,
    pub new: Vec<DaySummary>,
    pub older: OlderPile,
    pub boxes: Vec<BoxSummary>,
    pub best_years: Vec<i32>,
}

/// The response of `GET /api/days/{date}` (D4.2.2).
#[derive(Debug, Clone, Serialize)]
pub struct DayDetail {
    pub day: DaySummary,
    pub note: Option<String>,
    pub clips: Vec<Clip>,
    pub short_clips: Vec<Clip>,
    pub thrown_out: Vec<Clip>,
    pub summary: DaySummaryCounts,
    pub next_day: Option<NaiveDate>,
    pub previous_day: Option<NaiveDate>,
}

/// One grouped row from `videos`. All counts except `thrown_out_count` leave
/// thrown-out clips out; short clips stay in `unreviewed_count` (R2.1, R7.2).
#[derive(Debug, Clone, FromRow)]
struct DayAggregate {
    local_date: NaiveDate,
    clip_count: i64,
    unreviewed_count: i64,
    reviewed_count: i64,
    best_count: i64,
    short_count: i64,
    thrown_out_count: i64,
    total_duration_ms: i64,
}

impl DayAggregate {
    fn into_summary(self, events: &[Event], note_days: &HashSet<NaiveDate>) -> DaySummary {
        let day = self.local_date;
        DaySummary {
            date: day,
            clip_count: self.clip_count,
            unreviewed_count: self.unreviewed_count,
            reviewed_count: self.reviewed_count,
            best_count: self.best_count,
            short_count: self.short_count,
            thrown_out_count: self.thrown_out_count,
            total_duration_ms: self.total_duration_ms,
            events: events_for_day(events, day),
            has_note: note_days.contains(&day),
            review_state: review_state(self.clip_count, self.unreviewed_count, self.reviewed_count),
        }
    }
}

/// One grouped `videos` row for the AroundThisDay strip (D4.2.3). The strip
/// has no use for thrown-out counts, durations or per-Box totals, so those
/// `DayStats` fields are zero. The Event summary (D4.4) loads its own stats.
#[derive(Debug, Clone, FromRow)]
struct StripDayRow {
    local_date: NaiveDate,
    clip_count: i64,
    unreviewed_count: i64,
    best_count: i64,
}

impl StripDayRow {
    fn into_stats(self) -> DayStats {
        DayStats {
            date: self.local_date,
            clip_count: self.clip_count,
            unreviewed_count: self.unreviewed_count,
            best_count: self.best_count,
            thrown_out_count: 0,
            total_duration_ms: 0,
            boxes: Vec::new(),
        }
    }
}

/// A `videos` row of one day. `created_at` is not in the D4.1 clip shape, but
/// it is the second D2.2 sort key.
#[derive(Debug, Clone, FromRow)]
struct DayClipRow {
    id: String,
    file_name: String,
    title: Option<String>,
    description: Option<String>,
    created_date: Option<String>,
    duration: Option<i64>,
    thumbnail_path: Option<String>,
    original_file_path: Option<String>,
    rating: Option<i32>,
    local_date: NaiveDate,
    is_best: bool,
    reviewed_at: Option<DateTime<Utc>>,
    discarded_at: Option<DateTime<Utc>>,
    hidden_override: bool,
    created_at: NaiveDateTime,
}

impl DayClipRow {
    fn into_clip(
        self,
        short_clip_seconds: u32,
        boxes: Vec<BoxRef>,
        events: &[EventRef],
    ) -> Clip {
        let time_of_day = time_of_day(self.created_date.as_deref());
        let is_short = is_short(self.duration, short_clip_seconds, self.hidden_override);

        Clip {
            id: self.id,
            file_name: self.file_name,
            title: self.title,
            description: self.description,
            created_date: self.created_date,
            duration: self.duration,
            thumbnail_path: self.thumbnail_path,
            original_file_path: self.original_file_path,
            rating: self.rating,
            local_date: self.local_date,
            time_of_day,
            is_best: self.is_best,
            reviewed_at: self.reviewed_at,
            discarded_at: self.discarded_at,
            hidden_override: self.hidden_override,
            is_short,
            boxes,
            events: events.to_vec(),
        }
    }
}

#[derive(Debug, FromRow)]
struct DayClipBoxRow {
    video_id: String,
    id: String,
    name: String,
}

/// Load Home's days list using the generated `videos.local_date` column
/// (D2.2, D4.2.1). `today` is supplied by the route so tests and the browser's
/// local date agree.
pub async fn get_days(db: &Pool<Postgres>, today: NaiveDate) -> Result<DaysResponse> {
    let settings = get_settings(db).await?;
    let events = load_events(db).await?;
    let note_days = load_note_days(db).await?;
    let days = load_day_summaries(db, settings.short_clip_seconds, &events, &note_days).await?;
    let boxes = sqlx::query_as::<_, BoxSummary>(BOX_COUNTS_SQL)
        .fetch_all(db)
        .await?;
    let best_years = sqlx::query_scalar::<_, i32>(BEST_YEARS_SQL)
        .fetch_all(db)
        .await?;

    Ok(build_response(today, days, boxes, best_years))
}

/// Load one day's watch flow and end-of-day data (D4.2.2). A date with no
/// clips at all returns a zero day summary and empty lists. A date whose clips
/// are all thrown out still returns them in `thrown_out`.
pub async fn get_day(
    db: &Pool<Postgres>,
    date: NaiveDate,
    today: NaiveDate,
) -> Result<DayDetail> {
    let settings = get_settings(db).await?;
    let events = load_events(db).await?;
    let note_days = load_note_days(db).await?;
    let days = load_day_summaries(db, settings.short_clip_seconds, &events, &note_days).await?;
    let note = sqlx::query_scalar::<_, String>(DAY_NOTE_SQL)
        .bind(date)
        .fetch_optional(db)
        .await?;
    let day = days
        .iter()
        .find(|day| day.date == date)
        .cloned()
        .unwrap_or_else(|| empty_day(date, &events, &note_days));
    let clips = load_day_clips(db, date, settings.short_clip_seconds, &events).await?;

    Ok(build_day_detail(day, note, clips, &days, today))
}

/// Load the AroundThisDay strip (D4.2.3). Only the dates in the window are
/// queried; `review::strip::build_strip` fills the gap days and attaches
/// Events, so `src/review/` needs no SQLx.
pub async fn get_strip(
    db: &Pool<Postgres>,
    around: NaiveDate,
    days: u32,
) -> Result<StripResponse> {
    let (first, last) = strip_range(around, days);
    let events = load_events(db).await?;
    let stats = sqlx::query_as::<_, StripDayRow>(STRIP_STATS_SQL)
        .bind(first)
        .bind(last)
        .fetch_all(db)
        .await?
        .into_iter()
        .map(StripDayRow::into_stats)
        .collect::<Vec<_>>();

    Ok(StripResponse {
        around,
        days: build_strip(around, days, &stats, &events),
    })
}

/// The inclusive dates a `days`-long strip loads: `days / 2` before `around`,
/// then `around`, then the rest (D4.2.3).
fn strip_range(around: NaiveDate, days: u32) -> (NaiveDate, NaiveDate) {
    let first = around - Duration::days(i64::from(days / 2));
    let last = first + Duration::days(i64::from(days.saturating_sub(1)));
    (first, last)
}

/// D4.2.2: assemble the response from already-loaded values, so the shape can
/// be tested without a database. `clips` must be oldest first; `split_short`
/// keeps that order in both lists.
pub fn build_day_detail(
    day: DaySummary,
    note: Option<String>,
    clips: Vec<Clip>,
    days: &[DaySummary],
    today: NaiveDate,
) -> DayDetail {
    let summary = day_summary(&clips);
    let (thrown_out, kept): (Vec<Clip>, Vec<Clip>) = clips
        .into_iter()
        .partition(|clip| clip.discarded_at.is_some());
    let (clips, short_clips) = split_short(kept);
    let next_day = next_day_in_pile(days, day.date, today, DAYS_WINDOW_DAYS);
    let previous_day = previous_day_in_pile(days, day.date, today, DAYS_WINDOW_DAYS);

    DayDetail {
        day,
        note,
        clips,
        short_clips,
        thrown_out,
        summary,
        next_day,
        previous_day,
    }
}

async fn load_events(db: &Pool<Postgres>) -> Result<Vec<Event>> {
    Ok(sqlx::query_as::<_, Event>(EVENTS_SQL).fetch_all(db).await?)
}

async fn load_note_days(db: &Pool<Postgres>) -> Result<HashSet<NaiveDate>> {
    Ok(sqlx::query_scalar::<_, NaiveDate>(NOTE_DAYS_SQL)
        .fetch_all(db)
        .await?
        .into_iter()
        .collect())
}

async fn load_day_summaries(
    db: &Pool<Postgres>,
    short_clip_seconds: u32,
    events: &[Event],
    note_days: &HashSet<NaiveDate>,
) -> Result<Vec<DaySummary>> {
    let aggregates = sqlx::query_as::<_, DayAggregate>(DAY_AGGREGATES_SQL)
        .bind(i64::from(short_clip_seconds))
        .fetch_all(db)
        .await?;

    Ok(aggregates
        .into_iter()
        .map(|aggregate| aggregate.into_summary(events, note_days))
        .collect())
}

/// Load one day's clips with their Boxes and Events, oldest first. The
/// `is_short` flag uses the current setting (D4.1, D5.4).
async fn load_day_clips(
    db: &Pool<Postgres>,
    date: NaiveDate,
    short_clip_seconds: u32,
    events: &[Event],
) -> Result<Vec<Clip>> {
    let mut rows = sqlx::query_as::<_, DayClipRow>(DAY_CLIPS_SQL)
        .bind(date)
        .fetch_all(db)
        .await?;
    sort_clips_oldest_first(&mut rows, |row| {
        ClipSortKey::new(
            row.created_date.clone(),
            row.created_at,
            row.file_name.clone(),
        )
    });

    let mut boxes_by_clip: HashMap<String, Vec<BoxRef>> = HashMap::new();
    let box_rows = sqlx::query_as::<_, DayClipBoxRow>(DAY_CLIP_BOXES_SQL)
        .bind(date)
        .fetch_all(db)
        .await?;
    for row in box_rows {
        boxes_by_clip
            .entry(row.video_id)
            .or_default()
            .push(BoxRef {
                id: row.id,
                name: row.name,
            });
    }

    let day_events = events_for_day(events, date);
    Ok(rows
        .into_iter()
        .map(|row| {
            let boxes = boxes_by_clip.remove(&row.id).unwrap_or_default();
            row.into_clip(short_clip_seconds, boxes, &day_events)
        })
        .collect())
}

/// A day with no clips at all still has a date, any Events spanning it and
/// whether a Note exists (D4.2.2).
fn empty_day(
    date: NaiveDate,
    events: &[Event],
    note_days: &HashSet<NaiveDate>,
) -> DaySummary {
    DaySummary {
        date,
        clip_count: 0,
        unreviewed_count: 0,
        reviewed_count: 0,
        best_count: 0,
        short_count: 0,
        thrown_out_count: 0,
        total_duration_ms: 0,
        events: events_for_day(events, date),
        has_note: note_days.contains(&date),
        review_state: review_state(0, 0, 0),
    }
}

/// Split mapped days into the two piles and add the older totals (D4.2.1).
fn build_response(
    today: NaiveDate,
    days: Vec<DaySummary>,
    boxes: Vec<BoxSummary>,
    best_years: Vec<i32>,
) -> DaysResponse {
    let Piles { new, older } = split_piles(&days, today, DAYS_WINDOW_DAYS);
    let older = OlderPile {
        day_count: older.len() as i64,
        // R2.4: the older-pile count is the clips still to review.
        clip_count: older.iter().map(|day| day.unreviewed_count).sum(),
        days: older,
    };

    DaysResponse {
        today,
        window_days: DAYS_WINDOW_DAYS,
        new,
        older,
        boxes,
        best_years,
    }
}

/// D4.2.5: longest note, counted in characters.
pub const MAX_NOTE_CHARS: usize = 10_000;

/// D4.2.5: trim a note. An empty result is `None` (delete the row). A note
/// over 10,000 characters (not bytes) is a 400.
pub fn normalize_note(raw: &str) -> Result<Option<String>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > MAX_NOTE_CHARS {
        return Err(AppError::BadRequest(format!(
            "note is longer than {MAX_NOTE_CHARS} characters"
        )));
    }
    Ok(Some(trimmed.to_string()))
}

/// D4.2.4: make `date` belong to exactly the listed Events. The whole plan is
/// checked before the first write, and the writes share one transaction.
pub async fn put_day_events(
    db: &Pool<Postgres>,
    date: NaiveDate,
    event_ids: &[String],
) -> Result<PutDayEventsResponse> {
    let mut tx = db.begin().await?;

    let events: Vec<Event> = sqlx::query_as::<_, Event>(
        "SELECT id, name, first_day, last_day, created_at, updated_at
         FROM events ORDER BY first_day, name FOR UPDATE",
    )
    .fetch_all(&mut *tx)
    .await?;

    let plan = apply_day_events(date, &events, event_ids).map_err(|error| match error {
        DayEventsError::UnknownIds(_) => AppError::NotFound(error.to_string()),
        DayEventsError::Conflict { .. } => AppError::Conflict(error.to_string()),
    })?;

    for change in &plan {
        sqlx::query(
            "UPDATE events SET first_day = $1, last_day = $2,
                 updated_at = CURRENT_TIMESTAMP WHERE id = $3",
        )
        .bind(change.first_day)
        .bind(change.last_day)
        .bind(change.event_id)
        .execute(&mut *tx)
        .await?;
    }

    let result = sqlx::query_as::<_, DayEvent>(
        "SELECT id, name, first_day, last_day FROM events
         WHERE first_day <= $1 AND last_day >= $1 ORDER BY first_day, name",
    )
    .bind(date)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(result)
}

/// D4.2.5: save, or delete when empty, the note for `date`.
pub async fn put_day_note(db: &Pool<Postgres>, date: NaiveDate, raw: &str) -> Result<DayNote> {
    let note = normalize_note(raw)?;
    match &note {
        None => {
            sqlx::query("DELETE FROM day_notes WHERE local_date = $1")
                .bind(date)
                .execute(db)
                .await?;
        }
        Some(text) => {
            sqlx::query(
                "INSERT INTO day_notes (local_date, note) VALUES ($1, $2)
                 ON CONFLICT (local_date) DO UPDATE
                 SET note = EXCLUDED.note, updated_at = CURRENT_TIMESTAMP",
            )
            .bind(date)
            .bind(text)
            .execute(db)
            .await?;
        }
    }
    Ok(DayNote { date, note })
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDateTime;
    use serde_json::json;

    use crate::review::state::ReviewState;

    fn day(value: &str) -> NaiveDate {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("valid fake date")
    }

    fn timestamp(value: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%M:%S").expect("valid fake timestamp")
    }

    fn event(id: &str, name: &str, first_day: &str, last_day: &str) -> Event {
        Event {
            id: id.to_string(),
            name: name.to_string(),
            first_day: day(first_day),
            last_day: day(last_day),
            created_at: timestamp("2026-01-01T00:00:00"),
            updated_at: timestamp("2026-01-01T00:00:00"),
        }
    }

    fn aggregate(date: &str) -> DayAggregate {
        DayAggregate {
            local_date: day(date),
            clip_count: 9,
            unreviewed_count: 7,
            reviewed_count: 2,
            best_count: 1,
            short_count: 2,
            thrown_out_count: 1,
            total_duration_ms: 184_000,
        }
    }

    fn summary(date: &str, clip_count: i64, unreviewed_count: i64) -> DaySummary {
        DaySummary {
            date: day(date),
            clip_count,
            unreviewed_count,
            reviewed_count: clip_count - unreviewed_count,
            best_count: 0,
            short_count: 0,
            thrown_out_count: 0,
            total_duration_ms: 0,
            events: Vec::new(),
            has_note: false,
            review_state: ReviewState::InProgress,
        }
    }

    #[test]
    fn aggregate_maps_counts_events_note_and_review_state() {
        let events = vec![
            event("event-1", "Fake Camp Week", "2026-07-01", "2026-07-07"),
            event("event-2", "Another Event", "2026-08-01", "2026-08-02"),
        ];
        let note_days = HashSet::from([day("2026-07-04")]);

        let mapped = aggregate("2026-07-04").into_summary(&events, &note_days);

        assert_eq!(mapped.date, day("2026-07-04"));
        assert_eq!(mapped.clip_count, 9);
        assert_eq!(mapped.unreviewed_count, 7);
        assert_eq!(mapped.reviewed_count, 2);
        assert_eq!(mapped.best_count, 1);
        assert_eq!(mapped.short_count, 2);
        assert_eq!(mapped.thrown_out_count, 1);
        assert_eq!(mapped.total_duration_ms, 184_000);
        assert_eq!(mapped.events.len(), 1);
        assert_eq!(mapped.events[0].id, "event-1");
        assert!(mapped.has_note);
        assert_eq!(mapped.review_state, ReviewState::InProgress);
    }

    #[test]
    fn aggregate_without_a_note_or_reviewed_clip_is_not_started() {
        let row = DayAggregate {
            clip_count: 3,
            unreviewed_count: 3,
            reviewed_count: 0,
            ..aggregate("2026-07-04")
        };

        let mapped = row.into_summary(&[], &HashSet::new());

        assert!(!mapped.has_note);
        assert!(mapped.events.is_empty());
        assert_eq!(mapped.review_state, ReviewState::NotStarted);
    }

    #[test]
    fn response_uses_the_fourteen_day_window_and_unreviewed_older_count() {
        let today = day("2026-12-20");
        let days = vec![
            summary("2026-12-07", 9, 7),
            summary("2026-12-06", 10, 4),
            summary("2026-11-30", 5, 2),
            summary("2026-12-19", 3, 0),
        ];

        let response = build_response(today, days, Vec::new(), Vec::new());

        assert_eq!(response.today, today);
        assert_eq!(response.window_days, 14);
        assert_eq!(response.new.len(), 1);
        assert_eq!(response.new[0].date, day("2026-12-07"));
        assert_eq!(response.older.day_count, 2);
        assert_eq!(response.older.clip_count, 6);
        assert_eq!(response.older.days[0].date, day("2026-12-06"));
        assert_eq!(response.older.days[1].date, day("2026-11-30"));
    }

    #[test]
    fn days_response_serializes_with_the_d421_shape() {
        let response = DaysResponse {
            today: day("2026-12-20"),
            window_days: 14,
            new: vec![aggregate("2026-12-19").into_summary(&[], &HashSet::new())],
            older: OlderPile {
                day_count: 1,
                clip_count: 4,
                days: vec![summary("2026-11-30", 5, 4)],
            },
            boxes: vec![BoxSummary {
                id: "00000000-0000-4000-8000-0000000000b1".to_string(),
                name: "Sample Lake Trip".to_string(),
                clip_count: 12,
            }],
            best_years: vec![2026, 2025],
        };

        let value = serde_json::to_value(response).unwrap();
        let mut keys: Vec<&str> = value
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            [
                "best_years",
                "boxes",
                "new",
                "older",
                "today",
                "window_days"
            ]
        );
        assert_eq!(value["today"], json!("2026-12-20"));
        assert_eq!(value["window_days"], json!(14));
        assert_eq!(
            value["new"][0],
            json!({
                "date": "2026-12-19",
                "clip_count": 9,
                "unreviewed_count": 7,
                "reviewed_count": 2,
                "best_count": 1,
                "short_count": 2,
                "thrown_out_count": 1,
                "total_duration_ms": 184000,
                "events": [],
                "has_note": false,
                "review_state": "in_progress"
            })
        );
        assert_eq!(
            value["older"],
            json!({
                "day_count": 1,
                "clip_count": 4,
                "days": [{
                    "date": "2026-11-30",
                    "clip_count": 5,
                    "unreviewed_count": 4,
                    "reviewed_count": 1,
                    "best_count": 0,
                    "short_count": 0,
                    "thrown_out_count": 0,
                    "total_duration_ms": 0,
                    "events": [],
                    "has_note": false,
                    "review_state": "in_progress"
                }]
            })
        );
        assert_eq!(
            value["boxes"],
            json!([{
                "id": "00000000-0000-4000-8000-0000000000b1",
                "name": "Sample Lake Trip",
                "clip_count": 12
            }])
        );
        assert_eq!(value["best_years"], json!([2026, 2025]));
    }

    fn clip(id: &str) -> Clip {
        Clip {
            id: id.to_string(),
            file_name: format!("{id}.MP4"),
            title: None,
            description: None,
            created_date: Some("2026-07-04T18:22:05.000000Z".to_string()),
            duration: Some(12_400),
            thumbnail_path: None,
            original_file_path: None,
            rating: None,
            local_date: day("2026-07-04"),
            time_of_day: Some("18:22".to_string()),
            is_best: false,
            reviewed_at: None,
            discarded_at: None,
            hidden_override: false,
            is_short: false,
            boxes: Vec::new(),
            events: Vec::new(),
        }
    }

    fn decision_time() -> Option<DateTime<Utc>> {
        Some(
            "2026-12-20T15:10:00Z"
                .parse::<DateTime<Utc>>()
                .expect("valid fake timestamp"),
        )
    }

    fn box_ref(id: &str, name: &str) -> BoxRef {
        BoxRef {
            id: id.to_string(),
            name: name.to_string(),
        }
    }

    fn event_ref(id: &str, name: &str) -> EventRef {
        EventRef {
            id: id.to_string(),
            name: name.to_string(),
        }
    }

    fn clip_ids(clips: &[Clip]) -> Vec<&str> {
        clips.iter().map(|clip| clip.id.as_str()).collect()
    }

    #[test]
    fn day_detail_assembles_clips_summary_and_navigation() {
        let current = DaySummary {
            date: day("2026-07-04"),
            clip_count: 3,
            unreviewed_count: 1,
            reviewed_count: 2,
            best_count: 1,
            short_count: 1,
            thrown_out_count: 1,
            total_duration_ms: 40_000,
            events: vec![event_ref("event-1", "Fake Camp Week")],
            has_note: true,
            review_state: ReviewState::InProgress,
        };
        let days = vec![
            current.clone(),
            summary("2026-07-05", 4, 2),
            summary("2026-07-03", 4, 1),
            summary("2026-07-02", 0, 0),
        ];
        let clips = vec![
            // Reviewed, Best, noted and in Sample Lake Trip.
            Clip {
                description: Some("Jumped off the fake dock".to_string()),
                is_best: true,
                reviewed_at: decision_time(),
                boxes: vec![box_ref("box-1", "Sample Lake Trip")],
                ..clip("long")
            },
            // Reviewed short clip in Test Birthday.
            Clip {
                is_short: true,
                reviewed_at: decision_time(),
                boxes: vec![box_ref("box-2", "Test Birthday")],
                ..clip("short")
            },
            // Thrown out: its Best, Note and Box do not count.
            Clip {
                description: Some("Bad fake take".to_string()),
                is_best: true,
                reviewed_at: decision_time(),
                discarded_at: decision_time(),
                boxes: vec![box_ref("box-1", "Sample Lake Trip")],
                ..clip("thrown")
            },
            // Still unreviewed.
            clip("unreviewed"),
        ];

        let detail = build_day_detail(
            current.clone(),
            Some("Rainy morning at Sample Lake".to_string()),
            clips,
            &days,
            day("2026-07-05"),
        );

        assert_eq!(detail.day.date, current.date);
        assert_eq!(detail.day.clip_count, 3);
        assert_eq!(detail.day.events.len(), 1);
        assert_eq!(detail.day.events[0].id, "event-1");
        assert!(detail.day.has_note);
        assert_eq!(detail.day.review_state, ReviewState::InProgress);
        assert_eq!(
            detail.note.as_deref(),
            Some("Rainy morning at Sample Lake")
        );
        assert_eq!(clip_ids(&detail.clips), ["long", "unreviewed"]);
        assert_eq!(clip_ids(&detail.short_clips), ["short"]);
        assert_eq!(clip_ids(&detail.thrown_out), ["thrown"]);
        assert_eq!(
            detail.summary,
            DaySummaryCounts {
                reviewed: 2,
                boxed: vec![
                    crate::review::day::BoxClipCount {
                        id: "box-1".to_string(),
                        name: "Sample Lake Trip".to_string(),
                        count: 1,
                    },
                    crate::review::day::BoxClipCount {
                        id: "box-2".to_string(),
                        name: "Test Birthday".to_string(),
                        count: 1,
                    },
                ],
                best: 1,
                with_note: 1,
                thrown_out: 1,
                still_unreviewed: 1,
            }
        );
        assert_eq!(detail.next_day, Some(day("2026-07-03")));
        assert_eq!(detail.previous_day, Some(day("2026-07-05")));
    }

    #[test]
    fn empty_day_detail_has_a_zero_summary_and_empty_lists() {
        let empty_day = DaySummary {
            date: day("2026-07-04"),
            clip_count: 0,
            unreviewed_count: 0,
            reviewed_count: 0,
            best_count: 0,
            short_count: 0,
            thrown_out_count: 0,
            total_duration_ms: 0,
            events: Vec::new(),
            has_note: false,
            review_state: ReviewState::NotStarted,
        };

        let detail = build_day_detail(empty_day, None, Vec::new(), &[], day("2026-07-05"));

        assert!(detail.clips.is_empty());
        assert!(detail.short_clips.is_empty());
        assert!(detail.thrown_out.is_empty());
        assert_eq!(
            detail.summary,
            DaySummaryCounts {
                reviewed: 0,
                boxed: Vec::new(),
                best: 0,
                with_note: 0,
                thrown_out: 0,
                still_unreviewed: 0,
            }
        );
        assert_eq!(detail.next_day, None);
        assert_eq!(detail.previous_day, None);

        let value = serde_json::to_value(&detail).unwrap();
        let mut keys: Vec<&str> = value
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            [
                "clips",
                "day",
                "next_day",
                "note",
                "previous_day",
                "short_clips",
                "summary",
                "thrown_out"
            ]
        );
        assert_eq!(value["day"]["date"], json!("2026-07-04"));
        assert_eq!(value["day"]["clip_count"], json!(0));
        assert_eq!(value["day"]["review_state"], json!("not_started"));
        assert_eq!(value["note"], serde_json::Value::Null);
        assert_eq!(value["clips"], json!([]));
        assert_eq!(value["short_clips"], json!([]));
        assert_eq!(value["thrown_out"], json!([]));
        assert_eq!(value["next_day"], serde_json::Value::Null);
        assert_eq!(value["previous_day"], serde_json::Value::Null);
    }

    #[test]
    fn day_detail_serializes_the_complete_d422_shape() {
        let day_summary = DaySummary {
            date: day("2026-07-04"),
            clip_count: 2,
            unreviewed_count: 1,
            reviewed_count: 1,
            best_count: 1,
            short_count: 1,
            thrown_out_count: 1,
            total_duration_ms: 20_000,
            events: vec![event_ref("event-1", "Fake Camp Week")],
            has_note: true,
            review_state: ReviewState::InProgress,
        };
        let clips = vec![
            Clip {
                is_best: true,
                reviewed_at: decision_time(),
                ..clip("kept")
            },
            Clip {
                is_short: true,
                ..clip("short")
            },
            Clip {
                discarded_at: decision_time(),
                ..clip("thrown")
            },
        ];

        let detail = build_day_detail(
            day_summary,
            Some("Rainy morning at Sample Lake".to_string()),
            clips,
            &[],
            day("2026-07-05"),
        );

        let value = serde_json::to_value(&detail).unwrap();
        let mut keys: Vec<&str> = value
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            [
                "clips",
                "day",
                "next_day",
                "note",
                "previous_day",
                "short_clips",
                "summary",
                "thrown_out"
            ]
        );
        assert_eq!(value["day"]["date"], json!("2026-07-04"));
        assert_eq!(value["day"]["review_state"], json!("in_progress"));
        assert_eq!(value["note"], json!("Rainy morning at Sample Lake"));
        assert_eq!(value["clips"][0]["id"], json!("kept"));
        assert_eq!(value["clips"][0]["is_short"], json!(false));
        assert_eq!(value["short_clips"][0]["id"], json!("short"));
        assert_eq!(value["short_clips"][0]["is_short"], json!(true));
        assert_eq!(value["thrown_out"][0]["id"], json!("thrown"));
        assert_eq!(
            value["thrown_out"][0]["discarded_at"],
            json!("2026-12-20T15:10:00Z")
        );
        assert_eq!(
            value["summary"],
            json!({
                "reviewed": 1,
                "boxed": [],
                "best": 1,
                "with_note": 0,
                "thrown_out": 1,
                "still_unreviewed": 1
            })
        );
        assert_eq!(value["next_day"], serde_json::Value::Null);
        assert_eq!(value["previous_day"], serde_json::Value::Null);
    }

    #[test]
    fn missing_day_summary_is_zero_with_its_events_and_note_flag() {
        let events = vec![event(
            "event-1",
            "Fake Camp Week",
            "2026-07-01",
            "2026-07-07",
        )];
        let note_days = HashSet::from([day("2026-07-04")]);

        let summary = empty_day(day("2026-07-04"), &events, &note_days);

        assert_eq!(summary.date, day("2026-07-04"));
        assert_eq!(summary.clip_count, 0);
        assert_eq!(summary.unreviewed_count, 0);
        assert_eq!(summary.reviewed_count, 0);
        assert_eq!(summary.best_count, 0);
        assert_eq!(summary.short_count, 0);
        assert_eq!(summary.thrown_out_count, 0);
        assert_eq!(summary.total_duration_ms, 0);
        assert_eq!(summary.events.len(), 1);
        assert_eq!(summary.events[0].id, "event-1");
        assert!(summary.has_note);
        assert_eq!(summary.review_state, ReviewState::NotStarted);
    }

    #[test]
    fn clip_row_marks_short_clips_with_the_current_setting() {
        let row = DayClipRow {
            id: "clip-1".to_string(),
            file_name: "CLIP_0001.MP4".to_string(),
            title: None,
            description: None,
            created_date: Some("2026-07-04T18:22:05.000000Z".to_string()),
            duration: Some(2_999),
            thumbnail_path: None,
            original_file_path: None,
            rating: None,
            local_date: day("2026-07-04"),
            is_best: true,
            reviewed_at: decision_time(),
            discarded_at: None,
            hidden_override: false,
            created_at: timestamp("2026-01-01T00:00:00"),
        };

        let clip = row.clone().into_clip(
            3,
            vec![box_ref("box-1", "Sample Lake Trip")],
            &[event_ref("event-1", "Fake Camp Week")],
        );

        assert!(clip.is_short);
        assert_eq!(clip.time_of_day.as_deref(), Some("18:22"));
        assert_eq!(clip.boxes[0].name, "Sample Lake Trip");
        assert_eq!(clip.events[0].name, "Fake Camp Week");

        let hidden = DayClipRow {
            hidden_override: true,
            duration: Some(1),
            ..row
        };
        assert!(!hidden.into_clip(3, Vec::new(), &[]).is_short);
    }

    #[test]
    fn strip_range_covers_the_days_before_around_and_after_it() {
        assert_eq!(
            strip_range(day("2026-12-19"), 14),
            (day("2026-12-12"), day("2026-12-25"))
        );
        assert_eq!(
            strip_range(day("2026-07-04"), 7),
            (day("2026-07-01"), day("2026-07-07"))
        );
        assert_eq!(
            strip_range(day("2026-07-04"), 1),
            (day("2026-07-04"), day("2026-07-04"))
        );
    }

    #[test]
    fn normalize_note_trims() {
        assert_eq!(
            normalize_note("  fake note \n").unwrap(),
            Some("fake note".to_string())
        );
    }

    #[test]
    fn strip_row_maps_only_the_counts_the_strip_uses() {
        let row = StripDayRow {
            local_date: day("2026-12-19"),
            clip_count: 9,
            unreviewed_count: 7,
            best_count: 1,
        };

        assert_eq!(
            row.into_stats(),
            DayStats {
                date: day("2026-12-19"),
                clip_count: 9,
                unreviewed_count: 7,
                best_count: 1,
                thrown_out_count: 0,
                total_duration_ms: 0,
                boxes: Vec::new(),
            }
        );
    }

    #[test]
    fn normalize_note_empty_means_delete() {
        assert_eq!(normalize_note("").unwrap(), None);
        assert_eq!(normalize_note(" \t\n ").unwrap(), None);
    }

    #[test]
    fn normalize_note_allows_exactly_the_limit() {
        let note = "a".repeat(MAX_NOTE_CHARS);
        assert_eq!(normalize_note(&note).unwrap(), Some(note));
    }

    #[test]
    fn normalize_note_rejects_one_over_the_limit() {
        let note = "a".repeat(MAX_NOTE_CHARS + 1);
        assert!(matches!(
            normalize_note(&note),
            Err(AppError::BadRequest(_))
        ));
    }

    #[test]
    fn normalize_note_counts_characters_not_bytes() {
        let ok = "é".repeat(MAX_NOTE_CHARS);
        assert!(ok.len() > MAX_NOTE_CHARS);
        assert_eq!(normalize_note(&ok).unwrap(), Some(ok));
        let too_long = "é".repeat(MAX_NOTE_CHARS + 1);
        assert!(normalize_note(&too_long).is_err());
    }

    #[test]
    fn normalize_note_counts_after_trimming() {
        let note = format!("  {}  ", "a".repeat(MAX_NOTE_CHARS));
        assert!(normalize_note(&note).unwrap().is_some());
    }
}
