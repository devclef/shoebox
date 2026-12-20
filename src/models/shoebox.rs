use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Shoebox {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub created_at: chrono::NaiveDateTime,
    pub updated_at: chrono::NaiveDateTime,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateShoeboxDto {
    pub name: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShoeboxUsage {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub video_count: i64,
}

/// A Box row for `GET /api/shoeboxes` (D4.5). The counts and duration leave
/// out thrown-out clips; `newest_day` is the newest `local_date` or null.
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct ShoeboxListItem {
    pub id: String,
    pub name: String,
    pub description: Option<String>,
    pub created_at: chrono::NaiveDateTime,
    pub updated_at: chrono::NaiveDateTime,
    pub clip_count: i64,
    pub best_count: i64,
    pub total_duration_ms: i64,
    pub newest_day: Option<chrono::NaiveDate>,
}

impl Shoebox {
    pub fn new(name: String, description: Option<String>) -> Self {
        let now = chrono::Utc::now().naive_utc();
        Self {
            id: Uuid::new_v4().to_string(),
            name,
            description,
            created_at: now,
            updated_at: now,
        }
    }
}
