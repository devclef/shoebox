use axum::{
    extract::{Path, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{delete, get, post, put},
    Json, Router,
};
use serde::Serialize;

use crate::error::Result;
use crate::models::{CreateShoeboxDto, Shoebox, ShoeboxListItem};
use crate::services::{AppState, ShoeboxError, ShoeboxService};

type ShoeboxRouteResult<T> = std::result::Result<T, ShoeboxRouteError>;

/// Route-local error mapping so the shared error type stays unchanged.
#[derive(Debug)]
struct ShoeboxRouteError {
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

impl From<ShoeboxError> for ShoeboxRouteError {
    fn from(error: ShoeboxError) -> Self {
        let (status, message) = match error {
            ShoeboxError::InvalidName => (
                StatusCode::BAD_REQUEST,
                "Shoebox name must be 1-100 characters after trimming".to_string(),
            ),
            ShoeboxError::DuplicateName => (
                StatusCode::CONFLICT,
                "A shoebox with this name already exists".to_string(),
            ),
            ShoeboxError::NotFound(id) => {
                (StatusCode::NOT_FOUND, format!("Shoebox not found: {id}"))
            }
            ShoeboxError::Database(error) => (
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Database error: {error}"),
            ),
        };

        Self { status, message }
    }
}

impl IntoResponse for ShoeboxRouteError {
    fn into_response(self) -> Response {
        tracing::error!("Shoebox route error: {}", self.message);

        let body = ErrorResponse {
            error: ErrorDetail {
                message: self.message,
                code: self.status.as_u16(),
            },
        };

        (self.status, Json(body)).into_response()
    }
}

pub fn router(app_state: AppState) -> Router {
    Router::new()
        .route("/", get(list_shoeboxes))
        .route("/", post(create_shoebox))
        .route("/usage", get(get_shoebox_usage))
        .route("/cleanup", post(cleanup_unused_shoeboxes))
        .route("/{id}", get(get_shoebox))
        .route("/{id}", put(update_shoebox))
        .route("/{id}", delete(delete_shoebox))
        .route("/{id}/videos", get(get_videos_in_shoebox))
        .route("/{id}/videos/{video_id}", put(add_video_to_shoebox))
        .route("/{id}/videos/{video_id}", delete(remove_video_from_shoebox))
        .with_state(app_state)
}

async fn list_shoeboxes(State(state): State<AppState>) -> Result<Json<Vec<ShoeboxListItem>>> {
    let shoebox_service = ShoeboxService::new(state.db.clone());
    let shoeboxes = shoebox_service.find_all().await?;
    Ok(Json(shoeboxes))
}

async fn get_shoebox(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Shoebox>> {
    let shoebox_service = ShoeboxService::new(state.db.clone());
    let shoebox = shoebox_service.find_by_id(&id).await?;
    Ok(Json(shoebox))
}

async fn create_shoebox(
    State(state): State<AppState>,
    Json(create_dto): Json<CreateShoeboxDto>,
) -> ShoeboxRouteResult<Json<Shoebox>> {
    let shoebox_service = ShoeboxService::new(state.db.clone());
    let shoebox = shoebox_service.create(create_dto).await?;
    Ok(Json(shoebox))
}

#[derive(serde::Deserialize)]
struct UpdateShoeboxDto {
    name: String,
    description: Option<String>,
}

async fn update_shoebox(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(update_dto): Json<UpdateShoeboxDto>,
) -> ShoeboxRouteResult<Json<Shoebox>> {
    let shoebox_service = ShoeboxService::new(state.db.clone());
    let shoebox = shoebox_service
        .update(&id, &update_dto.name, update_dto.description.as_deref())
        .await?;
    Ok(Json(shoebox))
}

async fn delete_shoebox(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<()>> {
    let shoebox_service = ShoeboxService::new(state.db.clone());
    shoebox_service.delete(&id).await?;
    Ok(Json(()))
}

async fn get_shoebox_usage(
    State(state): State<AppState>,
) -> Result<Json<Vec<crate::models::ShoeboxUsage>>> {
    let shoebox_service = ShoeboxService::new(state.db.clone());
    let usage = shoebox_service.get_usage().await?;
    Ok(Json(usage))
}

#[derive(serde::Serialize)]
struct CleanupResponse {
    count: usize,
}

async fn cleanup_unused_shoeboxes(State(state): State<AppState>) -> Result<Json<CleanupResponse>> {
    let shoebox_service = ShoeboxService::new(state.db.clone());
    let count = shoebox_service.cleanup_unused().await?;
    Ok(Json(CleanupResponse { count }))
}

async fn get_videos_in_shoebox(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Vec<String>>> {
    let shoebox_service = ShoeboxService::new(state.db.clone());
    let video_ids = shoebox_service.get_videos_in_shoebox(&id).await?;
    Ok(Json(video_ids))
}

async fn add_video_to_shoebox(
    State(state): State<AppState>,
    Path((id, video_id)): Path<(String, String)>,
) -> Result<Json<()>> {
    let shoebox_service = ShoeboxService::new(state.db.clone());
    shoebox_service.add_video_to_shoebox(&video_id, &id).await?;
    Ok(Json(()))
}

async fn remove_video_from_shoebox(
    State(state): State<AppState>,
    Path((id, video_id)): Path<(String, String)>,
) -> Result<Json<()>> {
    let shoebox_service = ShoeboxService::new(state.db.clone());
    shoebox_service.remove_video_from_shoebox(&video_id, &id).await?;
    Ok(Json(()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use serde_json::{json, Value};

    async fn error_response(error: ShoeboxError) -> (StatusCode, Value) {
        let response = ShoeboxRouteError::from(error).into_response();
        let status = response.status();
        let body = to_bytes(response.into_body(), 1024).await.unwrap();
        let body = serde_json::from_slice(&body).unwrap();
        (status, body)
    }

    #[tokio::test]
    async fn invalid_name_maps_to_http_400() {
        let (status, body) = error_response(ShoeboxError::InvalidName).await;

        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert_eq!(
            body,
            json!({
                "error": {
                    "message": "Shoebox name must be 1-100 characters after trimming",
                    "code": 400
                }
            })
        );
    }

    #[tokio::test]
    async fn duplicate_name_maps_to_http_409() {
        let (status, body) = error_response(ShoeboxError::DuplicateName).await;

        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(
            body,
            json!({
                "error": {
                    "message": "A shoebox with this name already exists",
                    "code": 409
                }
            })
        );
    }
}
