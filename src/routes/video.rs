use axum::{
    extract::{Path, Query, State},
    routing::{get, post, put, delete},
    Json, Router, response::{Response}, http::{header, StatusCode, HeaderMap},
    body::Body,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use std::path::PathBuf;
use tokio::fs::File;
use tokio_util::io::ReaderStream;
use std::io::{SeekFrom, Seek};
use std::fs;
use std::io::Read;

use crate::error::{Result, AppError};
use crate::models::{
    parse_video_filters, BulkUpdateVideoDto, Clip, CreateVideoDto, UpdateVideoDto,
    VideoFilterError, VideoFilterQuery, VideoSearchParams,
};
use crate::services::AppState;
use crate::services::{ClipStateUpdate, VideoService};
use serde::Serialize;

pub fn router(app_state: AppState) -> Router {
    Router::new()
        .route("/", get(list_videos))
        .route("/", post(create_video))
        .route("/search", post(search_videos))
        .route("/bulk-update", post(bulk_update_videos))
        .route("/bulk-discard", post(bulk_discard_videos))
        .route("/bulk-delete", delete(bulk_delete_videos))
        .route("/missing", get(list_missing_videos))
        // Static routes must stay ahead of `/{id}` so the id cannot take them.
        .route("/best-years", get(list_best_years))
        .route("/best-count", get(best_count))
        .route("/{id}", get(get_video))
        .route("/{id}", put(update_video))
        .route("/{id}", delete(delete_video))
        .route("/{id}/path", put(update_video_path))
        .route("/{id}/stream", get(stream_video))
        .route("/{id}/best", put(set_best))
        .route("/{id}/best", delete(unset_best))
        .route("/{id}/discard", post(discard_video))
        .route("/{id}/restore", post(restore_video))
        .route("/{id}/reviewed", post(mark_reviewed))
        .route("/{id}/reviewed", delete(unmark_reviewed))
        .route("/{id}/hidden-override", put(set_hidden_override))
        .route("/{id}/state", put(update_clip_state))
        .with_state(app_state)
}

#[derive(Debug, Deserialize)]
struct PaginationParams {
    limit: Option<i64>,
    offset: Option<i64>,
}

#[derive(Debug, Deserialize)]
struct UpdatePathDto {
    file_path: String,
}

#[derive(Debug, Deserialize)]
struct BulkDeleteDto {
    video_ids: Vec<String>,
}

#[derive(Debug, Serialize)]
struct BulkDeleteResponse {
    deleted_count: usize,
}

#[derive(Debug, Deserialize)]
struct HiddenOverrideDto {
    hidden_override: bool,
}

#[derive(Debug, Deserialize)]
struct UpdateStateDto {
    box_ids: Vec<String>,
    is_best: bool,
    note: Option<String>,
    discarded: bool,
    reviewed_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Deserialize)]
struct BulkDiscardDto {
    video_ids: Vec<String>,
}

#[derive(Debug, Serialize)]
struct BulkDiscardResponse {
    discarded_count: usize,
}

fn video_filter_bad_request(error: VideoFilterError) -> AppError {
    AppError::BadRequest(error.to_string())
}

/// Apply the D4.5 search defaults before the service builds its SQL.
fn with_search_defaults(params: VideoSearchParams) -> VideoSearchParams {
    VideoSearchParams {
        discarded: Some(params.discarded.unwrap_or(false)),
        ..params
    }
}

async fn list_videos(
    State(state): State<AppState>,
    Query(query): Query<VideoFilterQuery>,
) -> Result<Json<Vec<Clip>>> {
    let filters = parse_video_filters(&query).map_err(video_filter_bad_request)?;
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let clips = video_service.find_clips(&filters).await?;
    Ok(Json(clips))
}

/// Years with a Best, not-thrown-out clip, newest first (R6.2).
async fn list_best_years(State(state): State<AppState>) -> Result<Json<Vec<i32>>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let years = video_service.best_years().await?;
    Ok(Json(years))
}

#[derive(Debug, Deserialize)]
struct BestCountQuery {
    year: i32,
}

#[derive(Debug, Serialize)]
struct BestCountResponse {
    year: i32,
    count: i64,
}

/// Number of Best, not-thrown-out clips in one year, without listing them.
async fn best_count(
    State(state): State<AppState>,
    Query(query): Query<BestCountQuery>,
) -> Result<Json<BestCountResponse>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let count = video_service.best_count(query.year).await?;
    Ok(Json(BestCountResponse {
        year: query.year,
        count,
    }))
}

async fn get_video(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<crate::models::VideoWithMetadata>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let video = video_service.find_with_metadata(&id).await?;
    Ok(Json(video))
}

async fn create_video(
    State(state): State<AppState>,
    Json(create_dto): Json<CreateVideoDto>,
) -> Result<Json<crate::models::Video>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let video = video_service.create(create_dto).await?;
    Ok(Json(video))
}

async fn update_video(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(update_dto): Json<UpdateVideoDto>,
) -> Result<Json<crate::models::Video>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let video = video_service.update(&id, update_dto).await?;
    Ok(Json(video))
}

async fn delete_video(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<()>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    video_service.delete(&id).await?;
    Ok(Json(()))
}

async fn search_videos(
    State(state): State<AppState>,
    Json(search_params): Json<VideoSearchParams>,
) -> Result<Json<Vec<crate::models::VideoWithMetadata>>> {
    // Thrown-out clips stay out of search unless the caller asks for them.
    let search_params = with_search_defaults(search_params);
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let videos = video_service.search(search_params).await?;
    Ok(Json(videos))
}

async fn bulk_update_videos(
    State(state): State<AppState>,
    Json(bulk_update_dto): Json<BulkUpdateVideoDto>,
) -> Result<Json<Vec<crate::models::Video>>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let videos = video_service.bulk_update(bulk_update_dto.video_ids, bulk_update_dto.update).await?;
    Ok(Json(videos))
}

async fn set_best(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Clip>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let clip = video_service.set_best(&id, true).await?;
    Ok(Json(clip))
}

async fn unset_best(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Clip>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let clip = video_service.set_best(&id, false).await?;
    Ok(Json(clip))
}

async fn discard_video(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Clip>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let clip = video_service.discard(&id).await?;
    Ok(Json(clip))
}

async fn restore_video(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Clip>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let clip = video_service.restore(&id).await?;
    Ok(Json(clip))
}

async fn mark_reviewed(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Clip>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let clip = video_service.set_reviewed(&id, true).await?;
    Ok(Json(clip))
}

async fn unmark_reviewed(
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Clip>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let clip = video_service.set_reviewed(&id, false).await?;
    Ok(Json(clip))
}

async fn set_hidden_override(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<HiddenOverrideDto>,
) -> Result<Json<Clip>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let clip = video_service
        .set_hidden_override(&id, dto.hidden_override)
        .await?;
    Ok(Json(clip))
}

async fn update_clip_state(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateStateDto>,
) -> Result<Json<Clip>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let clip = video_service
        .set_state(
            &id,
            ClipStateUpdate {
                box_ids: dto.box_ids,
                is_best: dto.is_best,
                note: dto.note,
                discarded: dto.discarded,
                reviewed_at: dto.reviewed_at,
            },
        )
        .await?;
    Ok(Json(clip))
}

async fn bulk_discard_videos(
    State(state): State<AppState>,
    Json(dto): Json<BulkDiscardDto>,
) -> Result<Json<BulkDiscardResponse>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let discarded_count = video_service.bulk_discard(dto.video_ids).await?;
    Ok(Json(BulkDiscardResponse { discarded_count }))
}

async fn bulk_delete_videos(
    State(state): State<AppState>,
    Json(bulk_delete_dto): Json<BulkDeleteDto>,
) -> Result<Json<BulkDeleteResponse>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let count = video_service.bulk_delete(bulk_delete_dto.video_ids).await?;
    Ok(Json(BulkDeleteResponse { deleted_count: count }))
}

async fn list_missing_videos(
    State(state): State<AppState>,
    Query(params): Query<PaginationParams>,
) -> Result<Json<Vec<crate::models::MissingVideoWithSuggestions>>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let limit = params.limit.unwrap_or(100);
    let offset = params.offset.unwrap_or(0);

    let videos = video_service.find_missing(limit, offset).await?;

    // Enrich each missing video with filename-based suggestions
    let source_paths = state.config.media.source_paths.clone();
    let mut results = Vec::new();
    for vm in videos {
        let suggestion = video_service
            .find_suggestion_for_file(
                &vm.video.file_name,
                &source_paths,
                vm.video.duration,
                vm.video.file_size,
                vm.video.created_date.clone(),
            )
            .await;

        results.push(crate::models::MissingVideoWithSuggestions {
            video: vm.video,
            tags: vm.tags,
            people: vm.people,
            shoeboxes: vm.shoeboxes,
            suggestion,
        });
    }

    Ok(Json(results))
}

async fn update_video_path(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(path_dto): Json<UpdatePathDto>,
) -> Result<Json<crate::models::Video>> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    let video = video_service.update_file_path(&id, path_dto.file_path).await?;
    Ok(Json(video))
}

async fn stream_video(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Result<Response> {
    let video_service = VideoService::new(
        state.db.clone(),
        crate::services::TagService::new(state.db.clone()),
        crate::services::PersonService::new(state.db.clone()),
        crate::services::ThumbnailService::new(&state.config),
        crate::services::ShoeboxService::new(state.db.clone()),
    );

    // Get the video to find its file path
    let video = video_service.find_by_id(&id).await?;

    // Check if the file exists
    let path = PathBuf::from(&video.file_path);
    if !path.exists() {
        let file_path = &video.file_path;
        return Err(AppError::NotFound(format!("Video file not found: {file_path}")));
    }

    // Get the file size
    let metadata = match tokio::fs::metadata(&path).await {
        Ok(metadata) => metadata,
        Err(err) => {
            return Err(AppError::InternalServerError(format!("Failed to read file metadata: {err}")));
        }
    };

    let file_size = metadata.len();

    // Determine content type based on file extension
    let content_type = mime_guess::from_path(&path)
        .first_or_octet_stream()
        .to_string();

    // Special handling for MP4 files to ensure metadata is properly positioned
    let is_mp4 = content_type == "video/mp4" || path.extension().is_some_and(|ext| ext == "mp4");

    // Get range header if it exists
    let range_header = headers.get(header::RANGE);

    // Handle range request if present
    if let Some(range) = range_header {
        // Parse the range header
        let range_str = range.to_str().map_err(|_| {
            AppError::BadRequest("Invalid range header".to_string())
        })?;

        // Parse range values (format: "bytes=start-end")
        if let Some(range_values) = range_str.strip_prefix("bytes=") {
            let ranges: Vec<&str> = range_values.split('-').collect();
            if ranges.len() == 2 {
                let start = ranges[0].parse::<u64>().unwrap_or(0);
                let end = ranges[1].parse::<u64>().unwrap_or(file_size - 1).min(file_size - 1);

                // Ensure start is less than end and within file bounds
                if start <= end && start < file_size {
                    let length = end - start + 1;

                    // Open the file
                    let mut file = match File::open(&path).await {
                        Ok(file) => file,
                        Err(err) => {
                            return Err(AppError::InternalServerError(format!("Failed to open video file: {err}")));
                        }
                    };

                    // Seek to the start position
                    use tokio::io::AsyncSeekExt;
                    if let Err(err) = file.seek(std::io::SeekFrom::Start(start)).await {
                        return Err(AppError::InternalServerError(format!("Failed to seek in file: {err}")));
                    }

                    // Create a limited stream from the file
                    use tokio::io::AsyncReadExt;
                    let stream = ReaderStream::new(file.take(length));
                    let body = Body::from_stream(stream);

                    // Build the response with partial content status
                    let response = Response::builder()
                        .status(StatusCode::PARTIAL_CONTENT)
                        .header(header::CONTENT_TYPE, content_type)
                        .header(header::CONTENT_LENGTH, length)
                        .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{file_size}"))
                        .header(header::ACCEPT_RANGES, "bytes")
                        .header(header::CACHE_CONTROL, "public, max-age=31536000")
                        .header("X-Content-Type-Options", "nosniff")
                        .body(body)
                        .unwrap();

                    return Ok(response);
                }
            }
        }

        // If we get here, the range was invalid
        return Err(AppError::BadRequest("Invalid range format".to_string()));
    }

    // If no range header or parsing failed, serve the entire file
    // Open the file
    let file = match File::open(&path).await {
        Ok(file) => file,
        Err(err) => {
            return Err(AppError::InternalServerError(format!("Failed to open video file: {err}")));
        }
    };

    // For MP4 files, check if the moov atom is at the beginning of the file
    // If not, we need to add appropriate headers to help the browser
    let mut additional_headers = Vec::new();

    if is_mp4 {
        // Check MP4 file structure to see if moov atom is at the beginning
        let has_moov_at_beginning = check_mp4_structure(&path);

        // Add a header to force the browser to download the entire file before playing
        // This helps with MP4 files that have their metadata at the end
        additional_headers.push((header::ACCEPT_RANGES, "bytes".to_string()));

        // If moov atom is not at the beginning, add headers to help browsers handle it
        if !has_moov_at_beginning {
            // Keep the content type as video/mp4 to ensure proper decoding in browsers
            // Add Cache-Control: no-store to prevent caching of problematic MP4
            additional_headers.push((header::CACHE_CONTROL, "no-store".to_string()));

            // Add Content-Disposition: inline to suggest displaying the file inline
            additional_headers.push((header::CONTENT_DISPOSITION, "inline; filename=\"video.mp4\"".to_string()));

            // Add X-Content-Duration header with the duration if available
            // This can help some browsers with seeking
            if let Some(duration) = get_mp4_duration(&path) {
                additional_headers.push(("X-Content-Duration".parse().unwrap(), duration.to_string()));
            }

            // Add a header to indicate that the moov atom is at the end
            // This can help some browsers handle the file better
            additional_headers.push(("X-MP4-Has-Moov-At-Beginning".parse().unwrap(), "false".to_string()));
        } else {
            // For MP4 files with moov atom at the beginning, just add inline content disposition
            additional_headers.push((header::CONTENT_DISPOSITION, "inline".to_string()));
        }
    }

    // Create a stream from the file
    let stream = ReaderStream::new(file);
    let body = Body::from_stream(stream);

    // Build the response with proper headers for video streaming
    let mut response_builder = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CONTENT_LENGTH, file_size)
        .header("X-Content-Type-Options", "nosniff");

    // Only add cache-control if it's not already in additional_headers
    if !additional_headers.iter().any(|(name, _)| *name == header::CACHE_CONTROL) {
        response_builder = response_builder.header(header::CACHE_CONTROL, "public, max-age=31536000");
    }

    // Add any additional headers for MP4 files
    for (name, value) in additional_headers {
        response_builder = response_builder.header(name, value);
    }

    let response = response_builder.body(body).unwrap();

    Ok(response)
}

// Function to check if an MP4 file has its moov atom at the beginning
fn check_mp4_structure(path: &PathBuf) -> bool {
    // Try to open the file in blocking mode for quick analysis
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(_) => return false, // If we can't open the file, assume the worst
    };

    // Read the first 1MB of the file to check for moov atom
    let mut reader = std::io::BufReader::new(file);
    let mut buffer = [0u8; 8]; // 8 bytes for atom size (4) and type (4)
    let position = 0;

    // Limit our search to the first 1MB to avoid reading the entire file
    let search_limit = 1024 * 1024;

    if position < search_limit {
        while reader.read_exact(&mut buffer).is_ok() {

            // Parse atom size (big-endian)
            let size = ((buffer[0] as u32) << 24) |
                      ((buffer[1] as u32) << 16) |
                      ((buffer[2] as u32) << 8) |
                      (buffer[3] as u32);

            // Check if this is the moov atom
            if &buffer[4..8] == b"moov" {
                return true; // Found moov atom near the beginning
            }

            // Skip to the next atom
            if size > 8 {
                // Skip the rest of this atom (size - 8 bytes we already read)
                let to_skip = size as u64 - 8;
                match reader.seek(SeekFrom::Current(to_skip as i64)) {
                    Ok(_) => {},
                    Err(_) => break, // Error seeking
                }
            } else if size == 0 {
                // Size 0 means the rest of the file, so we're done
                break;
            } else {
                // Invalid size, something is wrong
                break;
            }
        }
    }

    // If we get here, we didn't find the moov atom near the beginning
    false
}

// Function to get the duration of an MP4 file (if possible)
fn get_mp4_duration(path: &PathBuf) -> Option<f64> {
    // Try to open the file in blocking mode for quick analysis
    let file = match fs::File::open(path) {
        Ok(file) => file,
        Err(_) => return None, // If we can't open the file, return None
    };

    // Read the file to find the moov atom and extract duration
    let mut reader = std::io::BufReader::new(file);
    let mut buffer = [0u8; 8]; // 8 bytes for atom size (4) and type (4)

    // We'll search the entire file for the moov atom
    while reader.read_exact(&mut buffer).is_ok() {

        // Parse atom size (big-endian)
        let size = ((buffer[0] as u32) << 24) |
                  ((buffer[1] as u32) << 16) |
                  ((buffer[2] as u32) << 8) |
                  (buffer[3] as u32);

        // Check if this is the moov atom
        if &buffer[4..8] == b"moov" {
            // Found moov atom, now look for mvhd atom inside it
            let mut mvhd_buffer = vec![0u8; size as usize - 8];
            if reader.read_exact(&mut mvhd_buffer).is_err() {
                break;
            }

            // Search for mvhd atom inside moov
            let mut i = 0;
            while i + 8 <= mvhd_buffer.len() {
                let atom_size = ((mvhd_buffer[i] as u32) << 24) |
                               ((mvhd_buffer[i+1] as u32) << 16) |
                               ((mvhd_buffer[i+2] as u32) << 8) |
                               (mvhd_buffer[i+3] as u32);

                if &mvhd_buffer[i+4..i+8] == b"mvhd" {
                    // Found mvhd atom, extract duration
                    // The format depends on the version (first byte after atom header)
                    let version = mvhd_buffer[i+8];

                    if version == 0 && i + 20 + 12 < mvhd_buffer.len() {
                        // Version 0: 32-bit duration at offset 20
                        let time_scale = ((mvhd_buffer[i+16] as u32) << 24) |
                                        ((mvhd_buffer[i+17] as u32) << 16) |
                                        ((mvhd_buffer[i+18] as u32) << 8) |
                                        (mvhd_buffer[i+19] as u32);

                        let duration = ((mvhd_buffer[i+20] as u32) << 24) |
                                      ((mvhd_buffer[i+21] as u32) << 16) |
                                      ((mvhd_buffer[i+22] as u32) << 8) |
                                      (mvhd_buffer[i+23] as u32);

                        if time_scale > 0 {
                            return Some(duration as f64 / time_scale as f64);
                        }
                    } else if version == 1 && i + 28 + 12 < mvhd_buffer.len() {
                        // Version 1: 64-bit duration at offset 28
                        let time_scale = ((mvhd_buffer[i+24] as u32) << 24) |
                                        ((mvhd_buffer[i+25] as u32) << 16) |
                                        ((mvhd_buffer[i+26] as u32) << 8) |
                                        (mvhd_buffer[i+27] as u32);

                        let duration = ((mvhd_buffer[i+28] as u64) << 56) |
                                      ((mvhd_buffer[i+29] as u64) << 48) |
                                      ((mvhd_buffer[i+30] as u64) << 40) |
                                      ((mvhd_buffer[i+31] as u64) << 32) |
                                      ((mvhd_buffer[i+32] as u64) << 24) |
                                      ((mvhd_buffer[i+33] as u64) << 16) |
                                      ((mvhd_buffer[i+34] as u64) << 8) |
                                      (mvhd_buffer[i+35] as u64);

                        if time_scale > 0 {
                            return Some(duration as f64 / time_scale as f64);
                        }
                    }

                    break;
                }

                // Move to the next atom
                if atom_size > 0 {
                    i += atom_size as usize;
                } else {
                    break;
                }
            }

            break;
        }

        // Skip to the next atom
        if size > 8 {
            // Skip the rest of this atom (size - 8 bytes we already read)
            let to_skip = size as u64 - 8;
            match reader.seek(SeekFrom::Current(to_skip as i64)) {
          Ok(_) => {},
                Err(_) => break, // Error seeking
            }
        } else if size == 0 {
            // Size 0 means the rest of the file, so we're done
            break;
        } else if size < 8 {
            // Invalid size, something is wrong
            break;
        }
    }

    // If we get here, we couldn't find the duration
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::Body,
        http::{header, Method, Request, StatusCode},
    };
    use serde_json::json;
    use tower::ServiceExt;

    fn test_app_state() -> AppState {
        use crate::config::{
            Config, DatabaseConfig, MediaConfig, MediaSourcePathsConfig, ServerConfig,
        };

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

    #[test]
    fn state_request_reads_the_d43_body() {
        let dto: UpdateStateDto = serde_json::from_value(json!({
            "box_ids": ["00000000-0000-4000-8000-0000000000b1"],
            "is_best": false,
            "note": null,
            "discarded": false,
            "reviewed_at": null
        }))
        .expect("valid fake state");

        assert_eq!(
            dto.box_ids,
            vec!["00000000-0000-4000-8000-0000000000b1".to_string()]
        );
        assert!(!dto.is_best);
        assert_eq!(dto.note, None);
        assert!(!dto.discarded);
        assert_eq!(dto.reviewed_at, None);
    }

    #[test]
    fn state_request_reads_a_saved_note_and_reviewed_time() {
        let dto: UpdateStateDto = serde_json::from_value(json!({
            "box_ids": [],
            "is_best": true,
            "note": "Jumped off the fake dock",
            "discarded": true,
            "reviewed_at": "2026-12-20T15:10:00Z"
        }))
        .expect("valid saved state");

        assert!(dto.is_best);
        assert_eq!(dto.note.as_deref(), Some("Jumped off the fake dock"));
        assert!(dto.discarded);
        assert_eq!(
            dto.reviewed_at.map(|time| time.to_rfc3339()),
            Some("2026-12-20T15:10:00+00:00".to_string())
        );
    }

    #[test]
    fn state_request_defaults_omitted_optional_fields() {
        let dto: UpdateStateDto = serde_json::from_value(json!({
            "box_ids": [],
            "is_best": false,
            "discarded": false
        }))
        .expect("optional note and reviewed time may be omitted");

        assert_eq!(dto.note, None);
        assert_eq!(dto.reviewed_at, None);
    }

    #[test]
    fn state_request_rejects_a_missing_required_field() {
        let result = serde_json::from_value::<UpdateStateDto>(json!({
            "is_best": false,
            "discarded": false
        }));

        assert!(result.is_err());
    }

    #[test]
    fn hidden_override_request_reads_both_boolean_values() {
        let shown: HiddenOverrideDto =
            serde_json::from_value(json!({ "hidden_override": false })).unwrap();
        let hidden: HiddenOverrideDto =
            serde_json::from_value(json!({ "hidden_override": true })).unwrap();

        assert!(!shown.hidden_override);
        assert!(hidden.hidden_override);
        assert!(serde_json::from_value::<HiddenOverrideDto>(json!({})).is_err());
    }

    #[test]
    fn bulk_discard_request_reads_the_id_list() {
        let dto: BulkDiscardDto = serde_json::from_value(json!({
            "video_ids": [
                "00000000-0000-4000-8000-000000000001",
                "00000000-0000-4000-8000-000000000002"
            ]
        }))
        .unwrap();

        assert_eq!(dto.video_ids.len(), 2);
        assert_eq!(
            dto.video_ids[0],
            "00000000-0000-4000-8000-000000000001"
        );
        assert!(serde_json::from_value::<BulkDiscardDto>(json!({})).is_err());
    }

    #[test]
    fn bulk_discard_response_serializes_the_count() {
        let value = serde_json::to_value(BulkDiscardResponse {
            discarded_count: 2,
        })
        .unwrap();

        assert_eq!(value, json!({ "discarded_count": 2 }));
    }

    #[tokio::test]
    async fn bulk_discard_path_is_not_captured_by_the_video_id_route() {
        let response = router(test_app_state())
            .oneshot(
                Request::builder()
                    .method(Method::PUT)
                    .uri("/bulk-discard")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        // `/bulk-discard` only has POST, so the static route answers 405.
        // If `/{id}` captured this PUT, its JSON extractor would answer 415.
        assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
    }

    #[tokio::test]
    async fn bulk_discard_uses_its_json_request_type_before_the_handler() {
        let response = router(test_app_state())
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/bulk-discard")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from("{}"))
                    .unwrap(),
            )
            .await
            .unwrap();

        // The missing `video_ids` field is rejected by Json<BulkDiscardDto>
        // before the handler can touch the database.
        assert_eq!(response.status(), StatusCode::UNPROCESSABLE_ENTITY);
    }

    #[test]
    fn filter_parse_errors_map_to_bad_requests() {
        use axum::response::IntoResponse;

        let response =
            video_filter_bad_request(VideoFilterError::Year("nope".to_string())).into_response();

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    }

    fn empty_search_params() -> VideoSearchParams {
        serde_json::from_value(json!({})).expect("all search fields are optional")
    }

    #[test]
    fn search_defaults_to_clips_that_are_not_thrown_out() {
        let params = with_search_defaults(empty_search_params());

        assert_eq!(params.discarded, Some(false));
    }

    #[test]
    fn search_keeps_an_explicit_discarded_choice() {
        for discarded in [true, false] {
            let params = VideoSearchParams {
                discarded: Some(discarded),
                ..empty_search_params()
            };

            assert_eq!(with_search_defaults(params).discarded, Some(discarded));
        }
    }

    #[tokio::test]
    async fn invalid_video_filters_return_400_before_the_database() {
        let response = router(test_app_state())
            .oneshot(
                Request::builder()
                    .method(Method::GET)
                    .uri("/?year=nope")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let body = axum::body::to_bytes(response.into_body(), usize::MAX)
            .await
            .unwrap();
        let value: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(value["error"]["code"], json!(400));
        assert!(value["error"]["message"]
            .as_str()
            .unwrap()
            .contains("invalid year"));
    }

    #[tokio::test]
    async fn invalid_day_order_and_flag_filters_return_400_before_the_database() {
        for (uri, expected) in [
            ("/?day=2026-02-30", "invalid day"),
            ("/?order=descending", "invalid order"),
            ("/?best=yes", "invalid best"),
            ("/?hidden=maybe", "invalid hidden"),
            ("/?discarded=0", "invalid discarded"),
        ] {
            let response = router(test_app_state())
                .oneshot(
                    Request::builder()
                        .method(Method::GET)
                        .uri(uri)
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();

            assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{uri}");
            let body = axum::body::to_bytes(response.into_body(), usize::MAX)
                .await
                .unwrap();
            let value: serde_json::Value = serde_json::from_slice(&body).unwrap();
            assert_eq!(value["error"]["code"], json!(400), "{uri}");
            let message = value["error"]["message"].as_str().unwrap();
            assert!(message.contains(expected), "{uri}: {message}");
        }
    }

    #[tokio::test]
    async fn best_years_path_is_not_captured_by_the_video_id_route() {
        // `/{id}` has PUT and DELETE handlers. The static `/best-years` route
        // has only GET, so a wrong-method request must answer 405. If `/{id}`
        // captured the path, PUT would answer 415 and DELETE would reach the
        // database and answer 500.
        for method in [Method::PUT, Method::DELETE] {
            let response = router(test_app_state())
                .oneshot(
                    Request::builder()
                        .method(method.clone())
                        .uri("/best-years")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();

            assert_eq!(
                response.status(),
                StatusCode::METHOD_NOT_ALLOWED,
                "{method} /best-years"
            );
        }
    }

    #[tokio::test]
    async fn best_count_path_is_not_captured_by_the_video_id_route() {
        // Same check as `/best-years`: only GET exists on `/best-count`, so
        // PUT and DELETE must answer 405 instead of reaching `/{id}`.
        for method in [Method::PUT, Method::DELETE] {
            let response = router(test_app_state())
                .oneshot(
                    Request::builder()
                        .method(method.clone())
                        .uri("/best-count?year=2026")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();

            assert_eq!(
                response.status(),
                StatusCode::METHOD_NOT_ALLOWED,
                "{method} /best-count"
            );
        }
    }

    #[tokio::test]
    async fn best_count_rejects_a_missing_or_non_numeric_year_with_400() {
        for uri in ["/best-count", "/best-count?year=nope", "/best-count?year="] {
            let response = router(test_app_state())
                .oneshot(
                    Request::builder()
                        .method(Method::GET)
                        .uri(uri)
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();

            // Query<BestCountQuery> rejects these before the handler runs,
            // so the fake database is never touched.
            assert_eq!(response.status(), StatusCode::BAD_REQUEST, "{uri}");
        }
    }

    #[test]
    fn best_count_query_reads_the_year() {
        let query: BestCountQuery = serde_json::from_value(json!({ "year": 2026 })).unwrap();

        assert_eq!(query.year, 2026);
    }

    #[test]
    fn best_count_response_serializes_a_zero_count() {
        let value = serde_json::to_value(BestCountResponse {
            year: 2026,
            count: 0,
        })
        .unwrap();

        assert_eq!(value, json!({ "year": 2026, "count": 0 }));
    }
}
