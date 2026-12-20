use chrono::{DateTime, NaiveDate, NaiveDateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

/// A named span of days. Clips belong to an Event when their `local_date`
/// falls between `first_day` and `last_day` (D2.3).
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Event {
    pub id: String,
    pub name: String,
    pub first_day: NaiveDate,
    pub last_day: NaiveDate,
    pub created_at: NaiveDateTime,
    pub updated_at: NaiveDateTime,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct EventRef {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct BoxRef {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct DayNote {
    pub local_date: NaiveDate,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    pub short_clip_seconds: u32,
}

/// The API clip shape (D4.1). Every route that returns clips uses it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Clip {
    pub id: String,
    pub file_name: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub created_date: Option<String>,
    pub duration: Option<i64>,
    pub thumbnail_path: Option<String>,
    pub original_file_path: Option<String>,
    pub rating: Option<i32>,
    pub local_date: NaiveDate,
    pub time_of_day: Option<String>,
    pub is_best: bool,
    pub reviewed_at: Option<DateTime<Utc>>,
    pub discarded_at: Option<DateTime<Utc>>,
    pub hidden_override: bool,
    pub is_short: bool,
    pub boxes: Vec<BoxRef>,
    pub events: Vec<EventRef>,
}
