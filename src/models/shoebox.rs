use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

pub const MAX_SHOEBOX_NAME_CHARS: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ShoeboxNameError;

impl std::fmt::Display for ShoeboxNameError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("Shoebox name must be 1-100 characters after trimming")
    }
}

impl std::error::Error for ShoeboxNameError {}

/// Trim a Box name and enforce the 1-100 character limit (R1.1).
pub fn validate_shoebox_name(name: &str) -> Result<String, ShoeboxNameError> {
    let name = name.trim();

    if (1..=MAX_SHOEBOX_NAME_CHARS).contains(&name.chars().count()) {
        Ok(name.to_string())
    } else {
        Err(ShoeboxNameError)
    }
}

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

#[cfg(test)]
mod tests {
    use super::{validate_shoebox_name, ShoeboxNameError, MAX_SHOEBOX_NAME_CHARS};

    #[test]
    fn rejects_a_name_with_zero_characters_after_trimming() {
        assert_eq!(validate_shoebox_name(""), Err(ShoeboxNameError));
        assert_eq!(validate_shoebox_name("  \n\t "), Err(ShoeboxNameError));
    }

    #[test]
    fn accepts_a_name_with_one_character() {
        assert_eq!(validate_shoebox_name("A").as_deref(), Ok("A"));
    }

    #[test]
    fn accepts_a_name_with_one_hundred_characters() {
        let name = "a".repeat(MAX_SHOEBOX_NAME_CHARS);
        assert_eq!(validate_shoebox_name(&name).as_deref(), Ok(name.as_str()));
    }

    #[test]
    fn rejects_a_name_with_one_hundred_one_characters() {
        let name = "a".repeat(MAX_SHOEBOX_NAME_CHARS + 1);
        assert_eq!(validate_shoebox_name(&name), Err(ShoeboxNameError));
    }

    #[test]
    fn trims_surrounding_whitespace() {
        assert_eq!(
            validate_shoebox_name("  Family Videos \n").as_deref(),
            Ok("Family Videos")
        );
    }
}
