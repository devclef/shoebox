use axum::{
    extract::{Path, Query, State},
    routing::{get, put},
    Json, Router,
};
use chrono::{Local, NaiveDate};
use serde::Deserialize;

use crate::error::{AppError, Result};
use crate::models::{DayNote, PutDayEventsRequest, PutDayEventsResponse, PutDayNoteRequest};
use crate::review::strip::StripResponse;
use crate::services::day::{
    get_day as get_day_detail, get_days, get_strip, put_day_events, put_day_note, DayDetail,
    DaysResponse,
};
use crate::services::AppState;

/// D4.2.3: `days` defaults to 14 and must be 1-60.
const DEFAULT_STRIP_DAYS: u32 = 14;
const MIN_STRIP_DAYS: u32 = 1;
const MAX_STRIP_DAYS: u32 = 60;

pub fn router(app_state: AppState) -> Router {
    Router::new()
        .route("/", get(list_days))
        // Static route before the `/{date}` parameter route (D4.2.3).
        .route("/strip", get(strip))
        .route("/{date}", get(day_detail))
        .route("/{date}/events", put(put_events))
        .route("/{date}/note", put(put_note))
        .with_state(app_state)
}

#[derive(Debug, Deserialize)]
struct DaysQuery {
    today: Option<String>,
}

async fn list_days(
    State(state): State<AppState>,
    Query(query): Query<DaysQuery>,
) -> Result<Json<DaysResponse>> {
    let today = resolve_today(query.today.as_deref())?;
    Ok(Json(get_days(&state.db, today).await?))
}

/// D4.2.2: one day's watch flow and end-of-day data. Both the path date and
/// the optional `today` are strict `YYYY-MM-DD` dates.
async fn day_detail(
    State(state): State<AppState>,
    Path(date): Path<String>,
    Query(query): Query<DaysQuery>,
) -> Result<Json<DayDetail>> {
    let date = parse_day(&date)?;
    let today = resolve_today(query.today.as_deref())?;
    Ok(Json(get_day_detail(&state.db, date, today).await?))
}

#[derive(Debug, Deserialize)]
struct StripQuery {
    around: Option<String>,
    days: Option<String>,
}

/// D4.2.3: the AroundThisDay strip. `around` is required and strict; `days`
/// defaults to 14 and must be 1-60.
async fn strip(
    State(state): State<AppState>,
    Query(query): Query<StripQuery>,
) -> Result<Json<StripResponse>> {
    let around = parse_around(query.around.as_deref())?;
    let days = parse_strip_days(query.days.as_deref())?;
    Ok(Json(get_strip(&state.db, around, days).await?))
}

fn parse_around(value: Option<&str>) -> Result<NaiveDate> {
    match value {
        Some(value) => parse_date(value).ok_or_else(invalid_around),
        None => Err(invalid_around()),
    }
}

fn invalid_around() -> AppError {
    AppError::BadRequest("around must be a real date in YYYY-MM-DD format".to_string())
}

fn parse_strip_days(value: Option<&str>) -> Result<u32> {
    let Some(value) = value else {
        return Ok(DEFAULT_STRIP_DAYS);
    };

    match value.parse::<u32>() {
        Ok(days) if (MIN_STRIP_DAYS..=MAX_STRIP_DAYS).contains(&days) => Ok(days),
        _ => Err(AppError::BadRequest(format!(
            "days must be a whole number from {MIN_STRIP_DAYS} to {MAX_STRIP_DAYS}"
        ))),
    }
}

/// D4.2.4: replace the Events a day belongs to. 404 for unknown ids and 409
/// for overlaps; both change nothing.
async fn put_events(
    State(state): State<AppState>,
    Path(date): Path<String>,
    Json(body): Json<PutDayEventsRequest>,
) -> Result<Json<PutDayEventsResponse>> {
    let date = parse_day(&date)?;
    Ok(Json(put_day_events(&state.db, date, &body.event_ids).await?))
}

/// D4.2.5: save or clear the day's note. 400 over 10,000 characters.
async fn put_note(
    State(state): State<AppState>,
    Path(date): Path<String>,
    Json(body): Json<PutDayNoteRequest>,
) -> Result<Json<DayNote>> {
    let date = parse_day(&date)?;
    Ok(Json(put_day_note(&state.db, date, &body.note).await?))
}

/// Resolve the optional `today` query parameter. Without it, Home uses the
/// server's local date (D4.2.1).
fn resolve_today(value: Option<&str>) -> Result<NaiveDate> {
    match value {
        Some(value) => parse_today(value),
        None => Ok(Local::now().date_naive()),
    }
}

/// Parse exactly `YYYY-MM-DD`. `NaiveDate`'s parser alone accepts non-padded
/// month and day values, so the shape is checked before the calendar date.
fn parse_today(value: &str) -> Result<NaiveDate> {
    parse_date(value).ok_or_else(invalid_today)
}

fn parse_day(value: &str) -> Result<NaiveDate> {
    parse_date(value).ok_or_else(invalid_day)
}

fn parse_date(value: &str) -> Option<NaiveDate> {
    let bytes = value.as_bytes();
    let has_exact_shape = bytes.len() == 10
        && bytes[..4].iter().all(u8::is_ascii_digit)
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(u8::is_ascii_digit)
        && bytes[7] == b'-'
        && bytes[8..10].iter().all(u8::is_ascii_digit);

    if !has_exact_shape {
        return None;
    }

    let date = NaiveDate::parse_from_str(value, "%Y-%m-%d").ok()?;
    if date.format("%Y-%m-%d").to_string() != value {
        return None;
    }

    Some(date)
}

fn invalid_today() -> AppError {
    invalid_date("today")
}

fn invalid_day() -> AppError {
    invalid_date("date")
}

fn invalid_date(field: &str) -> AppError {
    AppError::BadRequest(format!(
        "{field} must be a real date in YYYY-MM-DD format"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{to_bytes, Body},
        http::{Method, Request, StatusCode},
        response::IntoResponse,
    };
    use serde_json::{json, Value};
    use tower::ServiceExt;

    use crate::config::{
        Config, DatabaseConfig, MediaConfig, MediaSourcePathsConfig, ServerConfig,
    };
    use crate::review::day::{DaySummary, DaySummaryCounts};
    use crate::review::state::ReviewState;
    use crate::review::strip::{StripDay, StripResponse};
    use crate::services::day::{BoxSummary, DayDetail, OlderPile, DAYS_WINDOW_DAYS};

    fn date(year: i32, month: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(year, month, day).expect("valid fake date")
    }

    fn test_app_state() -> AppState {
        let database_url = "postgres://fake:fake@127.0.0.1:5432/fake";
        let db = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy(database_url)
            .expect("valid fake database URL");

        AppState {
            db,
            config: Config {
                server: ServerConfig {
                    host: "127.0.0.1".to_string(),
                    port: 0,
                },
                database: DatabaseConfig {
                    url: database_url.to_string(),
                    max_connections: 1,
                },
                media: MediaConfig {
                    media_source_paths_config: MediaSourcePathsConfig {
                        sources: None,
                        legacy_string: None,
                    },
                    source_paths: Vec::new(),
                    export_base_path: "./fake-exports".to_string(),
                    thumbnail_path: "./fake-thumbnails".to_string(),
                    max_concurrent_tasks: 1,
                },
            },
            scan_status: Default::default(),
        }
    }

    fn sample_response() -> DaysResponse {
        DaysResponse {
            today: date(2026, 12, 20),
            window_days: DAYS_WINDOW_DAYS,
            new: Vec::new(),
            older: OlderPile {
                day_count: 0,
                clip_count: 0,
                days: Vec::new(),
            },
            boxes: vec![BoxSummary {
                id: "00000000-0000-4000-8000-0000000000b1".to_string(),
                name: "Sample Lake Trip".to_string(),
                clip_count: 0,
            }],
            best_years: vec![2026],
        }
    }

    fn sample_day_detail() -> DayDetail {
        DayDetail {
            day: DaySummary {
                date: date(2026, 12, 20),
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
            },
            note: None,
            clips: Vec::new(),
            short_clips: Vec::new(),
            thrown_out: Vec::new(),
            summary: DaySummaryCounts {
                reviewed: 0,
                boxed: Vec::new(),
                best: 0,
                with_note: 0,
                thrown_out: 0,
                still_unreviewed: 0,
            },
            next_day: None,
            previous_day: None,
        }
    }

    fn sample_strip_response() -> StripResponse {
        StripResponse {
            around: date(2026, 12, 19),
            days: vec![
                StripDay {
                    date: date(2026, 12, 18),
                    clip_count: 0,
                    unreviewed_count: 0,
                    best_count: 0,
                    events: Vec::new(),
                    is_around: false,
                },
                StripDay {
                    date: date(2026, 12, 19),
                    clip_count: 9,
                    unreviewed_count: 7,
                    best_count: 1,
                    events: vec![crate::models::EventRef {
                        id: "00000000-0000-4000-8000-0000000000e1".to_string(),
                        name: "Fake Camp Week".to_string(),
                    }],
                    is_around: true,
                },
            ],
        }
    }

    #[test]
    fn today_accepts_real_yyyy_mm_dd_dates() {
        assert_eq!(parse_today("2026-12-20").unwrap(), date(2026, 12, 20));
        assert_eq!(parse_today("2024-02-29").unwrap(), date(2024, 2, 29));
        assert_eq!(parse_today("1999-01-01").unwrap(), date(1999, 1, 1));
    }

    #[test]
    fn today_rejects_malformed_and_impossible_dates() {
        for value in [
            "2026-2-03",
            "2026-02-3",
            "2026/02/03",
            "2026-02-30",
            "2025-02-29",
            "2026-13-01",
            "2026-00-01",
            "2026-01-00",
            "not-a-date",
            "",
            " 2026-01-01",
            "2026-01-01 ",
            "2026-01-01T00:00:00",
            "20260101",
        ] {
            assert!(
                matches!(parse_today(value), Err(AppError::BadRequest(_))),
                "{value:?} must be rejected as a bad request"
            );
        }
    }

    #[test]
    fn omitted_today_uses_the_server_local_date() {
        let before = Local::now().date_naive();
        let selected = resolve_today(None).unwrap();
        let after = Local::now().date_naive();

        assert!(
            selected == before || selected == after,
            "selected {selected}, local date was {before} then {after}"
        );
    }

    #[tokio::test]
    async fn malformed_today_is_an_http_400_on_the_days_route() {
        let app = axum::Router::new().nest("/api", crate::routes::api_router(test_app_state()));
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/api/days?today=2026-02-30")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let body = to_bytes(response.into_body(), 16 * 1024).await.unwrap();
        let value: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(value["error"]["code"], json!(400));
    }

    #[tokio::test]
    async fn final_days_response_has_the_d421_keys() {
        let response = Json(sample_response()).into_response();

        assert_eq!(response.status(), StatusCode::OK);
        let body = to_bytes(response.into_body(), 16 * 1024).await.unwrap();
        let value: Value = serde_json::from_slice(&body).unwrap();
        let mut keys: Vec<&str> = value
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();

        assert_eq!(
            keys,
            ["best_years", "boxes", "new", "older", "today", "window_days"]
        );
        assert_eq!(value["today"], json!("2026-12-20"));
        assert_eq!(value["window_days"], json!(14));
        assert_eq!(value["new"], json!([]));
        assert_eq!(
            value["older"],
            json!({ "day_count": 0, "clip_count": 0, "days": [] })
        );
        assert_eq!(
            value["boxes"],
            json!([{
                "id": "00000000-0000-4000-8000-0000000000b1",
                "name": "Sample Lake Trip",
                "clip_count": 0
            }])
        );
        assert_eq!(value["best_years"], json!([2026]));
    }

    #[test]
    fn day_path_accepts_real_yyyy_mm_dd_dates() {
        assert_eq!(parse_day("2026-12-20").unwrap(), date(2026, 12, 20));
        assert_eq!(parse_day("2024-02-29").unwrap(), date(2024, 2, 29));
        assert_eq!(parse_day("1999-01-01").unwrap(), date(1999, 1, 1));
    }

    #[test]
    fn day_path_rejects_malformed_and_impossible_dates() {
        for value in [
            "2026-2-03",
            "2026-02-3",
            "2026/02/03",
            "2026-02-30",
            "2025-02-29",
            "2026-13-01",
            "2026-00-01",
            "2026-01-00",
            "not-a-date",
            "",
            " 2026-01-01",
            "2026-01-01 ",
            "2026-01-01T00:00:00",
            "20260101",
        ] {
            assert!(
                matches!(parse_day(value), Err(AppError::BadRequest(_))),
                "{value:?} must be rejected as a bad request"
            );
        }
    }

    #[tokio::test]
    async fn malformed_and_impossible_day_paths_are_http_400_on_the_day_route() {
        for path_date in ["2026-2-03", "2026-02-30"] {
            let app =
                axum::Router::new().nest("/api", crate::routes::api_router(test_app_state()));
            let response = app
                .oneshot(
                    Request::builder()
                        .uri(format!("/api/days/{path_date}"))
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();

            assert_eq!(
                response.status(),
                StatusCode::BAD_REQUEST,
                "{path_date:?} must be rejected"
            );
            let body = to_bytes(response.into_body(), 16 * 1024).await.unwrap();
            let value: Value = serde_json::from_slice(&body).unwrap();
            assert_eq!(value["error"]["code"], json!(400));
            assert!(
                value["error"]["message"]
                    .as_str()
                    .unwrap()
                    .contains("date"),
                "the error must name the path date"
            );
        }
    }

    #[tokio::test]
    async fn day_date_route_is_registered_with_get() {
        let app = axum::Router::new().nest("/api", crate::routes::api_router(test_app_state()));
        let response = app
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/days/2026-12-20")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        // The date route has GET only. POST reaches its method router without
        // touching the database, so 405 proves `/{date}` is registered.
        assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
    }

    #[tokio::test]
    async fn malformed_today_is_an_http_400_on_the_day_route() {
        let app = axum::Router::new().nest("/api", crate::routes::api_router(test_app_state()));
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/api/days/2026-12-20?today=2026-02-30")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let body = to_bytes(response.into_body(), 16 * 1024).await.unwrap();
        let value: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(value["error"]["code"], json!(400));
    }

    #[tokio::test]
    async fn final_day_detail_has_the_d422_keys_and_serializes_as_200() {
        let response = Json(sample_day_detail()).into_response();

        assert_eq!(response.status(), StatusCode::OK);
        let body = to_bytes(response.into_body(), 16 * 1024).await.unwrap();
        let value: Value = serde_json::from_slice(&body).unwrap();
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
        assert_eq!(value["day"]["date"], json!("2026-12-20"));
        assert_eq!(value["day"]["review_state"], json!("not_started"));
        assert_eq!(value["note"], serde_json::Value::Null);
        assert_eq!(value["clips"], json!([]));
        assert_eq!(value["short_clips"], json!([]));
        assert_eq!(value["thrown_out"], json!([]));
        assert_eq!(value["next_day"], serde_json::Value::Null);
        assert_eq!(value["previous_day"], serde_json::Value::Null);
        assert_eq!(
            value["summary"],
            json!({
                "reviewed": 0,
                "boxed": [],
                "best": 0,
                "with_note": 0,
                "thrown_out": 0,
                "still_unreviewed": 0
            })
        );
    }

    #[test]
    fn strip_around_accepts_real_yyyy_mm_dd_dates() {
        assert_eq!(
            parse_around(Some("2026-12-19")).unwrap(),
            date(2026, 12, 19)
        );
        assert_eq!(
            parse_around(Some("2024-02-29")).unwrap(),
            date(2024, 2, 29)
        );
    }

    #[test]
    fn strip_around_is_required_and_strict() {
        for value in [
            None,
            Some("2026-2-03"),
            Some("2026-02-3"),
            Some("2026/02/03"),
            Some("2026-02-30"),
            Some("2025-02-29"),
            Some("2026-13-01"),
            Some("2026-00-01"),
            Some("2026-01-00"),
            Some("not-a-date"),
            Some(""),
            Some(" 2026-01-01"),
            Some("2026-01-01 "),
            Some("2026-01-01T00:00:00"),
            Some("20260101"),
        ] {
            assert!(
                matches!(parse_around(value), Err(AppError::BadRequest(_))),
                "{value:?} must be rejected as a bad request"
            );
        }
    }

    #[test]
    fn strip_days_defaults_to_fourteen() {
        assert_eq!(parse_strip_days(None).unwrap(), DEFAULT_STRIP_DAYS);
        assert_eq!(DEFAULT_STRIP_DAYS, 14);
    }

    #[test]
    fn strip_days_accepts_the_full_1_to_60_range() {
        for (value, expected) in [("1", 1), ("14", 14), ("60", 60)] {
            assert_eq!(parse_strip_days(Some(value)).unwrap(), expected);
        }
    }

    #[test]
    fn strip_days_rejects_values_outside_1_to_60() {
        for value in ["0", "61", "1000", "-1", "2.5", "abc", "", " 14"] {
            assert!(
                matches!(parse_strip_days(Some(value)), Err(AppError::BadRequest(_))),
                "{value:?} must be rejected as a bad request"
            );
        }
    }

    #[tokio::test]
    async fn strip_route_is_registered_before_the_day_date_route() {
        let app = axum::Router::new().nest("/api", crate::routes::api_router(test_app_state()));
        let response = app
            .oneshot(
                Request::builder()
                    .uri("/api/days/strip")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let body = to_bytes(response.into_body(), 16 * 1024).await.unwrap();
        let value: Value = serde_json::from_slice(&body).unwrap();
        let message = value["error"]["message"].as_str().unwrap();
        assert!(
            message.contains("around"),
            "the static /strip route must answer, not /{{date}}: {message}"
        );
    }

    #[tokio::test]
    async fn strip_rejects_bad_around_and_days_without_a_database() {
        let app = axum::Router::new().nest("/api", crate::routes::api_router(test_app_state()));

        for uri in [
            "/api/days/strip?around=2026-02-30",
            "/api/days/strip?around=2026-12-19&days=0",
            "/api/days/strip?around=2026-12-19&days=61",
            "/api/days/strip?around=2026-12-19&days=abc",
        ] {
            let response = app
                .clone()
                .oneshot(
                    Request::builder()
                        .uri(uri)
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();

            assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{uri}");
            let body = to_bytes(response.into_body(), 16 * 1024).await.unwrap();
            let value: Value = serde_json::from_slice(&body).unwrap();
            assert_eq!(value["error"]["code"], json!(400), "{uri}");
        }
    }

    #[tokio::test]
    async fn put_routes_reject_a_bad_date_with_400_before_the_database() {
        for (suffix, body) in [
            ("events", r#"{"event_ids":[]}"#),
            ("note", r#"{"note":"x"}"#),
        ] {
            let app =
                axum::Router::new().nest("/api", crate::routes::api_router(test_app_state()));
            let response = app
                .oneshot(
                    Request::builder()
                        .method(Method::PUT)
                        .uri(format!("/api/days/2026-02-30/{suffix}"))
                        .header("content-type", "application/json")
                        .body(Body::from(body))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{suffix}");
        }
    }

    #[tokio::test]
    async fn put_routes_are_registered_with_put_only() {
        for suffix in ["events", "note"] {
            let app =
                axum::Router::new().nest("/api", crate::routes::api_router(test_app_state()));
            let response = app
                .oneshot(
                    Request::builder()
                        .method(Method::GET)
                        .uri(format!("/api/days/2026-12-20/{suffix}"))
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED, "{suffix}");
        }
    }

    #[tokio::test]
    async fn final_strip_response_has_the_d423_shape() {
        let response = Json(sample_strip_response()).into_response();

        assert_eq!(response.status(), StatusCode::OK);
        let body = to_bytes(response.into_body(), 16 * 1024).await.unwrap();
        let value: Value = serde_json::from_slice(&body).unwrap();
        let mut keys: Vec<&str> = value
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();

        assert_eq!(keys, ["around", "days"]);
        assert_eq!(value["around"], json!("2026-12-19"));
        assert_eq!(
            value["days"][0],
            json!({
                "date": "2026-12-18",
                "clip_count": 0,
                "unreviewed_count": 0,
                "best_count": 0,
                "events": [],
                "is_around": false
            })
        );
        assert_eq!(
            value["days"][1],
            json!({
                "date": "2026-12-19",
                "clip_count": 9,
                "unreviewed_count": 7,
                "best_count": 1,
                "events": [{
                    "id": "00000000-0000-4000-8000-0000000000e1",
                    "name": "Fake Camp Week"
                }],
                "is_around": true
            })
        );
    }
}
