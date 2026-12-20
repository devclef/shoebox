use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{delete, get, post, put},
    Json, Router,
};
use serde::Serialize;

use crate::models::Event;
use crate::services::{AppState, EventError, EventInput, EventListItem, EventService};

type EventRouteResult<T> = std::result::Result<T, EventRouteError>;

pub fn router(app_state: AppState) -> Router {
    Router::new()
        .route("/", get(list_events))
        .route("/", post(create_event))
        .route("/{id}", put(update_event))
        .route("/{id}", delete(delete_event))
        .with_state(app_state)
}

/// The D4.4 response shapes and their success status codes.
enum EventResponse {
    List(Vec<EventListItem>),
    Event(Event),
    Created(Event),
    NoContent,
}

impl IntoResponse for EventResponse {
    fn into_response(self) -> Response {
        match self {
            Self::List(events) => Json(events).into_response(),
            Self::Event(event) => Json(event).into_response(),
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
    use crate::review::events::SpanError;
    use chrono::NaiveDate;

    fn day(value: &str) -> NaiveDate {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("valid fake date")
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
            EventResponse::Created(event).into_response().status(),
            StatusCode::CREATED
        );
        assert_eq!(
            EventResponse::NoContent.into_response().status(),
            StatusCode::NO_CONTENT
        );
    }
}
