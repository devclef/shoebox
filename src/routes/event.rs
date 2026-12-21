use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{delete, get, post, put},
    Json, Router,
};
use serde::Serialize;

use crate::models::Event;
use crate::services::{
    AppState, EventError, EventInput, EventListItem, EventService, EventSummary,
};

type EventRouteResult<T> = std::result::Result<T, EventRouteError>;

pub fn router(app_state: AppState) -> Router {
    Router::new()
        .route("/", get(list_events))
        .route("/", post(create_event))
        .route("/{id}/summary", get(event_summary))
        .route("/{id}", put(update_event))
        .route("/{id}", delete(delete_event))
        .with_state(app_state)
}

/// The D4.4 response shapes and their success status codes.
enum EventResponse {
    List(Vec<EventListItem>),
    Event(Event),
    Summary(EventSummary),
    Created(Event),
    NoContent,
}

impl IntoResponse for EventResponse {
    fn into_response(self) -> Response {
        match self {
            Self::List(events) => Json(events).into_response(),
            Self::Event(event) => Json(event).into_response(),
            Self::Summary(summary) => Json(summary).into_response(),
            Self::Created(event) => (StatusCode::CREATED, Json(event)).into_response(),
            Self::NoContent => StatusCode::NO_CONTENT.into_response(),
        }
    }
}

/// Route-local error mapping so the shared error type stays unchanged.
#[derive(Debug)]
struct EventRouteError {
    status: StatusCode,
    message: String,
}

#[derive(Debug, Serialize)]
struct ErrorResponse {
    error: ErrorDetail,
}

#[derive(Debug, Serialize)]
struct ErrorDetail {
    message: String,
    code: u16,
}

impl From<EventError> for EventRouteError {
    fn from(error: EventError) -> Self {
        let (status, message) = match error {
            EventError::InvalidName => (
                StatusCode::BAD_REQUEST,
                "Event name must be 1-100 characters after trimming".to_string(),
            ),
            EventError::InvalidSpan(error) => (StatusCode::BAD_REQUEST, error.to_string()),
            EventError::DuplicateName => (
                StatusCode::CONFLICT,
                "An event with this name already exists".to_string(),
            ),
            EventError::NotFound(id) => (StatusCode::NOT_FOUND, format!("Event not found: {id}")),
            EventError::Database(error) => (
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Database error: {error}"),
            ),
        };

        Self { status, message }
    }
}

impl IntoResponse for EventRouteError {
    fn into_response(self) -> Response {
        tracing::error!("Event route error: {}", self.message);

        let body = ErrorResponse {
            error: ErrorDetail {
                message: self.message,
                code: self.status.as_u16(),
            },
        };

        (self.status, Json(body)).into_response()
    }
}

async fn list_events(State(state): State<AppState>) -> EventRouteResult<EventResponse> {
    let event_service = EventService::new(state.db.clone());
    let events = event_service.list_events().await?;
    Ok(EventResponse::List(events))
}

async fn event_summary(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> EventRouteResult<EventResponse> {
    let event_service = EventService::new(state.db.clone());
    let summary = event_service.event_summary(&id).await?;
    Ok(EventResponse::Summary(summary))
}

async fn create_event(
    State(state): State<AppState>,
    Json(input): Json<EventInput>,
) -> EventRouteResult<EventResponse> {
    let event_service = EventService::new(state.db.clone());
    let event = event_service.create_event(input).await?;
    Ok(EventResponse::Created(event))
}

async fn update_event(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(input): Json<EventInput>,
) -> EventRouteResult<EventResponse> {
    let event_service = EventService::new(state.db.clone());
    let event = event_service.update_event_by_id(&id, input).await?;
    Ok(EventResponse::Event(event))
}

async fn delete_event(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> EventRouteResult<EventResponse> {
    let event_service = EventService::new(state.db.clone());
    event_service.delete_event_by_id(&id).await?;
    Ok(EventResponse::NoContent)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::{to_bytes, Body},
        http::{Method, Request, StatusCode},
        response::IntoResponse,
    };
    use chrono::NaiveDate;
    use serde_json::{json, Value};
    use tower::ServiceExt;

    use crate::config::{
        Config, DatabaseConfig, MediaConfig, MediaSourcePathsConfig, ServerConfig,
    };
    use crate::review::day::BoxClipCount;
    use crate::review::events::SpanError;
    use crate::services::EventSummaryEvent;

    fn day(value: &str) -> NaiveDate {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("valid fake date")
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

    fn sample_summary() -> EventSummary {
        EventSummary {
            event: EventSummaryEvent {
                id: "event-1".to_string(),
                name: "Fake Camp Week".to_string(),
                first_day: day("2026-07-01"),
                last_day: day("2026-07-03"),
            },
            day_count: 3,
            days_with_clips: 2,
            clip_count: 14,
            unreviewed_count: 3,
            best_count: 2,
            thrown_out_count: 1,
            total_duration_ms: 301_000,
            boxes: vec![BoxClipCount {
                id: "box-1".to_string(),
                name: "Sample Lake Trip".to_string(),
                count: 9,
            }],
        }
    }

    #[test]
    fn route_errors_use_the_d44_status_codes() {
        let cases = [
            (EventError::InvalidName, StatusCode::BAD_REQUEST),
            (
                EventError::InvalidSpan(SpanError {
                    first_day: day("2026-07-04"),
                    last_day: day("2026-07-03"),
                }),
                StatusCode::BAD_REQUEST,
            ),
            (EventError::DuplicateName, StatusCode::CONFLICT),
            (
                EventError::NotFound("fake-id".to_string()),
                StatusCode::NOT_FOUND,
            ),
            (
                EventError::Database(sqlx::Error::RowNotFound),
                StatusCode::INTERNAL_SERVER_ERROR,
            ),
        ];

        for (error, expected_status) in cases {
            let route_error = EventRouteError::from(error);
            assert_eq!(route_error.status, expected_status);
            assert_eq!(
                serde_json::to_value(ErrorResponse {
                    error: ErrorDetail {
                        message: route_error.message,
                        code: route_error.status.as_u16(),
                    },
                })
                .unwrap()["error"]["code"],
                expected_status.as_u16()
            );
        }
    }

    #[test]
    fn success_responses_use_the_d44_status_codes() {
        let timestamp = day("2026-01-01").and_hms_opt(0, 0, 0).unwrap();
        let event = Event {
            id: "event-1".to_string(),
            name: "Fake Camp Week".to_string(),
            first_day: day("2026-07-01"),
            last_day: day("2026-07-03"),
            created_at: timestamp,
            updated_at: timestamp,
        };

        assert_eq!(
            EventResponse::List(Vec::new()).into_response().status(),
            StatusCode::OK
        );
        assert_eq!(
            EventResponse::Event(event.clone()).into_response().status(),
            StatusCode::OK
        );
        assert_eq!(
            EventResponse::Summary(sample_summary())
                .into_response()
                .status(),
            StatusCode::OK
        );
        assert_eq!(
            EventResponse::Created(event).into_response().status(),
            StatusCode::CREATED
        );
        assert_eq!(
            EventResponse::NoContent.into_response().status(),
            StatusCode::NO_CONTENT
        );
    }

    #[tokio::test]
    async fn summary_route_is_registered_with_get() {
        let app = axum::Router::new().nest("/api", crate::routes::api_router(test_app_state()));
        let response = app
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/events/event-1/summary")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        // The summary path has GET only. POST reaches its method router
        // without touching the database, so 405 proves it is registered.
        assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
    }

    #[tokio::test]
    async fn final_summary_response_has_the_exact_d44_json_shape() {
        let response = EventResponse::Summary(sample_summary()).into_response();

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
                "best_count",
                "boxes",
                "clip_count",
                "day_count",
                "days_with_clips",
                "event",
                "thrown_out_count",
                "total_duration_ms",
                "unreviewed_count",
            ]
        );
        assert_eq!(
            value,
            json!({
                "event": {
                    "id": "event-1",
                    "name": "Fake Camp Week",
                    "first_day": "2026-07-01",
                    "last_day": "2026-07-03"
                },
                "day_count": 3,
                "days_with_clips": 2,
                "clip_count": 14,
                "unreviewed_count": 3,
                "best_count": 2,
                "thrown_out_count": 1,
                "total_duration_ms": 301000,
                "boxes": [{
                    "id": "box-1",
                    "name": "Sample Lake Trip",
                    "count": 9
                }]
            })
        );
    }

    #[tokio::test]
    async fn unknown_event_summary_is_http_404() {
        let response =
            EventRouteError::from(EventError::NotFound("missing-id".to_string())).into_response();

        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        let body = to_bytes(response.into_body(), 16 * 1024).await.unwrap();
        let value: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(
            value,
            json!({
                "error": {
                    "message": "Event not found: missing-id",
                    "code": 404
                }
            })
        );
    }
}
