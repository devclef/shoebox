use std::collections::HashMap;

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{FromRow, Pool, Postgres, Row};
use tracing::{info, error};
use uuid::Uuid;
use tokio::task;
use tokio::fs;

use crate::error::{AppError, Result};
use crate::models::{
    BoxFilter, BoxRef, Clip, CreateVideoDto, EventRef, FileSuggestion, UpdateVideoDto, Video,
    VideoFilters, VideoOrder, VideoSearchParams, VideoWithMetadata,
};
use crate::review::short::is_short as short_rule;
use crate::review::state::{validate_note, NoteError};
use crate::services::settings::get_settings;
use crate::services::tag::TagService;
use crate::services::person::PersonService;
use crate::services::thumbnail::ThumbnailService;
use crate::services::shoebox::ShoeboxService;

#[derive(Clone)]
pub struct VideoService {
    db: Pool<Postgres>,
    tag_service: TagService,
    person_service: PersonService,
    thumbnail_service: ThumbnailService,
    shoebox_service: ShoeboxService,
}

/// The whole saved clip state written by `PUT /api/videos/{id}/state` (D4.3).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClipStateUpdate {
    pub box_ids: Vec<String>,
    pub is_best: bool,
    pub note: Option<String>,
    pub discarded: bool,
    pub reviewed_at: Option<DateTime<Utc>>,
}

// Decision SQL is kept separate so its idempotency and column limits can be
// checked without a database (D4.3).
const SET_BEST_SQL: &str = "UPDATE videos
     SET is_best = $1, reviewed_at = COALESCE(reviewed_at, now())
     WHERE id = $2";
const DISCARD_SQL: &str = "UPDATE videos
     SET discarded_at = COALESCE(discarded_at, now()),
         reviewed_at = COALESCE(reviewed_at, now())
     WHERE id = $1";
const RESTORE_SQL: &str = "UPDATE videos SET discarded_at = NULL WHERE id = $1";
const MARK_REVIEWED_SQL: &str =
    "UPDATE videos SET reviewed_at = COALESCE(reviewed_at, now()) WHERE id = $1";
const UNMARK_REVIEWED_SQL: &str = "UPDATE videos SET reviewed_at = NULL WHERE id = $1";
const SET_HIDDEN_OVERRIDE_SQL: &str =
    "UPDATE videos SET hidden_override = $1 WHERE id = $2";
const SET_STATE_SQL: &str = "UPDATE videos
     SET is_best = $1,
         description = $2,
         discarded_at = CASE WHEN $3 THEN COALESCE(discarded_at, $4) ELSE NULL END,
         reviewed_at = $5,
         updated_at = $6::timestamp
     WHERE id = $7";
const BULK_DISCARD_SQL: &str = "UPDATE videos
     SET discarded_at = COALESCE(discarded_at, now()),
         reviewed_at = COALESCE(reviewed_at, now())
     WHERE id = ANY($1::text[])";

/// The `Clip` columns that the video list query can filter and order by.
const CLIP_LIST_SELECT: &str = "SELECT v.id, v.file_name, v.title, v.description, v.created_date,
            v.duration, v.thumbnail_path, v.original_file_path, v.rating,
            v.local_date, v.is_best, v.reviewed_at, v.discarded_at, v.hidden_override
     FROM videos v";

/// Boxes for the clips returned by the list query, ordered for display.
const CLIP_BOXES_SQL: &str = "SELECT vs.video_id, s.id, s.name
     FROM video_shoeboxes vs
     JOIN shoeboxes s ON s.id = vs.shoebox_id
     WHERE vs.video_id = ANY($1::text[])
     ORDER BY vs.video_id, s.name";

/// Events whose day span contains each returned clip's local day (D2.3).
const CLIP_EVENTS_SQL: &str = "SELECT v.id AS video_id, e.id, e.name
     FROM videos v
     JOIN events e ON v.local_date BETWEEN e.first_day AND e.last_day
     WHERE v.id = ANY($1::text[])
     ORDER BY v.id, e.first_day, e.name";

/// Years with at least one Best, not-thrown-out clip, newest first (R6.2).
const BEST_YEARS_SQL: &str = "SELECT DISTINCT EXTRACT(YEAR FROM local_date)::INTEGER AS year
     FROM videos
     WHERE is_best AND discarded_at IS NULL
     ORDER BY year DESC";

/// A filter value bound into the clip list SQL. The pure builder records
/// these in placeholder order so the service can bind them without ever
/// formatting user input into SQL.
#[derive(Debug, Clone, PartialEq, Eq)]
enum ClipListBind {
    Text(String),
    Integer(i32),
    Date(NaiveDate),
    Bool(bool),
    BigInt(i64),
}

/// The clip list SQL and its bound values, built without a database.
#[derive(Debug, Clone, PartialEq, Eq)]
struct ClipListSql {
    sql: String,
    binds: Vec<ClipListBind>,
}

impl ClipListSql {
    fn bind(&mut self, value: ClipListBind) -> String {
        self.binds.push(value);
        format!("${}", self.binds.len())
    }
}

/// Build the D4.5 clip list query: every supplied filter is ANDed, and
/// thrown-out clips are excluded unless `discarded` is true. Order and
/// limit/offset are fixed SQL fragments; all values are bound.
fn build_clip_list_sql(filters: &VideoFilters, short_clip_seconds: u32) -> ClipListSql {
    let mut query = ClipListSql {
        sql: CLIP_LIST_SELECT.to_string(),
        binds: Vec::new(),
    };
    let mut conditions = Vec::new();

    match &filters.r#box {
        Some(BoxFilter::Id(box_id)) => {
            let placeholder = query.bind(ClipListBind::Text(box_id.clone()));
            conditions.push(format!(
                "EXISTS (SELECT 1 FROM video_shoeboxes vs
                 WHERE vs.video_id = v.id AND vs.shoebox_id = {placeholder})"
            ));
        }
        Some(BoxFilter::None) => conditions.push(
            "NOT EXISTS (SELECT 1 FROM video_shoeboxes vs WHERE vs.video_id = v.id)"
                .to_string(),
        ),
        None => {}
    }

    if let Some(event_id) = &filters.event {
        let placeholder = query.bind(ClipListBind::Text(event_id.clone()));
        conditions.push(format!(
            "EXISTS (SELECT 1 FROM events e
             WHERE e.id = {placeholder}
               AND v.local_date BETWEEN e.first_day AND e.last_day)"
        ));
    }

    if let Some(year) = filters.year {
        let placeholder = query.bind(ClipListBind::Integer(year));
        conditions.push(format!(
            "EXTRACT(YEAR FROM v.local_date)::INTEGER = {placeholder}"
        ));
    }

    if let Some(day) = filters.day {
        let placeholder = query.bind(ClipListBind::Date(day));
        conditions.push(format!("v.local_date = {placeholder}"));
    }

    if let Some(best) = filters.best {
        let placeholder = query.bind(ClipListBind::Bool(best));
        conditions.push(format!("v.is_best = {placeholder}"));
    }

    if let Some(hidden) = filters.hidden {
        let seconds = query.bind(ClipListBind::BigInt(i64::from(short_clip_seconds)));
        // D5.4: a known duration below the setting, unless overridden.
        let is_short = format!(
            "({seconds} > 0 AND NOT v.hidden_override AND v.duration IS NOT NULL
              AND v.duration < {seconds} * 1000)"
        );
        conditions.push(if hidden {
            is_short
        } else {
            format!("NOT {is_short}")
        });
    }

    // The discarded value is bound like every other filter. `false` keeps
    // thrown-out clips out of normal lists; `true` is the Thrown out view.
    let discarded = query.bind(ClipListBind::Bool(filters.discarded));
    conditions.push(format!("(v.discarded_at IS NOT NULL) = {discarded}"));

    query.sql.push_str(" WHERE ");
    query.sql.push_str(&conditions.join(" AND "));

    // Order is chosen only from the validated enum, never from raw input.
    query.sql.push_str(match filters.order {
        VideoOrder::Newest => {
            " ORDER BY v.local_date DESC, v.created_date DESC, v.id DESC"
        }
        VideoOrder::Oldest => " ORDER BY v.local_date ASC, v.created_date ASC, v.id ASC",
    });

    let limit = query.bind(ClipListBind::BigInt(filters.limit));
    query.sql.push_str(&format!(" LIMIT {limit}"));
    let offset = query.bind(ClipListBind::BigInt(filters.offset));
    query.sql.push_str(&format!(" OFFSET {offset}"));

    query
}

// The route step calls `find_clips` and `best_years`. Referencing them here
// keeps the new service API reachable so clippy checks it before the route
// wiring lands.
fn _video_list_api(service: &VideoService, filters: &VideoFilters) {
    let _clips = service.find_clips(filters);
    let _years = service.best_years();
}

const _: fn(&VideoService, &VideoFilters) = _video_list_api;

#[derive(Debug, Clone, FromRow)]
struct ClipRow {
    id: String,
    file_name: String,
    title: Option<String>,
    description: Option<String>,
    created_date: Option<String>,
    duration: Option<i64>,
    thumbnail_path: Option<String>,
    original_file_path: Option<String>,
    rating: Option<i32>,
    local_date: NaiveDate,
    is_best: bool,
    reviewed_at: Option<DateTime<Utc>>,
    discarded_at: Option<DateTime<Utc>>,
    hidden_override: bool,
}

#[derive(Debug, Clone, FromRow)]
struct ClipBoxRow {
    video_id: String,
    id: String,
    name: String,
}

#[derive(Debug, Clone, FromRow)]
struct ClipEventRow {
    video_id: String,
    id: String,
    name: String,
}

impl ClipRow {
    fn into_clip(
        self,
        boxes: Vec<BoxRef>,
        events: Vec<EventRef>,
        short_clip_seconds: u32,
    ) -> Clip {
        let time_of_day = clip_time_of_day(self.created_date.as_deref());
        let is_short = short_rule(self.duration, short_clip_seconds, self.hidden_override);

        Clip {
            id: self.id,
            file_name: self.file_name,
            title: self.title,
            description: self.description,
            created_date: self.created_date,
            duration: self.duration,
            thumbnail_path: self.thumbnail_path,
            original_file_path: self.original_file_path,
            rating: self.rating,
            local_date: self.local_date,
            time_of_day,
            is_best: self.is_best,
            reviewed_at: self.reviewed_at,
            discarded_at: self.discarded_at,
            hidden_override: self.hidden_override,
            is_short,
            boxes,
            events,
        }
    }
}

impl VideoService {
    pub fn new(
        db: Pool<Postgres>,
        tag_service: TagService,
        person_service: PersonService,
        thumbnail_service: ThumbnailService,
        shoebox_service: ShoeboxService,
    ) -> Self {
        Self {
            db,
            tag_service,
            person_service,
            thumbnail_service,
            shoebox_service,
        }
    }

    // Helper method to transform thumbnail paths to web-compatible paths
    fn transform_thumbnail_path(&self, thumbnail_path: Option<String>) -> Option<String> {
        thumbnail_path.map(|path| {
            // Extract just the filename from the path
            let path = std::path::Path::new(&path);
            let filename = path.file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("");

            // Return a web-compatible path
            format!("/app/thumbnails/{filename}")
        })
    }

    pub async fn find_all(&self, limit: i64, offset: i64) -> Result<Vec<Video>> {
        let mut videos = sqlx::query_as::<_, Video>(
            "SELECT id, file_path, file_name, title, description, created_date, file_size,
                    thumbnail_path, rating, duration, original_file_path, exif_data, location,
                    event, missing, reviewed_at, is_best, discarded_at, hidden_override,
                    local_date, created_at, updated_at
             FROM videos ORDER BY created_date DESC LIMIT $1 OFFSET $2"
        )
        .bind(limit)
        .bind(offset)
        .fetch_all(&self.db)
        .await
        .map_err(AppError::Database)?;

        // Transform thumbnail paths
        for video in &mut videos {
            video.thumbnail_path = self.transform_thumbnail_path(video.thumbnail_path.clone());
        }

        Ok(videos)
    }

    /// List clips for `GET /api/videos` (D4.5).
    ///
    /// All supplied filters are ANDed. `discarded` defaults to false, so
    /// thrown-out clips stay out of the normal list.
    pub async fn find_clips(&self, filters: &VideoFilters) -> Result<Vec<Clip>> {
        let settings = get_settings(&self.db).await?;
        let short_clip_seconds = settings.short_clip_seconds;
        let ClipListSql { sql, binds } = build_clip_list_sql(filters, short_clip_seconds);

        let mut query = sqlx::query_as::<_, ClipRow>(&sql);
        for bind in binds {
            query = match bind {
                ClipListBind::Text(value) => query.bind(value),
                ClipListBind::Integer(value) => query.bind(value),
                ClipListBind::Date(value) => query.bind(value),
                ClipListBind::Bool(value) => query.bind(value),
                ClipListBind::BigInt(value) => query.bind(value),
            };
        }

        let rows = query
            .fetch_all(&self.db)
            .await
            .map_err(AppError::Database)?;
        if rows.is_empty() {
            return Ok(Vec::new());
        }

        let ids: Vec<String> = rows.iter().map(|row| row.id.clone()).collect();
        let mut boxes_by_video = self.clip_boxes(&ids).await?;
        let mut events_by_video = self.clip_events(&ids).await?;

        Ok(rows
            .into_iter()
            .map(|row| {
                let id = row.id.clone();
                let boxes = boxes_by_video.remove(&id).unwrap_or_default();
                let events = events_by_video.remove(&id).unwrap_or_default();
                let mut clip = row.into_clip(boxes, events, short_clip_seconds);
                clip.thumbnail_path = self.transform_thumbnail_path(clip.thumbnail_path.take());
                clip
            })
            .collect())
    }

    /// Years with a Best, not-thrown-out clip, newest first (R6.2).
    pub async fn best_years(&self) -> Result<Vec<i32>> {
        sqlx::query_scalar::<_, i32>(BEST_YEARS_SQL)
            .fetch_all(&self.db)
            .await
            .map_err(AppError::Database)
    }

    async fn clip_boxes(&self, ids: &[String]) -> Result<HashMap<String, Vec<BoxRef>>> {
        let rows = sqlx::query_as::<_, ClipBoxRow>(CLIP_BOXES_SQL)
            .bind(ids)
            .fetch_all(&self.db)
            .await
            .map_err(AppError::Database)?;

        let mut boxes: HashMap<String, Vec<BoxRef>> = HashMap::new();
        for row in rows {
            boxes
                .entry(row.video_id)
                .or_default()
                .push(BoxRef {
                    id: row.id,
                    name: row.name,
                });
        }
        Ok(boxes)
    }

    async fn clip_events(&self, ids: &[String]) -> Result<HashMap<String, Vec<EventRef>>> {
        let rows = sqlx::query_as::<_, ClipEventRow>(CLIP_EVENTS_SQL)
            .bind(ids)
            .fetch_all(&self.db)
            .await
            .map_err(AppError::Database)?;

        let mut events: HashMap<String, Vec<EventRef>> = HashMap::new();
        for row in rows {
            events
                .entry(row.video_id)
                .or_default()
                .push(EventRef {
                    id: row.id,
                    name: row.name,
                });
        }
        Ok(events)
    }

    pub async fn find_by_id(&self, id: &str) -> Result<Video> {
        let mut video = sqlx::query_as::<_, Video>(
            "SELECT id, file_path, file_name, title, description, created_date, file_size,
                    thumbnail_path, rating, duration, original_file_path, exif_data, location,
                    event, missing, reviewed_at, is_best, discarded_at, hidden_override,
                    local_date, created_at, updated_at
             FROM videos WHERE id = $1"
        )
            .bind(id)
            .fetch_one(&self.db)
            .await
            .map_err(|error| map_video_lookup_error(id, error))?;

        // Transform thumbnail path
        video.thumbnail_path = self.transform_thumbnail_path(video.thumbnail_path.clone());

        Ok(video)
    }

    pub async fn find_by_path(&self, path: &str) -> Result<Video> {
        let mut video = sqlx::query_as::<_, Video>(
            "SELECT id, file_path, file_name, title, description, created_date, file_size,
                    thumbnail_path, rating, duration, original_file_path, exif_data, location,
                    event, missing, reviewed_at, is_best, discarded_at, hidden_override,
                    local_date, created_at, updated_at
             FROM videos WHERE file_path = $1"
        )
            .bind(path)
            .fetch_one(&self.db)
            .await
            .map_err(|e| match e {
                sqlx::Error::RowNotFound => AppError::NotFound(format!("Video not found: {path}")),
                _ => AppError::Database(e),
            })?;

        // Transform thumbnail path
        video.thumbnail_path = self.transform_thumbnail_path(video.thumbnail_path.clone());

        Ok(video)
    }

    pub async fn find_with_metadata(&self, id: &str) -> Result<VideoWithMetadata> {
        let video = self.find_by_id(id).await?;

        // Get tags for this video
        let tags = sqlx::query_scalar::<_, String>(
            "SELECT t.name FROM tags t
             JOIN video_tags vt ON t.id = vt.tag_id
             WHERE vt.video_id = $1"
        )
        .bind(id)
        .fetch_all(&self.db)
        .await
        .map_err(AppError::Database)?;

        // Get people for this video
        let people = sqlx::query_scalar::<_, String>(
            "SELECT p.name FROM people p
             JOIN video_people vp ON p.id = vp.person_id
             WHERE vp.video_id = $1"
        )
        .bind(id)
        .fetch_all(&self.db)
        .await
        .map_err(AppError::Database)?;

        // Get shoeboxes for this video
        let shoeboxes = sqlx::query_scalar::<_, String>(
            "SELECT s.name FROM shoeboxes s
             JOIN video_shoeboxes vs ON s.id = vs.shoebox_id
             WHERE vs.video_id = $1"
        )
        .bind(id)
        .fetch_all(&self.db)
        .await
        .map_err(AppError::Database)?;

        // Note: find_by_id already transforms the thumbnail path

        Ok(VideoWithMetadata {
            video,
            tags,
            people,
            shoeboxes,
        })
    }

    pub async fn create(&self, dto: CreateVideoDto) -> Result<Video> {
        let mut tx = self.db.begin().await.map_err(AppError::Database)?;

        let id = Uuid::new_v4().to_string();
        let now = chrono::Utc::now().naive_utc();

        // Insert video
        sqlx::query(
            "INSERT INTO videos (id, file_path, file_name, title, description, created_date, file_size, thumbnail_path, rating, duration, original_file_path, location, event, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::timestamp, $15::timestamp)"
        )
        .bind(&id)
        .bind(&dto.file_path)
        .bind(&dto.file_name)
        .bind(&dto.title)
        .bind(&dto.description)
        .bind(&dto.created_date)
        .bind(dto.file_size)
        .bind(&dto.thumbnail_path)
        .bind(dto.rating)
        .bind(dto.duration)
        .bind(&dto.original_file_path)
        .bind(&dto.location)
        .bind(&dto.event)
        .bind(now)
        .bind(now)
        .execute(&mut *tx)
        .await
        .map_err(AppError::Database)?;

        // Add tags
        for tag_name in &dto.tags {
            let tag_id = self.tag_service.find_or_create_by_name(tag_name, &mut tx).await?;

            sqlx::query("INSERT INTO video_tags (video_id, tag_id, created_at) VALUES ($1, $2, $3::timestamp)")
                .bind(&id)
                .bind(&tag_id)
                .bind(now)
                .execute(&mut *tx)
                .await
                .map_err(AppError::Database)?;
        }

        // Add people
        for person_name in &dto.people {
            let person_id = self.person_service.find_or_create_by_name(person_name, &mut tx).await?;

            sqlx::query("INSERT INTO video_people (video_id, person_id, created_at) VALUES ($1, $2, $3::timestamp)")
                .bind(&id)
                .bind(&person_id)
                .bind(now)
                .execute(&mut *tx)
                .await
                .map_err(AppError::Database)?;
        }

        // Add shoeboxes
        for shoebox_name in &dto.shoeboxes {
            let shoebox_id = self.shoebox_service.find_or_create_by_name(shoebox_name, None, &mut tx).await?;

            sqlx::query("INSERT INTO video_shoeboxes (video_id, shoebox_id, created_at) VALUES ($1, $2, $3::timestamp)")
                .bind(&id)
                .bind(&shoebox_id)
                .bind(now)
                .execute(&mut *tx)
                .await
                .map_err(AppError::Database)?;
        }

        tx.commit().await.map_err(AppError::Database)?;

        // Return the created video (find_by_id already transforms the thumbnail path)
        self.find_by_id(&id).await
    }

    pub async fn update(&self, id: &str, dto: UpdateVideoDto) -> Result<Video> {
        let mut tx = self.db.begin().await.map_err(AppError::Database)?;

        // Check if video exists first so an unknown id stays a 404 even with a bad Note.
        let _video = self.find_by_id(id).await?;
        if let Some(description) = &dto.description {
            validate_note(description).map_err(note_bad_request)?;
        }
        let now = chrono::Utc::now().naive_utc();

        // Update video fields
        let mut query = "UPDATE videos SET updated_at = $1::timestamp".to_string();
        let mut params: Vec<String> = vec![now.to_string()];
        let mut param_count = 1;

        if let Some(title) = &dto.title {
            param_count += 1;
            query.push_str(&format!(", title = ${}", param_count));
            params.push(title.clone());
        }

        if let Some(description) = &dto.description {
            param_count += 1;
            query.push_str(&format!(", description = ${}", param_count));
            params.push(description.clone());
        }

        if let Some(rating) = dto.rating {
            param_count += 1;
            query.push_str(&format!(", rating = ${}::integer", param_count));
            params.push(rating.to_string());
        }

        if let Some(location) = &dto.location {
            param_count += 1;
            query.push_str(&format!(", location = ${}", param_count));
            params.push(location.clone());
        }

        if let Some(event) = &dto.event {
            param_count += 1;
            query.push_str(&format!(", event = ${}", param_count));
            params.push(event.clone());
        }

        param_count += 1;
        query.push_str(&format!(" WHERE id = ${}", param_count));
        params.push(id.to_string());

        let mut query_builder = sqlx::query(&query);
        for param in params {
            query_builder = query_builder.bind(param);
        }

        query_builder
            .execute(&mut *tx)
            .await
            .map_err(AppError::Database)?;

        // Update tags if provided
        if let Some(tags) = &dto.tags {
            // Remove existing tags
            sqlx::query("DELETE FROM video_tags WHERE video_id = $1")
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(AppError::Database)?;

            // Add new tags
            for tag_name in tags {
                let tag_id = self.tag_service.find_or_create_by_name(tag_name, &mut tx).await?;

                sqlx::query("INSERT INTO video_tags (video_id, tag_id, created_at) VALUES ($1, $2, $3::timestamp)")
                    .bind(id)
                    .bind(&tag_id)
                    .bind(now)
                    .execute(&mut *tx)
                    .await
                    .map_err(AppError::Database)?;
            }
        }

        // Update people if provided
        if let Some(people) = &dto.people {
            // Remove existing people
            sqlx::query("DELETE FROM video_people WHERE video_id = $1")
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(AppError::Database)?;

            // Add new people
            for person_name in people {
                let person_id = self.person_service.find_or_create_by_name(person_name, &mut tx).await?;

                sqlx::query("INSERT INTO video_people (video_id, person_id, created_at) VALUES ($1, $2, $3::timestamp)")
                    .bind(id)
                    .bind(&person_id)
                    .bind(now)
                    .execute(&mut *tx)
                    .await
                    .map_err(AppError::Database)?;
            }
        }

        // Update shoeboxes if provided
        if let Some(shoeboxes) = &dto.shoeboxes {
            // Remove existing shoeboxes
            sqlx::query("DELETE FROM video_shoeboxes WHERE video_id = $1")
                .bind(id)
                .execute(&mut *tx)
                .await
                .map_err(AppError::Database)?;

            // Add new shoeboxes
            for shoebox_name in shoeboxes {
                let shoebox_id = self.shoebox_service.find_or_create_by_name(shoebox_name, None, &mut tx).await?;

                sqlx::query("INSERT INTO video_shoeboxes (video_id, shoebox_id, created_at) VALUES ($1, $2, $3::timestamp)")
                    .bind(id)
                    .bind(&shoebox_id)
                    .bind(now)
                    .execute(&mut *tx)
                    .await
                    .map_err(AppError::Database)?;
            }
        }

        tx.commit().await.map_err(AppError::Database)?;

        // Return the updated video (find_by_id already transforms the thumbnail path)
        self.find_by_id(id).await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn update_technical_metadata(&self, id: &str, file_size: Option<i64>, duration: Option<i64>, created_date: Option<String>, thumbnail_path: Option<String>, original_file_path: Option<String>, exif_data: Option<serde_json::Value>) -> Result<Video> {
        let mut tx = self.db.begin().await.map_err(AppError::Database)?;

        // Check if video exists
        let _video = self.find_by_id(id).await?;
        let now = chrono::Utc::now().naive_utc();

        // Update video fields
        let mut query = "UPDATE videos SET updated_at = $1::timestamp".to_string();
        let mut params: Vec<String> = vec![now.to_string()];
        let mut param_count = 1;

        if let Some(size) = file_size {
            param_count += 1;
            query.push_str(&format!(", file_size = ${}::bigint", param_count));
            params.push(size.to_string());
        }

        if let Some(dur) = duration {
            param_count += 1;
            query.push_str(&format!(", duration = ${}::bigint", param_count));
            params.push(dur.to_string());
        }

        if let Some(date) = &created_date {
            param_count += 1;
            query.push_str(&format!(", created_date = ${}", param_count));
            params.push(date.clone());
        }

        if let Some(thumb) = &thumbnail_path {
            param_count += 1;
            query.push_str(&format!(", thumbnail_path = ${}", param_count));
            params.push(thumb.clone());
        }

        if let Some(orig) = &original_file_path {
            param_count += 1;
            query.push_str(&format!(", original_file_path = ${}", param_count));
            params.push(orig.clone());
        }

        if let Some(exif) = &exif_data {
            param_count += 1;
            query.push_str(&format!(", exif_data = ${}::jsonb", param_count));
            params.push(exif.to_string());
        }

        param_count += 1;
        query.push_str(&format!(" WHERE id = ${}", param_count));
        params.push(id.to_string());

        info!("Executing query: {} with params: {:?}", query, params);

        let mut query_builder = sqlx::query(&query);
        for param in params {
            query_builder = query_builder.bind(param);
        }

        query_builder
            .execute(&mut *tx)
            .await
            .map_err(AppError::Database)?;

        tx.commit().await.map_err(AppError::Database)?;

        // Return the updated video (find_by_id already transforms the thumbnail path)
        self.find_by_id(id).await
    }

    pub async fn add_to_default_shoebox(&self, video_id: &str, default_shoebox: &str) -> Result<()> {
        info!("Adding video {} to default shoebox: {}", video_id, default_shoebox);

        // Start a transaction
        let mut tx = self.db.begin().await.map_err(AppError::Database)?;

        // Find or create the shoebox
        let shoebox_id = self.shoebox_service.find_or_create_by_name(default_shoebox, None, &mut tx).await?;

        // Commit the transaction
        tx.commit().await.map_err(AppError::Database)?;

        // Add the video to the shoebox
        self.shoebox_service.add_video_to_shoebox(video_id, &shoebox_id).await?;

        info!("Successfully added video {} to default shoebox: {}", video_id, default_shoebox);
        Ok(())
    }

    pub async fn delete(&self, id: &str) -> Result<()> {
        let video = self.find_by_id(id).await?;

        // Delete the video record
        sqlx::query("DELETE FROM videos WHERE id = $1")
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(AppError::Database)?;

        // Delete the thumbnail if it exists
        if let Some(thumbnail_path) = video.thumbnail_path {
            if let Err(e) = self.thumbnail_service.delete_thumbnail(&thumbnail_path).await {
                error!("Failed to delete thumbnail: {}", e);
                // Continue with deletion even if thumbnail deletion fails
            }
        }

        info!("Deleted video: {}", id);
        Ok(())
    }

    pub async fn bulk_update(&self, video_ids: Vec<String>, update_dto: UpdateVideoDto) -> Result<Vec<Video>> {
        let mut updated_videos = Vec::new();

        for id in video_ids {
            match self.update(&id, update_dto.clone()).await {
                Ok(video) => updated_videos.push(video),
                Err(e) => {
                    error!("Failed to update video {}: {}", id, e);
                    // Continue with other videos even if one fails
                }
            }
        }

        Ok(updated_videos)
    }

    /// Find all missing videos (files that no longer exist on disk)
    pub async fn find_missing(&self, limit: i64, offset: i64) -> Result<Vec<VideoWithMetadata>> {
        let mut videos = sqlx::query_as::<_, Video>(
            "SELECT id, file_path, file_name, title, description, created_date, file_size,
                    thumbnail_path, rating, duration, original_file_path, exif_data, location,
                    event, missing, reviewed_at, is_best, discarded_at, hidden_override,
                    local_date, created_at, updated_at
             FROM videos WHERE missing = TRUE ORDER BY updated_at DESC LIMIT $1 OFFSET $2"
        )
        .bind(limit)
        .bind(offset)
        .fetch_all(&self.db)
        .await
        .map_err(AppError::Database)?;

        for video in &mut videos {
            video.thumbnail_path = self.transform_thumbnail_path(video.thumbnail_path.clone());
        }

        // Fetch metadata for each video
        let mut results = Vec::new();
        for video in videos {
            let tags = sqlx::query_scalar::<_, String>(
                "SELECT t.name FROM tags t JOIN video_tags vt ON t.id = vt.tag_id WHERE vt.video_id = $1"
            )
            .bind(&video.id)
            .fetch_all(&self.db)
            .await
            .map_err(AppError::Database)?;

            let people = sqlx::query_scalar::<_, String>(
                "SELECT p.name FROM people p JOIN video_people vp ON p.id = vp.person_id WHERE vp.video_id = $1"
            )
            .bind(&video.id)
            .fetch_all(&self.db)
            .await
            .map_err(AppError::Database)?;

            let shoeboxes = sqlx::query_scalar::<_, String>(
                "SELECT s.name FROM shoeboxes s JOIN video_shoeboxes vs ON s.id = vs.shoebox_id WHERE vs.video_id = $1"
            )
            .bind(&video.id)
            .fetch_all(&self.db)
            .await
            .map_err(AppError::Database)?;

            results.push(VideoWithMetadata {
                video,
                tags,
                people,
                shoeboxes,
            });
        }

        Ok(results)
    }

    /// Update a video's file path and clear the missing flag if the file exists
    pub async fn update_file_path(&self, id: &str, new_path: String) -> Result<Video> {
        let now = chrono::Utc::now().naive_utc();
        let file_exists = std::path::Path::new(&new_path).exists();

        sqlx::query(
            "UPDATE videos SET file_path = $1, missing = $2, updated_at = $3::timestamp WHERE id = $4"
        )
        .bind(&new_path)
        .bind(!file_exists)
        .bind(now)
        .bind(id)
        .execute(&self.db)
        .await
        .map_err(AppError::Database)?;

        info!("Updated file path for video {} to {} (exists: {})", id, new_path, file_exists);
        self.find_by_id(id).await
    }

    /// Bulk delete videos by ID
    pub async fn bulk_delete(&self, ids: Vec<String>) -> Result<usize> {
        let mut count = 0;
        for id in &ids {
            if let Err(e) = self.delete(id).await {
                error!("Failed to delete video {}: {}", id, e);
            } else {
                count += 1;
            }
        }
        Ok(count)
    }

    /// Mark a video as missing (file no longer exists on disk)
    pub async fn mark_missing(&self, id: &str) -> Result<()> {
        let now = chrono::Utc::now().naive_utc();
        sqlx::query("UPDATE videos SET missing = TRUE, updated_at = $1::timestamp WHERE id = $2")
            .bind(now)
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(AppError::Database)?;
        Ok(())
    }

    /// Get all non-missing video IDs and file paths
    pub async fn find_non_missing(&self) -> Result<Vec<(String, String)>> {
        let rows = sqlx::query_as::<_, (String, String)>(
            "SELECT id, file_path FROM videos WHERE missing = FALSE"
        )
        .fetch_all(&self.db)
        .await
        .map_err(AppError::Database)?;
        Ok(rows)
    }

    /// Search configured media source paths for a file matching the given filename.
    /// If found, returns a FileSuggestion with metadata comparison against the DB record.
    pub async fn find_suggestion_for_file(
        &self,
        file_name: &str,
        source_paths: &[crate::config::MediaPathConfig],
        db_duration: Option<i64>,
        db_file_size: Option<i64>,
        db_created_date: Option<String>,
    ) -> Option<FileSuggestion> {
        // Use spawn_blocking to avoid blocking the tokio runtime for directory walks
        let file_name = file_name.to_string();
        let source_paths = source_paths.to_vec();

        let candidate = task::spawn_blocking(move || {
            // Walk all source paths looking for a file with the same name
            for path_config in &source_paths {
                let path = std::path::Path::new(&path_config.path);
                if !path.exists() {
                    continue;
                }

                for entry in walkdir::WalkDir::new(path).follow_links(true).into_iter().filter_map(|e| e.ok()) {
                    let entry_path = entry.path();
                    if entry_path.is_file()
                        && entry_path.file_name()
                            .map(|f| f.to_string_lossy() == file_name)
                            .unwrap_or(false)
                    {
                        let candidate_path = entry_path.to_string_lossy().to_string();
                        info!("Found candidate suggestion for '{}': {}", file_name, candidate_path);
                        return Some(candidate_path);
                    }
                }
            }
            None
        })
        .await
        .ok()
        .flatten();

        #[allow(clippy::question_mark)]
        let Some(candidate_path) = candidate else {
            return None;
        };

        // Now gather metadata for the candidate file (async for ffprobe calls)
        let file_size = fs::metadata(&candidate_path)
            .await
            .ok()
            .map(|m| m.len() as i64);

        let duration = Self::get_video_duration(&candidate_path).await;
        let created_date = Self::get_video_creation_date(&candidate_path).await;

        // Compare metadata with DB record
        let duration_match = match (db_duration, duration) {
            (Some(db), Some(cand)) => Some(db == cand),
            _ => None,
        };

        let file_size_match = match (db_file_size, file_size) {
            (Some(db), Some(cand)) => Some(db == cand),
            _ => None,
        };

        let created_date_match = match (db_created_date, created_date.clone()) {
            (Some(db), Some(cand)) => {
                // Parse both dates and compare as Utc
                let parse_date = |s: &str| -> Option<chrono::DateTime<chrono::Utc>> {
                    chrono::DateTime::parse_from_rfc3339(s)
                        .ok()
                        .map(|dt| dt.with_timezone(&chrono::Utc))
                        .or_else(|| {
                            chrono::NaiveDate::parse_from_str(s, "%Y-%m-%d")
                                .ok()
                                .map(|d| d.and_time(chrono::NaiveTime::MIN).and_utc())
                        })
                };

                match (parse_date(&db), parse_date(&cand)) {
                    (Some(db_dt), Some(cand_dt)) => {
                        let diff = (db_dt.timestamp() - cand_dt.timestamp()).abs();
                        Some(diff <= 86400) // Within 1 day
                    }
                    _ => None,
                }
            }
            _ => None,
        };

        Some(FileSuggestion {
            candidate_path,
            duration,
            file_size,
            created_date,
            duration_match,
            file_size_match,
            created_date_match,
        })
    }

    // Get video duration using FFprobe (duplicated from scanner for use in suggestions)
    async fn get_video_duration(path: &str) -> Option<i64> {
        let output = match tokio::process::Command::new("ffprobe")
            .arg("-v")
            .arg("error")
            .arg("-show_entries")
            .arg("format=duration")
            .arg("-of")
            .arg("default=noprint_wrappers=1:nokey=1")
            .arg(path)
            .output()
            .await
        {
            Ok(output) => output,
            Err(_) => return None,
        };

        if !output.status.success() {
            return None;
        }

        let stdout = String::from_utf8_lossy(&output.stdout);
        let duration_str = stdout.trim();
        if duration_str.is_empty() {
            return None;
        }

        match duration_str.parse::<f64>() {
            Ok(duration_seconds) => Some((duration_seconds * 1000.0) as i64),
            Err(_) => None,
        }
    }

    // Extract creation date from video file using FFprobe (from scanner)
    async fn get_video_creation_date(path: &str) -> Option<String> {
        let possible_tags = [
            "creation_time",
            "com.apple.quicktime.creationdate",
            "date",
            "com.apple.quicktime.createdate",
        ];

        for tag in &possible_tags {
            let output = match tokio::process::Command::new("ffprobe")
                .arg("-v")
                .arg("error")
                .arg("-show_entries")
                .arg(format!("format_tags={tag}"))
                .arg("-of")
                .arg("default=noprint_wrappers=1:nokey=1")
                .arg(path)
                .output()
                .await
            {
                Ok(output) => output,
                Err(_) => continue,
            };

            if !output.status.success() {
                continue;
            }

            let stdout = String::from_utf8_lossy(&output.stdout);
            let creation_time = stdout.trim();
            if creation_time.is_empty() {
                continue;
            }

            let date_formats = [
                "%Y-%m-%dT%H:%M:%S%.fZ",
                "%Y-%m-%d %H:%M:%S",
                "%Y:%m:%d %H:%M:%S",
                "%Y-%m-%dT%H:%M:%S%z",
                "%Y-%m-%d",
            ];

            for format in &date_formats {
                if let Ok(dt) = chrono::NaiveDateTime::parse_from_str(creation_time, format) {
                    let datetime = chrono::DateTime::<chrono::Utc>::from_naive_utc_and_offset(dt, chrono::Utc);
                    return Some(datetime.to_rfc3339());
                }
                if let Ok(dt) = chrono::DateTime::parse_from_str(creation_time, format) {
                    return Some(dt.with_timezone(&chrono::Utc).to_rfc3339());
                }
            }
        }

        None
    }

    pub async fn search(&self, params: VideoSearchParams) -> Result<Vec<VideoWithMetadata>> {
        let mut conditions = Vec::<String>::new();
        let mut query_params = Vec::new();
        let mut param_count = 0;

        // Base query
        let mut query = "
            SELECT v.id, v.file_path, v.file_name, v.title, v.description, v.created_date,
                   v.file_size, v.thumbnail_path, v.rating, v.duration, v.original_file_path,
                   v.exif_data, v.location, v.event, v.missing, v.reviewed_at, v.is_best,
                   v.discarded_at, v.hidden_override, v.local_date, v.created_at, v.updated_at,
                   string_agg(DISTINCT t.name, ',') as tags,
                   string_agg(DISTINCT p.name, ',') as people,
                   string_agg(DISTINCT s.name, ',') as shoeboxes
            FROM videos v
            LEFT JOIN video_tags vt ON v.id = vt.video_id
            LEFT JOIN tags t ON vt.tag_id = t.id
            LEFT JOIN video_people vp ON v.id = vp.video_id
            LEFT JOIN people p ON vp.person_id = p.id
            LEFT JOIN video_shoeboxes vs ON v.id = vs.video_id
            LEFT JOIN shoeboxes s ON vs.shoebox_id = s.id
        ".to_string();

        // Add search conditions
        // Thrown-out clips stay out unless the caller asks for them (D4.5).
        param_count += 1;
        conditions.push(format!(
            "(v.discarded_at IS NOT NULL) = ${}::boolean",
            param_count
        ));
        query_params.push(params.discarded.unwrap_or(false).to_string());

        if let Some(search_query) = &params.query {
            param_count += 1;
            let title_param = format!("${}", param_count);
            param_count += 1;
            let desc_param = format!("${}", param_count);
            param_count += 1;
            let tag_param = format!("${}", param_count);
            param_count += 1;
            let person_param = format!("${}", param_count);

            conditions.push(format!("(v.title LIKE {title_param} OR v.description LIKE {desc_param} OR t.name LIKE {tag_param} OR p.name LIKE {person_param})"));
            let like_param = format!("%{search_query}%");
            query_params.push(like_param.clone());
            query_params.push(like_param.clone());
            query_params.push(like_param.clone());
            query_params.push(like_param);
        }

        if let Some(tags) = &params.tags {
            if !tags.is_empty() {
                // For each tag, we need a separate subquery to ensure ALL tags are present
                for tag in tags {
                    param_count += 1;
                    let condition = format!("v.id IN (
                        SELECT video_id FROM video_tags
                        JOIN tags ON video_tags.tag_id = tags.id
                        WHERE tags.name = ${}
                    )", param_count);
                    conditions.push(condition);
                    query_params.push(tag.clone());
                }
            }
        }

        if let Some(people) = &params.people {
            if !people.is_empty() {
                // For each person, we need a separate subquery to ensure ALL people are present
                for person in people {
                    param_count += 1;
                    let condition = format!("v.id IN (
                        SELECT video_id FROM video_people
                        JOIN people ON video_people.person_id = people.id
                        WHERE people.name = ${}
                    )", param_count);
                    conditions.push(condition);
                    query_params.push(person.clone());
                }
            }
        }

        if let Some(shoeboxes) = &params.shoeboxes {
            if !shoeboxes.is_empty() {
                // For each shoebox, we need a separate subquery to ensure ALL shoeboxes are present
                for shoebox in shoeboxes {
                    param_count += 1;
                    let condition = format!("v.id IN (
                        SELECT video_id FROM video_shoeboxes
                        JOIN shoeboxes ON video_shoeboxes.shoebox_id = shoeboxes.id
                        WHERE shoeboxes.name = ${}
                    )", param_count);
                    conditions.push(condition);
                    query_params.push(shoebox.clone());
                }
            }
        }

        if let Some(rating) = params.rating {
            param_count += 1;
            conditions.push(format!("v.rating >= ${}::integer", param_count));
            query_params.push(rating.to_string());
        }

        if let Some(location) = &params.location {
            param_count += 1;
            conditions.push(format!("v.location LIKE ${}", param_count));
            query_params.push(format!("%{}%", location));
        }

        if let Some(event) = &params.event {
            param_count += 1;
            conditions.push(format!("v.event LIKE ${}", param_count));
            query_params.push(format!("%{}%", event));
        }

        if let Some(true) = params.unreviewed {
            conditions.push("(v.rating IS NULL AND v.description IS NULL AND v.location IS NULL AND v.event IS NULL AND NOT EXISTS (SELECT 1 FROM video_tags WHERE video_id = v.id) AND NOT EXISTS (SELECT 1 FROM video_people WHERE video_id = v.id))".to_string());
        }

        if let Some(missing) = params.missing {
            param_count += 1;
            conditions.push(format!("v.missing = ${}::boolean", param_count));
            query_params.push(missing.to_string());
        }

        if let Some(start_date) = &params.start_date {
            param_count += 1;
            conditions.push(format!("date(v.created_date) >= date(${}) ", param_count));
            query_params.push(start_date.clone());
        }

        if let Some(end_date) = &params.end_date {
            param_count += 1;
            conditions.push(format!("date(v.created_date) <= date(${}) ", param_count));
            query_params.push(end_date.clone());
        }

        if let Some(min_duration) = params.min_duration {
            // Convert from seconds to milliseconds
            let min_duration_ms = min_duration * 1000;
            param_count += 1;
            conditions.push(format!("v.duration >= ${}::bigint", param_count));
            query_params.push(min_duration_ms.to_string());
        }

        if let Some(max_duration) = params.max_duration {
            // Convert from seconds to milliseconds
            let max_duration_ms = max_duration * 1000;
            param_count += 1;
            conditions.push(format!("v.duration <= ${}::bigint", param_count));
            query_params.push(max_duration_ms.to_string());
        }

        // Add WHERE clause if conditions exist
        if !conditions.is_empty() {
            query.push_str(" WHERE ");
            query.push_str(&conditions.join(" AND "));
        }

        // Add GROUP BY clause
        query.push_str(" GROUP BY v.id");

        // Add ORDER BY clause
        if let Some(sort_by) = &params.sort_by {
            let order = params.sort_order.as_deref().unwrap_or("ASC");
            let order = if order.to_uppercase() == "DESC" { "DESC" } else { "ASC" };

            match sort_by.as_str() {
                "duration" => query.push_str(&format!(" ORDER BY v.duration {order}")),
                "title" => query.push_str(&format!(" ORDER BY v.title {order}")),
                "rating" => query.push_str(&format!(" ORDER BY v.rating {order}")),
                "file_size" => query.push_str(&format!(" ORDER BY v.file_size {order}")),
                "created_date" => query.push_str(&format!(" ORDER BY to_timestamp(v.created_date, 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') {order}")),
                _ => query.push_str(" ORDER BY v.created_date DESC"),
            }
        } else {
            query.push_str(" ORDER BY to_timestamp(v.created_date, 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') DESC");
        }

        if let Some(limit) = params.limit {
            param_count += 1;
            query.push_str(&format!(" LIMIT ${}::integer", param_count));
            query_params.push(limit.to_string());
        } else {
            query.push_str(" LIMIT 100"); // Default limit
        }

        if let Some(offset) = params.offset {
            param_count += 1;
            query.push_str(&format!(" OFFSET ${}::bigint", param_count));
            query_params.push(offset.to_string());
        }

        // Execute query
        let mut query_builder = sqlx::query(&query);
        for param in query_params {
            query_builder = query_builder.bind(param);
        }

        let rows = query_builder
            .fetch_all(&self.db)
            .await
            .map_err(AppError::Database)?;

        // Convert rows to VideoWithMetadata
        let mut results = Vec::new();
        for row in rows {
            let id: String = row.get("id");
            let mut video = Video {
                id: id.clone(),
                file_path: row.get("file_path"),
                file_name: row.get("file_name"),
                title: row.get("title"),
                description: row.get("description"),
                created_date: row.get("created_date"),
                file_size: row.get("file_size"),
                thumbnail_path: row.get("thumbnail_path"),
                rating: row.get("rating"),
                duration: row.get("duration"),
                original_file_path: row.get("original_file_path"),
                exif_data: row.get("exif_data"),
                location: row.get("location"),
                event: row.get("event"),
                missing: row.get("missing"),
                reviewed_at: row.get("reviewed_at"),
                is_best: row.get("is_best"),
                discarded_at: row.get("discarded_at"),
                hidden_override: row.get("hidden_override"),
                local_date: row.get("local_date"),
                created_at: row.get("created_at"),
                updated_at: row.get("updated_at"),
            };

            // Transform thumbnail path
            video.thumbnail_path = self.transform_thumbnail_path(video.thumbnail_path.clone());

            let tags_str: Option<String> = row.get("tags");
            let tags = tags_str
                .map(|s| s.split(',').map(|t| t.to_string()).collect())
                .unwrap_or_default();

            let people_str: Option<String> = row.get("people");
            let people = people_str
                .map(|s| s.split(',').map(|p| p.to_string()).collect())
                .unwrap_or_default();

            let shoeboxes_str: Option<String> = row.get("shoeboxes");
            let shoeboxes = shoeboxes_str
                .map(|s| s.split(',').map(|sb| sb.to_string()).collect())
                .unwrap_or_default();

            results.push(VideoWithMetadata {
                video,
                tags,
                people,
                shoeboxes,
            });
        }

        Ok(results)
    }

    /// Look up the D4.1 clip shape. An unknown id is 404.
    pub async fn find_clip_by_id(&self, id: &str) -> Result<Clip> {
        let video = self.find_by_id(id).await?;
        self.clip_from_video(video).await
    }

    /// Build the D4.1 clip shape for a stored video.
    async fn clip_from_video(&self, video: Video) -> Result<Clip> {
        let boxes = sqlx::query_as::<_, BoxRef>(
            "SELECT s.id, s.name
             FROM shoeboxes s
             JOIN video_shoeboxes vs ON s.id = vs.shoebox_id
             WHERE vs.video_id = $1
             ORDER BY s.name",
        )
        .bind(&video.id)
        .fetch_all(&self.db)
        .await
        .map_err(AppError::Database)?;

        let events = sqlx::query_as::<_, EventRef>(
            "SELECT e.id, e.name
             FROM events e
             WHERE $1 BETWEEN e.first_day AND e.last_day
             ORDER BY e.first_day, e.name",
        )
        .bind(video.local_date)
        .fetch_all(&self.db)
        .await
        .map_err(AppError::Database)?;

        let time_of_day = clip_time_of_day(video.created_date.as_deref());
        let is_short = clip_is_short(video.duration, video.hidden_override);

        Ok(Clip {
            id: video.id,
            file_name: video.file_name,
            title: video.title,
            description: video.description,
            created_date: video.created_date,
            duration: video.duration,
            thumbnail_path: video.thumbnail_path,
            original_file_path: video.original_file_path,
            rating: video.rating,
            local_date: video.local_date,
            time_of_day,
            is_best: video.is_best,
            reviewed_at: video.reviewed_at,
            discarded_at: video.discarded_at,
            hidden_override: video.hidden_override,
            is_short,
            boxes,
            events,
        })
    }

    /// Mark or unmark Best. Both set reviewed_at when it is still NULL (D4.3).
    pub async fn set_best(&self, id: &str, is_best: bool) -> Result<Clip> {
        let result = sqlx::query(SET_BEST_SQL)
            .bind(is_best)
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(AppError::Database)?;

        ensure_row_changed(id, result.rows_affected())?;
        self.find_clip_by_id(id).await
    }

    /// Throw out a clip. Only the decision columns change; the file is untouched.
    pub async fn discard(&self, id: &str) -> Result<Clip> {
        let result = sqlx::query(DISCARD_SQL)
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(AppError::Database)?;

        ensure_row_changed(id, result.rows_affected())?;
        self.find_clip_by_id(id).await
    }

    /// Restore a thrown out clip. Nothing but discarded_at changes (D4.3).
    pub async fn restore(&self, id: &str) -> Result<Clip> {
        let result = sqlx::query(RESTORE_SQL)
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(AppError::Database)?;

        ensure_row_changed(id, result.rows_affected())?;
        self.find_clip_by_id(id).await
    }

    /// Mark a clip reviewed (`reviewed = true`) or undo it (`false`).
    pub async fn set_reviewed(&self, id: &str, reviewed: bool) -> Result<Clip> {
        let result = if reviewed {
            sqlx::query(MARK_REVIEWED_SQL)
                .bind(id)
                .execute(&self.db)
                .await
        } else {
            sqlx::query(UNMARK_REVIEWED_SQL)
                .bind(id)
                .execute(&self.db)
                .await
        }
        .map_err(AppError::Database)?;

        ensure_row_changed(id, result.rows_affected())?;
        self.find_clip_by_id(id).await
    }

    /// Set the short-clip override flag (D4.3).
    pub async fn set_hidden_override(&self, id: &str, hidden_override: bool) -> Result<Clip> {
        let result = sqlx::query(SET_HIDDEN_OVERRIDE_SQL)
            .bind(hidden_override)
            .bind(id)
            .execute(&self.db)
            .await
            .map_err(AppError::Database)?;

        ensure_row_changed(id, result.rows_affected())?;
        self.find_clip_by_id(id).await
    }

    /// Restore a whole saved clip state in one transaction (D4.3 undo).
    pub async fn set_state(&self, id: &str, state: ClipStateUpdate) -> Result<Clip> {
        let mut tx = self.db.begin().await.map_err(AppError::Database)?;

        // Lock and check the row first so an unknown id stays a 404 even with a bad Note.
        let existing = sqlx::query("SELECT id FROM videos WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(AppError::Database)?;
        if existing.is_none() {
            return Err(video_not_found(id));
        }

        if let Some(note) = state.note.as_deref() {
            validate_note(note).map_err(note_bad_request)?;
        }

        let now = Utc::now();

        sqlx::query(SET_STATE_SQL)
            .bind(state.is_best)
            .bind(&state.note)
            .bind(state.discarded)
            .bind(now)
            .bind(state.reviewed_at)
            .bind(now.naive_utc())
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(AppError::Database)?;

        // The saved state is the full Box set, so replace the links.
        sqlx::query("DELETE FROM video_shoeboxes WHERE video_id = $1")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(AppError::Database)?;

        for box_id in &state.box_ids {
            sqlx::query(
                "INSERT INTO video_shoeboxes (video_id, shoebox_id, created_at)
                 VALUES ($1, $2, $3::timestamp)
                 ON CONFLICT DO NOTHING",
            )
            .bind(id)
            .bind(box_id)
            .bind(now.naive_utc())
            .execute(&mut *tx)
            .await
            .map_err(AppError::Database)?;
        }

        tx.commit().await.map_err(AppError::Database)?;

        self.find_clip_by_id(id).await
    }

    /// Throw out every listed clip that exists and return the affected count.
    pub async fn bulk_discard(&self, ids: Vec<String>) -> Result<usize> {
        let result = sqlx::query(BULK_DISCARD_SQL)
            .bind(ids)
            .execute(&self.db)
            .await
            .map_err(AppError::Database)?;

        Ok(result.rows_affected() as usize)
    }
}

/// The short-clip setting until the settings store exists (D2.5 default).
const DEFAULT_SHORT_CLIP_SECONDS: u32 = 3;

/// Return a 404 when an UPDATE matched no row (an unknown clip id).
fn ensure_row_changed(id: &str, rows_affected: u64) -> Result<()> {
    if rows_affected == 0 {
        return Err(video_not_found(id));
    }
    Ok(())
}

/// Map a clip lookup failure, keeping an unknown id a 404 and other database
/// failures a 500.
fn map_video_lookup_error(id: &str, error: sqlx::Error) -> AppError {
    match error {
        sqlx::Error::RowNotFound => video_not_found(id),
        other => AppError::Database(other),
    }
}

fn video_not_found(id: &str) -> AppError {
    AppError::NotFound(format!("Video not found: {id}"))
}

/// Map the pure Note limit error to a 400 response.
fn note_bad_request(error: NoteError) -> AppError {
    AppError::BadRequest(error.to_string())
}

/// Read the written clock time from a `created_date`, with no zone conversion.
fn clip_time_of_day(created_date: Option<&str>) -> Option<String> {
    let time = created_date?.get(11..16)?;
    chrono::NaiveTime::parse_from_str(time, "%H:%M").ok()?;
    Some(time.to_string())
}

/// D5.4 with the default setting: false for unknown duration or an override.
fn clip_is_short(duration_ms: Option<i64>, hidden_override: bool) -> bool {
    !hidden_override
        && duration_ms.is_some_and(|ms| ms < i64::from(DEFAULT_SHORT_CLIP_SECONDS) * 1000)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{http::StatusCode, response::IntoResponse};
    use serde_json::json;

    fn normalized_sql(sql: &str) -> String {
        sql.split_whitespace().collect::<Vec<_>>().join(" ")
    }

    async fn response_json(response: axum::response::Response) -> serde_json::Value {
        let body = axum::body::to_bytes(response.into_body(), 16 * 1024)
            .await
            .expect("response body");
        serde_json::from_slice(&body).expect("JSON error body")
    }

    #[test]
    fn time_of_day_reads_the_written_clock_time() {
        assert_eq!(
            clip_time_of_day(Some("2026-07-04T18:22:05.000000Z")),
            Some("18:22".to_string())
        );
    }

    #[test]
    fn time_of_day_is_none_without_a_valid_time() {
        assert_eq!(clip_time_of_day(None), None);
        assert_eq!(clip_time_of_day(Some("2026-07-04")), None);
        assert_eq!(clip_time_of_day(Some("not a date")), None);
        assert_eq!(clip_time_of_day(Some("2026-07-04T99:99:00Z")), None);
    }

    #[test]
    fn short_clips_are_under_the_default_setting() {
        assert!(clip_is_short(Some(2_999), false));
        assert!(!clip_is_short(Some(3_000), false));
    }

    #[test]
    fn unknown_duration_and_hidden_override_are_not_short() {
        assert!(!clip_is_short(None, false));
        assert!(!clip_is_short(Some(1_000), true));
    }

    #[test]
    fn note_limit_errors_map_to_bad_requests() {
        let note = "a".repeat(crate::review::state::MAX_NOTE_CHARS + 1);
        let error = validate_note(&note).unwrap_err();

        match note_bad_request(error) {
            AppError::BadRequest(message) => {
                assert!(message.contains("10001"), "{message}");
            }
            other => panic!("expected bad request, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn note_error_maps_to_a_400_json_response() {
        let note = "🦀".repeat(crate::review::state::MAX_NOTE_CHARS + 1);
        let error = validate_note(&note).unwrap_err();
        let response = note_bad_request(error).into_response();

        assert_eq!(response.status(), StatusCode::BAD_REQUEST);
        let body = response_json(response).await;
        assert_eq!(body["error"]["code"], json!(400));
        assert!(
            body["error"]["message"]
                .as_str()
                .unwrap()
                .contains("10001"),
            "{body}"
        );
    }

    #[test]
    fn zero_updated_rows_map_to_a_not_found_error() {
        match ensure_row_changed("missing-clip", 0) {
            Err(AppError::NotFound(message)) => {
                assert!(message.contains("missing-clip"), "{message}");
            }
            other => panic!("expected not found, got {other:?}"),
        }
        assert!(ensure_row_changed("known-clip", 1).is_ok());
    }

    #[tokio::test]
    async fn missing_row_maps_to_a_404_json_response() {
        let error = map_video_lookup_error("missing-clip", sqlx::Error::RowNotFound);

        assert!(matches!(error, AppError::NotFound(_)));
        let response = error.into_response();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);

        let body = response_json(response).await;
        assert_eq!(body["error"]["code"], json!(404));
        assert!(
            body["error"]["message"]
                .as_str()
                .unwrap()
                .contains("missing-clip"),
            "{body}"
        );
    }

    #[test]
    fn other_lookup_failures_stay_http_500() {
        let error = map_video_lookup_error(
            "known-clip",
            sqlx::Error::ColumnNotFound("fake_column".to_string()),
        );

        assert!(matches!(error, AppError::Database(_)));
        assert_eq!(
            error.into_response().status(),
            StatusCode::INTERNAL_SERVER_ERROR
        );
    }

    #[test]
    fn repeated_decisions_keep_the_first_timestamp() {
        for sql in [
            SET_BEST_SQL,
            DISCARD_SQL,
            MARK_REVIEWED_SQL,
            BULK_DISCARD_SQL,
        ] {
            let sql = normalized_sql(sql);
            assert!(
                sql.contains("COALESCE(reviewed_at, now())"),
                "not idempotent: {sql}"
            );
        }
        for sql in [DISCARD_SQL, BULK_DISCARD_SQL] {
            let sql = normalized_sql(sql);
            assert!(
                sql.contains("COALESCE(discarded_at, now())"),
                "not idempotent: {sql}"
            );
        }
    }

    #[test]
    fn discard_sql_changes_only_the_decision_timestamps() {
        let sql = normalized_sql(DISCARD_SQL);

        assert_eq!(
            sql,
            "UPDATE videos SET discarded_at = COALESCE(discarded_at, now()), reviewed_at = COALESCE(reviewed_at, now()) WHERE id = $1"
        );
        for other_column in [
            "file_path",
            "is_best",
            "description",
            "hidden_override",
            "video_shoeboxes",
        ] {
            assert!(
                !sql.contains(other_column),
                "discard changes {other_column}: {sql}"
            );
        }
    }

    #[test]
    fn restore_sql_changes_only_discarded_at() {
        let sql = normalized_sql(RESTORE_SQL);

        assert_eq!(sql, "UPDATE videos SET discarded_at = NULL WHERE id = $1");
        for other_column in [
            "reviewed_at",
            "file_path",
            "is_best",
            "description",
            "hidden_override",
            "video_shoeboxes",
        ] {
            assert!(
                !sql.contains(other_column),
                "restore changes {other_column}: {sql}"
            );
        }
    }

    #[test]
    fn bulk_discard_uses_the_same_idempotent_decision_columns() {
        assert_eq!(
            normalized_sql(BULK_DISCARD_SQL),
            "UPDATE videos SET discarded_at = COALESCE(discarded_at, now()), reviewed_at = COALESCE(reviewed_at, now()) WHERE id = ANY($1::text[])"
        );
    }

    #[test]
    fn default_clip_query_excludes_thrown_out_and_orders_newest() {
        let built = build_clip_list_sql(&VideoFilters::default(), 3);
        let sql = normalized_sql(&built.sql);

        assert!(
            sql.contains("WHERE (v.discarded_at IS NOT NULL) = $1"),
            "{sql}"
        );
        assert!(
            sql.ends_with(
                "ORDER BY v.local_date DESC, v.created_date DESC, v.id DESC LIMIT $2 OFFSET $3"
            ),
            "{sql}"
        );
        assert_eq!(
            built.binds,
            vec![
                ClipListBind::Bool(false),
                ClipListBind::BigInt(100),
                ClipListBind::BigInt(0),
            ]
        );
    }

    #[test]
    fn all_filters_are_combined_with_and_and_bound() {
        let day = NaiveDate::from_ymd_opt(2026, 7, 4).unwrap();
        let filters = VideoFilters {
            r#box: Some(BoxFilter::Id("box-1".to_string())),
            event: Some("event-1".to_string()),
            year: Some(2026),
            day: Some(day),
            best: Some(true),
            hidden: Some(true),
            discarded: true,
            order: VideoOrder::Oldest,
            limit: 25,
            offset: 50,
        };

        let built = build_clip_list_sql(&filters, 3);
        let sql = normalized_sql(&built.sql);

        for fragment in [
            "vs.shoebox_id = $1",
            "e.id = $2",
            "EXTRACT(YEAR FROM v.local_date)::INTEGER = $3",
            "v.local_date = $4",
            "v.is_best = $5",
            "($6 > 0 AND NOT v.hidden_override AND v.duration IS NOT NULL AND v.duration < $6 * 1000)",
            "(v.discarded_at IS NOT NULL) = $7",
            "ORDER BY v.local_date ASC, v.created_date ASC, v.id ASC LIMIT $8 OFFSET $9",
        ] {
            assert!(sql.contains(fragment), "missing {fragment:?} in {sql}");
        }
        assert!(sql.contains(") AND EXISTS"), "filters are not ANDed: {sql}");
        assert_eq!(
            built.binds,
            vec![
                ClipListBind::Text("box-1".to_string()),
                ClipListBind::Text("event-1".to_string()),
                ClipListBind::Integer(2026),
                ClipListBind::Date(day),
                ClipListBind::Bool(true),
                ClipListBind::BigInt(3),
                ClipListBind::Bool(true),
                ClipListBind::BigInt(25),
                ClipListBind::BigInt(50),
            ]
        );
        assert!(!sql.contains("box-1"), "raw filter value in SQL: {sql}");
        assert!(!sql.contains("2026-07-04"), "raw day in SQL: {sql}");
    }

    #[test]
    fn box_none_means_no_box_without_a_bind() {
        let filters = VideoFilters {
            r#box: Some(BoxFilter::None),
            ..VideoFilters::default()
        };

        let built = build_clip_list_sql(&filters, 3);
        let sql = normalized_sql(&built.sql);

        assert!(
            sql.contains(
                "NOT EXISTS (SELECT 1 FROM video_shoeboxes vs WHERE vs.video_id = v.id)"
            ),
            "{sql}"
        );
        assert_eq!(
            built.binds,
            vec![
                ClipListBind::Bool(false),
                ClipListBind::BigInt(100),
                ClipListBind::BigInt(0),
            ]
        );
    }

    #[test]
    fn hidden_false_matches_clips_that_are_not_short() {
        let filters = VideoFilters {
            hidden: Some(false),
            ..VideoFilters::default()
        };

        let built = build_clip_list_sql(&filters, 5);
        let sql = normalized_sql(&built.sql);

        assert!(
            sql.contains(
                "NOT ($1 > 0 AND NOT v.hidden_override AND v.duration IS NOT NULL AND v.duration < $1 * 1000)"
            ),
            "{sql}"
        );
        assert_eq!(
            built.binds,
            vec![
                ClipListBind::BigInt(5),
                ClipListBind::Bool(false),
                ClipListBind::BigInt(100),
                ClipListBind::BigInt(0),
            ]
        );
    }

    #[test]
    fn clip_rows_map_to_the_d41_clip_shape() {
        let row = ClipRow {
            id: "clip-1".to_string(),
            file_name: "CLIP_0001.MP4".to_string(),
            title: None,
            description: Some("Jumped off the fake dock".to_string()),
            created_date: Some("2026-07-04T18:22:05.000000Z".to_string()),
            duration: Some(2_500),
            thumbnail_path: Some("/old/thumb.jpg".to_string()),
            original_file_path: None,
            rating: Some(4),
            local_date: NaiveDate::from_ymd_opt(2026, 7, 4).unwrap(),
            is_best: true,
            reviewed_at: None,
            discarded_at: None,
            hidden_override: false,
        };
        let boxes = vec![BoxRef {
            id: "box-1".to_string(),
            name: "Sample Lake Trip".to_string(),
        }];
        let events = vec![EventRef {
            id: "event-1".to_string(),
            name: "Fake Camp Week".to_string(),
        }];

        let clip = row.into_clip(boxes, events, 3);

        assert_eq!(clip.id, "clip-1");
        assert_eq!(clip.time_of_day.as_deref(), Some("18:22"));
        assert!(clip.is_short);
        assert_eq!(clip.boxes.len(), 1);
        assert_eq!(clip.events[0].name, "Fake Camp Week");
    }
}
