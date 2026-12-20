use serde_json::Value;
use sqlx::{Pool, Postgres};

use crate::error::{AppError, Result};
use crate::models::Settings;

/// The only settings key today (D2.5).
const SHORT_CLIP_SECONDS_KEY: &str = "short_clip_seconds";
/// D2.5 default when the row is missing or its text is not a number 0-60.
pub const DEFAULT_SHORT_CLIP_SECONDS: u32 = 3;
/// R7.1: the setting is a whole number from 0 to 60.
pub const MAX_SHORT_CLIP_SECONDS: u32 = 60;

/// Parse a `short_clip_seconds` value from an API request body (D4.5).
///
/// Only whole numbers 0-60 are valid; anything else is a 400 (R7.5).
#[allow(dead_code)] // Called by the settings routes in the next step.
pub fn parse_short_clip_seconds(value: &Value) -> Result<u32> {
    match value.as_u64() {
        Some(seconds) if seconds <= u64::from(MAX_SHORT_CLIP_SECONDS) => Ok(seconds as u32),
        _ => Err(AppError::BadRequest(format!(
            "short_clip_seconds must be a whole number from 0 to {MAX_SHORT_CLIP_SECONDS}"
        ))),
    }
}

/// Read `short_clip_seconds` from its stored text (D2.5).
///
/// A missing row or text that is not a whole number 0-60 reads as 3.
pub fn short_clip_seconds_from_stored(stored: Option<&str>) -> u32 {
    stored
        .and_then(|text| text.parse::<u32>().ok())
        .filter(|seconds| *seconds <= MAX_SHORT_CLIP_SECONDS)
        .unwrap_or(DEFAULT_SHORT_CLIP_SECONDS)
}

/// Load the settings, defaulting `short_clip_seconds` to 3 when its row is
/// missing or invalid (D2.5).
#[allow(dead_code)] // Called by the settings routes in the next step.
pub async fn get_settings(db: &Pool<Postgres>) -> Result<Settings> {
    let stored = sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = $1")
        .bind(SHORT_CLIP_SECONDS_KEY)
        .fetch_optional(db)
        .await
        .map_err(AppError::Database)?;

    Ok(Settings {
        short_clip_seconds: short_clip_seconds_from_stored(stored.as_deref()),
    })
}

/// Upsert the settings (D2.5). Only `short_clip_seconds` exists today.
#[allow(dead_code)] // Called by the settings routes in the next step.
pub async fn save_settings(db: &Pool<Postgres>, settings: &Settings) -> Result<()> {
    sqlx::query(
        "INSERT INTO settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE
         SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP",
    )
    .bind(SHORT_CLIP_SECONDS_KEY)
    .bind(settings.short_clip_seconds.to_string())
    .execute(db)
    .await
    .map_err(AppError::Database)?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::StatusCode, response::IntoResponse};
    use serde_json::json;

    fn assert_bad_request(result: Result<u32>) {
        match result {
            Err(AppError::BadRequest(message)) => {
                assert!(message.contains("short_clip_seconds"), "{message}");
            }
            other => panic!("expected bad request, got {other:?}"),
        }
    }

    #[test]
    fn parser_accepts_whole_numbers_from_zero_to_sixty() {
        assert_eq!(parse_short_clip_seconds(&json!(0)).unwrap(), 0);
        assert_eq!(parse_short_clip_seconds(&json!(3)).unwrap(), 3);
        assert_eq!(parse_short_clip_seconds(&json!(60)).unwrap(), 60);
    }

    #[test]
    fn parser_rejects_numbers_outside_zero_to_sixty() {
        assert_bad_request(parse_short_clip_seconds(&json!(-1)));
        assert_bad_request(parse_short_clip_seconds(&json!(61)));
    }

    #[test]
    fn parser_rejects_fractional_numbers() {
        assert_bad_request(parse_short_clip_seconds(&json!(2.5)));
    }

    #[test]
    fn parser_rejects_strings_and_other_json_types() {
        assert_bad_request(parse_short_clip_seconds(&json!("3")));
        assert_bad_request(parse_short_clip_seconds(&json!("three")));
        assert_bad_request(parse_short_clip_seconds(&json!(null)));
        assert_bad_request(parse_short_clip_seconds(&json!(true)));
    }

    #[test]
    fn parser_errors_are_http_400() {
        let error = parse_short_clip_seconds(&json!(-1)).unwrap_err();
        assert_eq!(
            error.into_response().status(),
            StatusCode::BAD_REQUEST,
            "a bad short_clip_seconds value must map to 400"
        );
    }

    #[test]
    fn missing_stored_row_reads_as_three() {
        assert_eq!(short_clip_seconds_from_stored(None), 3);
        assert_eq!(short_clip_seconds_from_stored(None), DEFAULT_SHORT_CLIP_SECONDS);
    }

    #[test]
    fn stored_whole_numbers_from_zero_to_sixty_are_used() {
        assert_eq!(short_clip_seconds_from_stored(Some("0")), 0);
        assert_eq!(short_clip_seconds_from_stored(Some("3")), 3);
        assert_eq!(short_clip_seconds_from_stored(Some("60")), 60);
    }

    #[test]
    fn invalid_stored_text_reads_as_three() {
        for stored in ["", "abc", "-1", "2.5", "61", "3 ", " 3", "999999999999999999999"] {
            assert_eq!(
                short_clip_seconds_from_stored(Some(stored)),
                DEFAULT_SHORT_CLIP_SECONDS,
                "stored text {stored:?} must read as the default"
            );
        }
    }
}