use chrono::{NaiveDate, Utc};
use sqlx::{FromRow, Pool, Postgres};
use thiserror::Error;
use tracing::info;
use uuid::Uuid;

use crate::error::{AppError, Result};
use crate::models::Event;
use crate::review::events::{validate_span, SpanError};

const MAX_EVENT_NAME_CHARS: usize = 100;

const LIST_EVENTS_SQL: &str = "SELECT e.id, e.name, e.first_day, e.last_day, COUNT(v.id) AS clip_count
     FROM events e
     LEFT JOIN videos v ON v.local_date BETWEEN e.first_day AND e.last_day
     GROUP BY e.id, e.name, e.first_day, e.last_day
     ORDER BY e.first_day DESC, e.name ASC";
const CREATE_EVENT_SQL: &str = "INSERT INTO events (id, name, first_day, last_day, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, name, first_day, last_day, created_at, updated_at";
const UPDATE_EVENT_SQL: &str = "UPDATE events
     SET name = $1, first_day = $2, last_day = $3, updated_at = $4::timestamp
     WHERE id = $5
     RETURNING id, name, first_day, last_day, created_at, updated_at";
const DELETE_EVENT_SQL: &str = "DELETE FROM events WHERE id = $1";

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

    /// Create an Event with a generated UUID and matching timestamps.
    #[allow(dead_code)] // Called by the Event routes in the next step.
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

    // The legacy string routes still call these names until the route step
    // replaces them. They now read and write only the events table.
    pub async fn get_all_events(&self) -> Result<Vec<String>> {
        let events = self.list_events().await.map_err(event_error_to_app)?;
        Ok(events.into_iter().map(|event| event.name).collect())
    }

    pub async fn get_event_usage(&self) -> Result<Vec<EventUsage>> {
        let events = self.list_events().await.map_err(event_error_to_app)?;
        Ok(events
            .into_iter()
            .map(|event| EventUsage {
                name: event.name,
                video_count: event.clip_count,
            })
            .collect())
    }

    pub async fn update_event(&self, old_event: &str, new_event: &str) -> Result<usize> {
        let Some(event) = self
            .find_event_by_name(old_event)
            .await
            .map_err(event_error_to_app)?
        else {
            return Ok(0);
        };

        self.update_event_by_id(
            &event.id,
            EventInput {
                name: new_event.to_string(),
                first_day: event.first_day,
                last_day: event.last_day,
            },
        )
        .await
        .map_err(event_error_to_app)?;

        Ok(1)
    }

    pub async fn delete_event(&self, event_name: &str) -> Result<usize> {
        let Some(event) = self
            .find_event_by_name(event_name)
            .await
            .map_err(event_error_to_app)?
        else {
            return Ok(0);
        };

        self.delete_event_by_id(&event.id)
            .await
            .map_err(event_error_to_app)?;

        Ok(1)
    }

    async fn find_event_by_name(&self, name: &str) -> EventResult<Option<Event>> {
        sqlx::query_as::<_, Event>(
            "SELECT id, name, first_day, last_day, created_at, updated_at
             FROM events WHERE name = $1",
        )
        .bind(name)
        .fetch_optional(&self.db)
        .await
        .map_err(EventError::Database)
    }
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

fn event_error_to_app(error: EventError) -> AppError {
    match error {
        EventError::InvalidName => {
            AppError::BadRequest("Event name must be 1-100 characters after trimming".to_string())
        }
        EventError::InvalidSpan(error) => AppError::BadRequest(error.to_string()),
        EventError::DuplicateName => {
            AppError::BadRequest("An event with this name already exists".to_string())
        }
        EventError::NotFound(id) => AppError::NotFound(format!("Event not found: {id}")),
        EventError::Database(error) => AppError::Database(error),
    }
}

// Legacy response shape used by the old usage route.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct EventUsage {
    pub name: String,
    pub video_count: i64,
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
}
