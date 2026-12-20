use axum::{
    extract::State,
    routing::{get, put},
    Json, Router,
};
use serde_json::Value;

use crate::error::{AppError, Result};
use crate::models::Settings;
use crate::services::settings::{get_settings, parse_short_clip_seconds, save_settings};
use crate::services::AppState;

/// The request/response field name (D4.5).
const SHORT_CLIP_SECONDS_FIELD: &str = "short_clip_seconds";

pub fn router(app_state: AppState) -> Router {
    Router::new()
        .route("/", get(read_settings))
        .route("/", put(update_settings))
        .with_state(app_state)
}

/// Map a `{ "short_clip_seconds": n }` request body to settings (D4.5).
///
/// The value is checked by `parse_short_clip_seconds`, so anything that is
/// not a whole number 0-60, including a missing field, is a 400 (R7.5).
fn settings_from_body(body: &Value) -> Result<Settings> {
    let value = body
        .get(SHORT_CLIP_SECONDS_FIELD)
        .ok_or_else(|| AppError::BadRequest(format!("{SHORT_CLIP_SECONDS_FIELD} is required")))?;

    Ok(Settings {
        short_clip_seconds: parse_short_clip_seconds(value)?,
    })
}

async fn read_settings(State(state): State<AppState>) -> Result<Json<Settings>> {
    Ok(Json(get_settings(&state.db).await?))
}

async fn update_settings(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Settings>> {
    let settings = settings_from_body(&body)?;
    save_settings(&state.db, &settings).await?;
    Ok(Json(settings))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::StatusCode, response::IntoResponse};
    use serde_json::json;

    fn bad_request_message(result: Result<Settings>) -> String {
        match result {
            Err(AppError::BadRequest(message)) => message,
            other => panic!("expected bad request, got {other:?}"),
        }
    }

    #[test]
    fn body_with_a_whole_number_maps_to_settings() {
        for seconds in [0, 3, 60] {
            let settings = settings_from_body(&json!({ "short_clip_seconds": seconds })).unwrap();
            assert_eq!(settings.short_clip_seconds, seconds);
        }
    }

    #[test]
    fn body_with_invalid_values_is_a_bad_request() {
        for body in [
            json!({}),
            json!({ "short_clip_seconds": null }),
            json!({ "short_clip_seconds": "3" }),
            json!({ "short_clip_seconds": -1 }),
            json!({ "short_clip_seconds": 61 }),
            json!({ "short_clip_seconds": 2.5 }),
            json!(3),
        ] {
            let message = bad_request_message(settings_from_body(&body));
            assert!(
                message.contains(SHORT_CLIP_SECONDS_FIELD),
                "message for {body} must name the field: {message}"
            );
        }
    }

    #[test]
    fn invalid_body_maps_to_http_400() {
        let error = settings_from_body(&json!({})).unwrap_err();
        assert_eq!(error.into_response().status(), StatusCode::BAD_REQUEST);
    }

    #[test]
    fn settings_serialize_in_the_api_shape() {
        let settings = settings_from_body(&json!({ "short_clip_seconds": 3 })).unwrap();
        assert_eq!(
            serde_json::to_value(settings).unwrap(),
            json!({ "short_clip_seconds": 3 })
        );
    }
}
