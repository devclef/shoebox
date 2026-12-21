use std::collections::BTreeMap;

use chrono::{NaiveDate, Utc};
use sqlx::{FromRow, Pool, Postgres};
use thiserror::Error;
use tracing::info;
use uuid::Uuid;

use crate::models::Event;
use crate::review::day::BoxClipCount;
use crate::review::events::{bracket_totals, validate_span, DayStats, EventTotals, SpanError};

const MAX_EVENT_NAME_CHARS: usize = 100;

const LIST_EVENTS_SQL: &str =
    "SELECT e.id, e.name, e.first_day, e.last_day, COUNT(v.id) AS clip_count
     FROM events e
     LEFT JOIN videos v ON v.local_date BETWEEN e.first_day AND e.last_day
     GROUP BY e.id, e.name, e.first_day, e.last_day
     ORDER BY e.first_day DESC, e.name ASC";
const CREATE_EVENT_SQL: &str =
    "INSERT INTO events (id, name, first_day, last_day, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, name, first_day, last_day, created_at, updated_at";
const UPDATE_EVENT_SQL: &str = "UPDATE events
     SET name = $1, first_day = $2, last_day = $3, updated_at = $4::timestamp
     WHERE id = $5
     RETURNING id, name, first_day, last_day, created_at, updated_at";
const DELETE_EVENT_SQL: &str = "DELETE FROM events WHERE id = $1";
const EVENT_BY_ID_SQL: &str = "SELECT id, name, first_day, last_day, created_at, updated_at
     FROM events
     WHERE id = $1";
const EVENT_SUMMARY_DAYS_SQL: &str = "SELECT local_date,
        COUNT(*) FILTER (WHERE discarded_at IS NULL) AS clip_count,
        COUNT(*) FILTER (WHERE discarded_at IS NULL AND reviewed_at IS NULL)
            AS unreviewed_count,
        COUNT(*) FILTER (WHERE discarded_at IS NULL AND is_best) AS best_count,
        COUNT(*) FILTER (WHERE discarded_at IS NOT NULL) AS thrown_out_count,
        COALESCE(SUM(duration) FILTER (WHERE discarded_at IS NULL), 0)::BIGINT
            AS total_duration_ms
     FROM videos
     WHERE local_date >= $1 AND local_date <= $2
     GROUP BY local_date
     ORDER BY local_date";
const EVENT_SUMMARY_BOXES_SQL: &str = "SELECT v.local_date, s.id, s.name, COUNT(*) AS count
     FROM videos v
     JOIN video_shoeboxes vs ON vs.video_id = v.id
     JOIN shoeboxes s ON s.id = vs.shoebox_id
     WHERE v.local_date >= $1 AND v.local_date <= $2
       AND v.discarded_at IS NULL
     GROUP BY v.local_date, s.id, s.name
     ORDER BY v.local_date, s.name, s.id";

/// The Event fields accepted by the create and update operations (D4.4).
#[derive(Debug, Clone, serde::Deserialize)]
pub struct EventInput {
    pub name: String,
    pub first_day: NaiveDate,
    pub last_day: NaiveDate,
}

/// An Event list row. Membership is counted from inclusive day spans.
#[derive(Debug, Clone, serde::Serialize, FromRow)]
pub struct EventListItem {
    pub id: String,
    pub name: String,
    pub first_day: NaiveDate,
    pub last_day: NaiveDate,
    pub clip_count: i64,
}

/// The Event fields in the D4.4 summary's `event` object.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct EventSummaryEvent {
    pub id: String,
    pub name: String,
    pub first_day: NaiveDate,
    pub last_day: NaiveDate,
}

impl From<Event> for EventSummaryEvent {
    fn from(event: Event) -> Self {
        Self {
            id: event.id,
            name: event.name,
            first_day: event.first_day,
            last_day: event.last_day,
        }
    }
}

/// The bracket totals returned by `GET /api/events/{id}/summary` (D4.4).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct EventSummary {
    pub event: EventSummaryEvent,
    pub day_count: i64,
    pub days_with_clips: i64,
    pub clip_count: i64,
    pub unreviewed_count: i64,
    pub best_count: i64,
    pub thrown_out_count: i64,
    pub total_duration_ms: i64,
    pub boxes: Vec<BoxClipCount>,
}

impl EventSummary {
    fn from_totals(event: Event, totals: EventTotals) -> Self {
        Self {
            event: event.into(),
            day_count: totals.day_count,
            days_with_clips: totals.days_with_clips,
            clip_count: totals.clip_count,
            unreviewed_count: totals.unreviewed_count,
            best_count: totals.best_count,
            thrown_out_count: totals.thrown_out_count,
            total_duration_ms: totals.total_duration_ms,
            boxes: totals.boxes,
        }
    }
}

/// One grouped `videos` row for an Event summary (D4.4). Every count except
/// `thrown_out_count` leaves thrown-out clips out.
#[derive(Debug, Clone, FromRow)]
struct EventDayRow {
    local_date: NaiveDate,
    clip_count: i64,
    unreviewed_count: i64,
    best_count: i64,
    thrown_out_count: i64,
    total_duration_ms: i64,
}

impl EventDayRow {
    fn into_stats(self, boxes: Vec<BoxClipCount>) -> DayStats {
        DayStats {
            date: self.local_date,
            clip_count: self.clip_count,
            unreviewed_count: self.unreviewed_count,
            best_count: self.best_count,
            thrown_out_count: self.thrown_out_count,
            total_duration_ms: self.total_duration_ms,
            boxes,
        }
    }
}

/// One Box total on one Event day. `count` excludes thrown-out clips.
#[derive(Debug, Clone, FromRow)]
struct EventDayBoxRow {
    local_date: NaiveDate,
    id: String,
    name: String,
    count: i64,
}

/// Outcomes the routes map to 400, 404 and 409 responses.
#[derive(Debug, Error)]
pub enum EventError {
    #[error("Event name must be 1-100 characters after trimming")]
    InvalidName,

    #[error("{0}")]
    InvalidSpan(#[from] SpanError),

    #[error("An event with this name already exists")]
    DuplicateName,

    #[error("Event not found: {0}")]
    NotFound(String),

    #[error("Database error: {0}")]
    Database(#[from] sqlx::Error),
}

pub type EventResult<T> = std::result::Result<T, EventError>;

pub struct EventService {
    db: Pool<Postgres>,
}

impl EventService {
    pub fn new(db: Pool<Postgres>) -> Self {
        Self { db }
    }

    /// List Events by newest first day, with clips inside each span counted.
    pub async fn list_events(&self) -> EventResult<Vec<EventListItem>> {
        let events = sqlx::query_as::<_, EventListItem>(LIST_EVENTS_SQL)
            .fetch_all(&self.db)
            .await
            .map_err(EventError::Database)?;

        Ok(events)
    }

    /// Load one Event's bracket totals (D4.4). A missing Event id is
    /// `EventError::NotFound`, which the route maps to 404.
    pub async fn event_summary(&self, id: &str) -> EventResult<EventSummary> {
        let event = sqlx::query_as::<_, Event>(EVENT_BY_ID_SQL)
            .bind(id)
            .fetch_optional(&self.db)
            .await
            .map_err(EventError::Database)?;
        let event = require_event(id, event)?;

        let day_rows = sqlx::query_as::<_, EventDayRow>(EVENT_SUMMARY_DAYS_SQL)
            .bind(event.first_day)
            .bind(event.last_day)
            .fetch_all(&self.db)
            .await
            .map_err(EventError::Database)?;
        let box_rows = sqlx::query_as::<_, EventDayBoxRow>(EVENT_SUMMARY_BOXES_SQL)
            .bind(event.first_day)
            .bind(event.last_day)
            .fetch_all(&self.db)
            .await
            .map_err(EventError::Database)?;

        Ok(build_event_summary(event, day_rows, box_rows))
    }

    /// Create an Event with a generated UUID and matching timestamps.
    pub async fn create_event(&self, input: EventInput) -> EventResult<Event> {
        let name = normalize_event_name(&input.name)?;
        validate_event_span(input.first_day, input.last_day)?;

        let id = Uuid::new_v4().to_string();
        let now = Utc::now().naive_utc();
        let event = sqlx::query_as::<_, Event>(CREATE_EVENT_SQL)
            .bind(&id)
            .bind(name)
            .bind(input.first_day)
            .bind(input.last_day)
            .bind(now)
            .bind(now)
            .fetch_one(&self.db)
            .await
            .map_err(map_event_write_error)?;

        info!("Created event '{}' ({})", event.name, event.id);
        Ok(event)
    }

    /// Replace an Event's name and span, retaining its creation timestamp.
    pub async fn update_event_by_id(&self, id: &str, input: EventInput) -> EventResult<Event> {
        let name = normalize_event_name(&input.name)?;
        validate_event_span(input.first_day, input.last_day)?;

        let now = Utc::now().naive_utc();
        let event = sqlx::query_as::<_, Event>(UPDATE_EVENT_SQL)
            .bind(name)
            .bind(input.first_day)
            .bind(input.last_day)
            .bind(now)
            .bind(id)
            .fetch_optional(&self.db)
            .await
            .map_err(map_event_write_error)?;

        match event {
            Some(event) => {
                info!("Updated event '{}' ({})", event.name, event.id);
                Ok(event)
            }
            None => Err(EventError::NotFound(id.to_string())),
        }
    }

    /// Delete only the Event row. Clip membership is derived, so clips stay.
    pub async fn delete_event_by_id(&self, id: &str) -> EventResult<()> {
        let result = sqlx::query(DELETE_EVENT_SQL)
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(EventError::Database)?;

        if result.rows_affected() == 0 {
            return Err(EventError::NotFound(id.to_string()));
        }

        info!("Deleted event ({id})");
        Ok(())
    }
}

fn require_event(id: &str, event: Option<Event>) -> EventResult<Event> {
    event.ok_or_else(|| EventError::NotFound(id.to_string()))
}

/// Merge per-day Box rows into the grouped video rows, then let the pure
/// `bracket_totals` apply the Event span and merge Box totals (D4.4).
fn build_event_summary(
    event: Event,
    day_rows: Vec<EventDayRow>,
    box_rows: Vec<EventDayBoxRow>,
) -> EventSummary {
    let mut boxes_by_day: BTreeMap<NaiveDate, Vec<BoxClipCount>> = BTreeMap::new();
    for row in box_rows {
        boxes_by_day
            .entry(row.local_date)
            .or_default()
            .push(BoxClipCount {
                id: row.id,
                name: row.name,
                count: row.count,
            });
    }

    let stats: Vec<DayStats> = day_rows
        .into_iter()
        .map(|row| {
            let boxes = boxes_by_day.remove(&row.local_date).unwrap_or_default();
            row.into_stats(boxes)
        })
        .collect();
    let totals = bracket_totals(&event, &stats);

    EventSummary::from_totals(event, totals)
}

fn normalize_event_name(name: &str) -> EventResult<String> {
    let name = name.trim();
    let length = name.chars().count();

    if (1..=MAX_EVENT_NAME_CHARS).contains(&length) {
        Ok(name.to_string())
    } else {
        Err(EventError::InvalidName)
    }
}

fn validate_event_span(first_day: NaiveDate, last_day: NaiveDate) -> EventResult<()> {
    validate_span(first_day, last_day).map_err(EventError::InvalidSpan)
}

fn map_event_write_error(error: sqlx::Error) -> EventError {
    match error {
        sqlx::Error::Database(ref database_error) if database_error.is_unique_violation() => {
            EventError::DuplicateName
        }
        other => EventError::Database(other),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(value: &str) -> NaiveDate {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("valid fake date")
    }

    #[test]
    fn event_names_are_trimmed() {
        assert_eq!(
            normalize_event_name("  Fake Camp Week \t").unwrap(),
            "Fake Camp Week"
        );
    }

    #[test]
    fn event_names_have_a_one_to_one_hundred_character_limit() {
        assert!(normalize_event_name("").is_err());
        assert!(normalize_event_name("   ").is_err());
        assert!(normalize_event_name("x").is_ok());
        assert!(normalize_event_name(&"x".repeat(MAX_EVENT_NAME_CHARS)).is_ok());
        assert!(normalize_event_name(&"x".repeat(MAX_EVENT_NAME_CHARS + 1)).is_err());
    }

    #[test]
    fn event_name_limits_count_characters_not_utf8_bytes() {
        assert!(normalize_event_name(&"é".repeat(MAX_EVENT_NAME_CHARS)).is_ok());
        assert!(normalize_event_name(&"é".repeat(MAX_EVENT_NAME_CHARS + 1)).is_err());
    }

    #[test]
    fn event_spans_reject_a_first_day_after_the_last_day() {
        let first_day = day("2026-07-04");
        let last_day = day("2026-07-03");

        assert!(matches!(
            validate_event_span(first_day, last_day),
            Err(EventError::InvalidSpan(SpanError {
                first_day: actual_first,
                last_day: actual_last,
            })) if actual_first == first_day && actual_last == last_day
        ));
        assert!(validate_event_span(last_day, first_day).is_ok());
    }

    #[test]
    fn event_list_counts_both_span_boundaries() {
        assert!(LIST_EVENTS_SQL.contains("v.local_date BETWEEN e.first_day AND e.last_day"));
        assert!(LIST_EVENTS_SQL.contains("COUNT(v.id) AS clip_count"));
        assert!(LIST_EVENTS_SQL.contains("ORDER BY e.first_day DESC"));
    }

    #[test]
    fn event_delete_targets_only_the_event_row_by_id() {
        assert_eq!(DELETE_EVENT_SQL, "DELETE FROM events WHERE id = $1");
    }

    fn event(first_day: &str, last_day: &str) -> Event {
        let timestamp = day("2026-01-01").and_hms_opt(0, 0, 0).unwrap();
        Event {
            id: "event-1".to_string(),
            name: "Fake Camp Week".to_string(),
            first_day: day(first_day),
            last_day: day(last_day),
            created_at: timestamp,
            updated_at: timestamp,
        }
    }

    fn day_row(
        date: &str,
        clip_count: i64,
        unreviewed_count: i64,
        best_count: i64,
        thrown_out_count: i64,
        total_duration_ms: i64,
    ) -> EventDayRow {
        EventDayRow {
            local_date: day(date),
            clip_count,
            unreviewed_count,
            best_count,
            thrown_out_count,
            total_duration_ms,
        }
    }

    fn box_row(date: &str, id: &str, name: &str, count: i64) -> EventDayBoxRow {
        EventDayBoxRow {
            local_date: day(date),
            id: id.to_string(),
            name: name.to_string(),
            count,
        }
    }

    #[test]
    fn missing_event_rows_become_not_found_with_the_requested_id() {
        match require_event("missing-id", None) {
            Err(EventError::NotFound(id)) => assert_eq!(id, "missing-id"),
            other => panic!("expected NotFound, got {other:?}"),
        }

        let existing = event("2026-07-01", "2026-07-03");
        let loaded = require_event("event-1", Some(existing)).unwrap();
        assert_eq!(loaded.id, "event-1");
        assert_eq!(loaded.name, "Fake Camp Week");
    }

    #[test]
    fn summary_merges_per_day_rows_and_box_totals_through_bracket_totals() {
        let summary = build_event_summary(
            event("2026-07-01", "2026-07-03"),
            vec![
                day_row("2026-07-01", 2, 1, 0, 0, 20_000),
                day_row("2026-07-02", 3, 1, 1, 1, 30_000),
                // The service SQL already limits the span; the pure bracket
                // rules also keep an out-of-span row out if one reaches them.
                day_row("2026-07-04", 100, 100, 100, 100, 9_000_000),
            ],
            vec![
                box_row("2026-07-01", "box-1", "Sample Lake Trip", 1),
                box_row("2026-07-01", "box-2", "Test Birthday", 1),
                box_row("2026-07-02", "box-1", "Sample Lake Trip", 3),
                box_row("2026-07-04", "box-outside", "Outside", 100),
            ],
        );

        assert_eq!(
            summary,
            EventSummary {
                event: EventSummaryEvent {
                    id: "event-1".to_string(),
                    name: "Fake Camp Week".to_string(),
                    first_day: day("2026-07-01"),
                    last_day: day("2026-07-03"),
                },
                day_count: 3,
                days_with_clips: 2,
                clip_count: 5,
                unreviewed_count: 2,
                best_count: 1,
                thrown_out_count: 1,
                total_duration_ms: 50_000,
                boxes: vec![
                    BoxClipCount {
                        id: "box-1".to_string(),
                        name: "Sample Lake Trip".to_string(),
                        count: 4,
                    },
                    BoxClipCount {
                        id: "box-2".to_string(),
                        name: "Test Birthday".to_string(),
                        count: 1,
                    },
                ],
            }
        );
    }

    #[test]
    fn summary_queries_scope_days_and_keep_thrown_out_clips_out_of_boxes() {
        assert!(EVENT_SUMMARY_DAYS_SQL.contains("local_date >= $1"));
        assert!(EVENT_SUMMARY_DAYS_SQL.contains("local_date <= $2"));
        assert!(EVENT_SUMMARY_DAYS_SQL
            .contains("COUNT(*) FILTER (WHERE discarded_at IS NULL) AS clip_count"));
        assert!(EVENT_SUMMARY_DAYS_SQL
            .contains("COUNT(*) FILTER (WHERE discarded_at IS NOT NULL) AS thrown_out_count"));
        assert!(EVENT_SUMMARY_BOXES_SQL.contains("v.local_date >= $1"));
        assert!(EVENT_SUMMARY_BOXES_SQL.contains("v.local_date <= $2"));
        assert!(EVENT_SUMMARY_BOXES_SQL.contains("v.discarded_at IS NULL"));
        assert!(EVENT_SUMMARY_BOXES_SQL.contains("COUNT(*) AS count"));
    }
}
