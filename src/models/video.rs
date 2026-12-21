use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use thiserror::Error;
use uuid::Uuid;

/// Which Box a clip list is filtered to (D4.5). `None` is the `box=none`
/// filter, meaning "in no Box" (Loose clips).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BoxFilter {
    Id(String),
    None,
}

/// Clip list ordering (D4.5): by day, then time.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum VideoOrder {
    #[default]
    Newest,
    Oldest,
}

/// The typed form of the `GET /api/videos` query filters (D4.5).
///
/// `box: None` means the query did not filter by Box; `Some(BoxFilter::None)`
/// means `box=none`. `discarded` defaults to false so thrown out clips stay
/// out of the normal list.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VideoFilters {
    pub r#box: Option<BoxFilter>,
    pub event: Option<String>,
    pub year: Option<i32>,
    pub day: Option<NaiveDate>,
    pub best: Option<bool>,
    pub hidden: Option<bool>,
    pub discarded: bool,
    pub order: VideoOrder,
    pub limit: i64,
    pub offset: i64,
}

impl Default for VideoFilters {
    fn default() -> Self {
        Self {
            r#box: None,
            event: None,
            year: None,
            day: None,
            best: None,
            hidden: None,
            discarded: false,
            order: VideoOrder::Newest,
            limit: 100,
            offset: 0,
        }
    }
}

/// Query values as they arrive on the URL, before validation.
///
/// Keeping the raw strings here lets the parser return the same kind of
/// error for every bad value instead of relying on Axum's extractor
/// rejection (D4.5).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct VideoFilterQuery {
    pub r#box: Option<String>,
    pub event: Option<String>,
    pub year: Option<String>,
    pub day: Option<String>,
    pub best: Option<String>,
    pub hidden: Option<String>,
    pub discarded: Option<String>,
    pub order: Option<String>,
    pub limit: Option<String>,
    pub offset: Option<String>,
}

/// A filter value that cannot be represented as its D4.5 type.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum VideoFilterError {
    #[error("invalid box {0:?}: expected a box id or 'none'")]
    BoxId(String),
    #[error("invalid year {0:?}: expected a four-digit year")]
    Year(String),
    #[error("invalid day {0:?}: expected YYYY-MM-DD")]
    Day(String),
    #[error("invalid best {0:?}: expected true or false")]
    Best(String),
    #[error("invalid hidden {0:?}: expected true or false")]
    Hidden(String),
    #[error("invalid discarded {0:?}: expected true or false")]
    Discarded(String),
    #[error("invalid order {0:?}: expected newest or oldest")]
    Order(String),
    #[error("invalid limit {0:?}: expected a whole number")]
    Limit(String),
    #[error("invalid offset {0:?}: expected a whole number")]
    Offset(String),
}

impl VideoFilters {
    /// Validate the raw query values and apply the D4.5 defaults.
    pub fn parse(query: &VideoFilterQuery) -> Result<Self, VideoFilterError> {
        let defaults = Self::default();

        Ok(Self {
            r#box: query.r#box.as_deref().map(parse_box).transpose()?,
            event: query.event.clone(),
            year: query.year.as_deref().map(parse_year).transpose()?,
            day: query.day.as_deref().map(parse_day).transpose()?,
            best: query
                .best
                .as_deref()
                .map(|value| parse_bool(value, VideoFilterError::Best))
                .transpose()?,
            hidden: query
                .hidden
                .as_deref()
                .map(|value| parse_bool(value, VideoFilterError::Hidden))
                .transpose()?,
            discarded: query
                .discarded
                .as_deref()
                .map(|value| parse_bool(value, VideoFilterError::Discarded))
                .transpose()?
                .unwrap_or(defaults.discarded),
            order: query
                .order
                .as_deref()
                .map(parse_order)
                .transpose()?
                .unwrap_or(defaults.order),
            limit: query
                .limit
                .as_deref()
                .map(parse_limit)
                .transpose()?
                .unwrap_or(defaults.limit),
            offset: query
                .offset
                .as_deref()
                .map(parse_offset)
                .transpose()?
                .unwrap_or(defaults.offset),
        })
    }
}

/// Pure query-filter parser used by the video list route.
pub fn parse_video_filters(query: &VideoFilterQuery) -> Result<VideoFilters, VideoFilterError> {
    VideoFilters::parse(query)
}

fn parse_box(value: &str) -> Result<BoxFilter, VideoFilterError> {
    match value {
        "none" => Ok(BoxFilter::None),
        "" => Err(VideoFilterError::BoxId(value.to_string())),
        // Box ids are stored as text (UUIDs in the current schema). Numeric
        // ids are accepted as text too, so old links keep their meaning.
        _ => Ok(BoxFilter::Id(value.to_string())),
    }
}

fn parse_year(value: &str) -> Result<i32, VideoFilterError> {
    let is_four_digits = value.len() == 4 && value.bytes().all(|byte| byte.is_ascii_digit());
    let year = value
        .parse::<i32>()
        .ok()
        .filter(|year| (1000..=9999).contains(year));

    match (is_four_digits, year) {
        (true, Some(year)) => Ok(year),
        _ => Err(VideoFilterError::Year(value.to_string())),
    }
}

fn parse_day(value: &str) -> Result<NaiveDate, VideoFilterError> {
    let bytes = value.as_bytes();
    let has_iso_shape = bytes.len() == 10
        && bytes[..4].iter().all(|byte| byte.is_ascii_digit())
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(|byte| byte.is_ascii_digit())
        && bytes[7] == b'-'
        && bytes[8..].iter().all(|byte| byte.is_ascii_digit());

    if !has_iso_shape {
        return Err(VideoFilterError::Day(value.to_string()));
    }

    NaiveDate::parse_from_str(value, "%Y-%m-%d")
        .map_err(|_| VideoFilterError::Day(value.to_string()))
}

fn parse_bool(
    value: &str,
    error: fn(String) -> VideoFilterError,
) -> Result<bool, VideoFilterError> {
    match value {
        "true" => Ok(true),
        "false" => Ok(false),
        _ => Err(error(value.to_string())),
    }
}

fn parse_order(value: &str) -> Result<VideoOrder, VideoFilterError> {
    match value {
        "newest" => Ok(VideoOrder::Newest),
        "oldest" => Ok(VideoOrder::Oldest),
        _ => Err(VideoFilterError::Order(value.to_string())),
    }
}

fn parse_limit(value: &str) -> Result<i64, VideoFilterError> {
    value
        .parse::<i64>()
        .map_err(|_| VideoFilterError::Limit(value.to_string()))
}

fn parse_offset(value: &str) -> Result<i64, VideoFilterError> {
    value
        .parse::<i64>()
        .map_err(|_| VideoFilterError::Offset(value.to_string()))
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Video {
    pub id: String,
    pub file_path: String,
    pub file_name: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub created_date: Option<String>,
    pub file_size: Option<i64>,
    pub thumbnail_path: Option<String>,
    pub rating: Option<i32>,
    pub duration: Option<i64>,
    pub original_file_path: Option<String>,
    pub exif_data: Option<serde_json::Value>,
    pub location: Option<String>,
    pub event: Option<String>,
    pub missing: bool,
    pub reviewed_at: Option<DateTime<Utc>>,
    pub is_best: bool,
    pub discarded_at: Option<DateTime<Utc>>,
    pub hidden_override: bool,
    pub local_date: NaiveDate,
    pub created_at: chrono::NaiveDateTime,
    pub updated_at: chrono::NaiveDateTime,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoWithMetadata {
    #[serde(flatten)]
    pub video: Video,
    pub tags: Vec<String>,
    pub people: Vec<String>,
    pub shoeboxes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateVideoDto {
    pub file_path: String,
    pub file_name: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub created_date: Option<String>,
    pub file_size: Option<i64>,
    pub thumbnail_path: Option<String>,
    pub duration: Option<i64>,
    pub original_file_path: Option<String>,
    pub exif_data: Option<serde_json::Value>,
    pub location: Option<String>,
    pub event: Option<String>,
    pub tags: Vec<String>,
    pub shoeboxes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateVideoDto {
    pub title: Option<String>,
    pub description: Option<String>,
    pub location: Option<String>,
    pub event: Option<String>,
    pub tags: Option<Vec<String>>,
    pub shoeboxes: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BulkUpdateVideoDto {
    pub video_ids: Vec<String>,
    pub update: UpdateVideoDto,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VideoSearchParams {
    pub query: Option<String>,
    pub tags: Option<Vec<String>>,
    pub shoeboxes: Option<Vec<String>>,
    pub location: Option<String>,
    pub event: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
    pub missing: Option<bool>,
    pub sort_by: Option<String>,
    pub sort_order: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub min_duration: Option<i64>,
    pub max_duration: Option<i64>,
    /// Thrown out (true) or not (false); defaults to false (D4.5).
    pub discarded: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileSuggestion {
    pub candidate_path: String,
    pub duration: Option<i64>,
    pub file_size: Option<i64>,
    pub created_date: Option<String>,
    /// None means we can't compare (candidate has no value for this field)
    pub duration_match: Option<bool>,
    /// None means we can't compare (candidate has no value for this field)
    pub file_size_match: Option<bool>,
    /// None means we can't compare (candidate has no value for this field)
    pub created_date_match: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MissingVideoWithSuggestions {
    #[serde(flatten)]
    pub video: Video,
    pub tags: Vec<String>,
    pub people: Vec<String>,
    pub shoeboxes: Vec<String>,
    pub suggestion: Option<FileSuggestion>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExportRequest {
    /// Exactly one of `video_ids` or `filter` must be given.
    #[serde(default)]
    pub video_ids: Option<Vec<String>>,
    #[serde(default)]
    pub filter: Option<VideoFilterQuery>,
    pub project_name: String,
    #[serde(default)]
    pub use_original_files: bool,
    #[serde(default)]
    pub number_by_date: bool,
    #[serde(default)]
    pub notes_file: bool,
    #[serde(default)]
    pub best_only: bool,
}

/// Where an export gets its clips from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExportSource {
    Ids(Vec<String>),
    Filter(VideoFilters),
}

/// A bad export request (answered with 400).
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum ExportRequestError {
    #[error("give either video_ids or filter")]
    NoSource,
    #[error("give only one of video_ids or filter, not both")]
    BothSources,
    #[error(transparent)]
    Filter(#[from] VideoFilterError),
}

impl ExportRequest {
    /// Check that exactly one source is set and parse the filter.
    pub fn source(&self) -> Result<ExportSource, ExportRequestError> {
        match (&self.video_ids, &self.filter) {
            (None, None) => Err(ExportRequestError::NoSource),
            (Some(_), Some(_)) => Err(ExportRequestError::BothSources),
            (Some(ids), None) => Ok(ExportSource::Ids(ids.clone())),
            (None, Some(query)) => Ok(ExportSource::Filter(VideoFilters::parse(query)?)),
        }
    }
}

impl Video {
    #[allow(dead_code)]
    pub fn new(file_path: String, file_name: String) -> Self {
        let now = Utc::now().naive_utc();
        Self {
            id: Uuid::new_v4().to_string(),
            file_path,
            file_name,
            title: None,
            description: None,
            created_date: None,
            file_size: None,
            thumbnail_path: None,
            rating: None,
            duration: None,
            original_file_path: None,
            exif_data: None,
            location: None,
            event: None,
            missing: false,
            reviewed_at: None,
            is_best: false,
            discarded_at: None,
            hidden_override: false,
            local_date: now.date(),
            created_at: now,
            updated_at: now,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;
    use serde_json::json;

    #[test]
    fn update_dto_ignores_removed_rating_and_people_fields() {
        let update: UpdateVideoDto = serde_json::from_value(json!({
            "title": "Fake clip title",
            "rating": 5,
            "people": ["Fake Person"]
        }))
        .expect("removed update fields are ignored");

        assert_eq!(update.title.as_deref(), Some("Fake clip title"));
        assert_eq!(update.description, None);
        assert_eq!(update.tags, None);
        assert_eq!(update.shoeboxes, None);

        let value = serde_json::to_value(update).unwrap();
        assert!(value.get("rating").is_none());
        assert!(value.get("people").is_none());
    }

    #[test]
    fn search_params_ignore_removed_rating_people_and_unreviewed_fields() {
        let params: VideoSearchParams = serde_json::from_value(json!({
            "query": "fake search",
            "rating": 5,
            "people": ["Fake Person"],
            "unreviewed": true
        }))
        .expect("removed search fields are ignored");

        assert_eq!(params.query.as_deref(), Some("fake search"));

        let value = serde_json::to_value(params).unwrap();
        for field in ["rating", "people", "unreviewed"] {
            assert!(value.get(field).is_none(), "unexpected field: {field}");
        }
    }

    #[test]
    fn serialized_reads_keep_rating_and_people() {
        let video = Video {
            rating: Some(5),
            ..Video::new(
                "/media/CLIP_0002.MP4".to_string(),
                "CLIP_0002.MP4".to_string(),
            )
        };
        let read = VideoWithMetadata {
            video,
            tags: Vec::new(),
            people: vec!["Fake Person".to_string()],
            shoeboxes: Vec::new(),
        };

        let value = serde_json::to_value(read).unwrap();
        assert_eq!(value["rating"], json!(5));
        assert_eq!(value["people"], json!(["Fake Person"]));
    }

    #[test]
    fn video_serializes_weekly_review_fields_with_schema_names() {
        let reviewed_at = Utc.with_ymd_and_hms(2026, 12, 20, 15, 10, 0).unwrap();
        let discarded_at = Utc.with_ymd_and_hms(2026, 12, 20, 16, 30, 0).unwrap();
        let video = Video {
            reviewed_at: Some(reviewed_at),
            is_best: true,
            discarded_at: Some(discarded_at),
            hidden_override: true,
            local_date: NaiveDate::from_ymd_opt(2026, 7, 4).unwrap(),
            ..Video::new(
                "/media/CLIP_0001.MP4".to_string(),
                "CLIP_0001.MP4".to_string(),
            )
        };

        let value = serde_json::to_value(video).unwrap();
        let object = value.as_object().unwrap();
        let expected_fields = [
            "reviewed_at",
            "is_best",
            "discarded_at",
            "hidden_override",
            "local_date",
        ];

        for field in expected_fields {
            assert!(object.contains_key(field), "missing JSON field: {field}");
        }
        assert_eq!(value["reviewed_at"], json!("2026-12-20T15:10:00Z"));
        assert_eq!(value["is_best"], json!(true));
        assert_eq!(value["discarded_at"], json!("2026-12-20T16:30:00Z"));
        assert_eq!(value["hidden_override"], json!(true));
        assert_eq!(value["local_date"], json!("2026-07-04"));
    }

    fn empty_query() -> VideoFilterQuery {
        VideoFilterQuery::default()
    }

    fn day(value: &str) -> NaiveDate {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("valid fake date")
    }

    #[test]
    fn query_deserializes_box_using_the_api_parameter_name() {
        let query: VideoFilterQuery =
            serde_json::from_str(r#"{"box":"none","best":"true"}"#).unwrap();

        assert_eq!(query.r#box.as_deref(), Some("none"));
        assert_eq!(query.best.as_deref(), Some("true"));
    }

    #[test]
    fn query_deserializes_every_d45_parameter() {
        let query: VideoFilterQuery = serde_json::from_str(
            r#"{
                "box": "none",
                "event": "00000000-0000-4000-8000-0000000000e1",
                "year": "2026",
                "day": "2026-07-04",
                "best": "true",
                "hidden": "false",
                "discarded": "true",
                "order": "oldest",
                "limit": "25",
                "offset": "50"
            }"#,
        )
        .unwrap();

        assert_eq!(
            VideoFilters::parse(&query).unwrap(),
            VideoFilters {
                r#box: Some(BoxFilter::None),
                event: Some("00000000-0000-4000-8000-0000000000e1".to_string()),
                year: Some(2026),
                day: Some(day("2026-07-04")),
                best: Some(true),
                hidden: Some(false),
                discarded: true,
                order: VideoOrder::Oldest,
                limit: 25,
                offset: 50,
            }
        );
    }

    #[test]
    fn video_filters_default_to_d45_values() {
        let filters = VideoFilters::parse(&empty_query()).unwrap();

        assert_eq!(filters, VideoFilters::default());
        assert_eq!(filters.r#box, None);
        assert_eq!(filters.event, None);
        assert_eq!(filters.year, None);
        assert_eq!(filters.day, None);
        assert_eq!(filters.best, None);
        assert_eq!(filters.hidden, None);
        assert!(!filters.discarded);
        assert_eq!(filters.order, VideoOrder::Newest);
        assert_eq!(filters.limit, 100);
        assert_eq!(filters.offset, 0);
    }

    #[test]
    fn video_filters_parse_a_valid_combination() {
        let query = VideoFilterQuery {
            r#box: Some("00000000-0000-4000-8000-0000000000b1".to_string()),
            event: Some("00000000-0000-4000-8000-0000000000e1".to_string()),
            year: Some("2026".to_string()),
            day: Some("2026-07-04".to_string()),
            best: Some("true".to_string()),
            hidden: Some("false".to_string()),
            discarded: Some("true".to_string()),
            order: Some("oldest".to_string()),
            limit: Some("25".to_string()),
            offset: Some("50".to_string()),
        };

        assert_eq!(
            VideoFilters::parse(&query).unwrap(),
            VideoFilters {
                r#box: Some(BoxFilter::Id(
                    "00000000-0000-4000-8000-0000000000b1".to_string()
                )),
                event: Some("00000000-0000-4000-8000-0000000000e1".to_string()),
                year: Some(2026),
                day: Some(day("2026-07-04")),
                best: Some(true),
                hidden: Some(false),
                discarded: true,
                order: VideoOrder::Oldest,
                limit: 25,
                offset: 50,
            }
        );
    }

    #[test]
    fn box_none_means_clips_in_no_box() {
        let query = VideoFilterQuery {
            r#box: Some("none".to_string()),
            ..VideoFilterQuery::default()
        };

        assert_eq!(
            VideoFilters::parse(&query).unwrap().r#box,
            Some(BoxFilter::None)
        );
    }

    #[test]
    fn numeric_box_ids_are_accepted_as_text() {
        let query = VideoFilterQuery {
            r#box: Some("42".to_string()),
            ..VideoFilterQuery::default()
        };

        assert_eq!(
            VideoFilters::parse(&query).unwrap().r#box,
            Some(BoxFilter::Id("42".to_string()))
        );
    }

    #[test]
    fn empty_box_is_an_error() {
        let query = VideoFilterQuery {
            r#box: Some(String::new()),
            ..VideoFilterQuery::default()
        };

        assert_eq!(
            VideoFilters::parse(&query).unwrap_err(),
            VideoFilterError::BoxId(String::new())
        );
    }

    #[test]
    fn bad_years_are_errors() {
        for value in ["nope", "26", "10000", "0000", "2026.0", ""] {
            let query = VideoFilterQuery {
                year: Some(value.to_string()),
                ..VideoFilterQuery::default()
            };

            assert_eq!(
                VideoFilters::parse(&query).unwrap_err(),
                VideoFilterError::Year(value.to_string()),
                "year {value:?} should be rejected"
            );
        }
    }

    #[test]
    fn bad_days_are_errors() {
        for value in [
            "2026-02-30",
            "07/04/2026",
            "2026-7-4",
            "2026-07-04T18:22:05Z",
            "not-a-day",
            "",
        ] {
            let query = VideoFilterQuery {
                day: Some(value.to_string()),
                ..VideoFilterQuery::default()
            };

            assert_eq!(
                VideoFilters::parse(&query).unwrap_err(),
                VideoFilterError::Day(value.to_string()),
                "day {value:?} should be rejected"
            );
        }
    }

    #[test]
    fn bad_orders_are_errors() {
        for value in ["descending", "NEWEST", "", "oldest first"] {
            let query = VideoFilterQuery {
                order: Some(value.to_string()),
                ..VideoFilterQuery::default()
            };

            assert_eq!(
                VideoFilters::parse(&query).unwrap_err(),
                VideoFilterError::Order(value.to_string()),
                "order {value:?} should be rejected"
            );
        }
    }

    #[test]
    fn unknown_best_values_are_errors() {
        for value in ["yes", "1", "TRUE", "False", ""] {
            let query = VideoFilterQuery {
                best: Some(value.to_string()),
                ..VideoFilterQuery::default()
            };

            assert_eq!(
                VideoFilters::parse(&query).unwrap_err(),
                VideoFilterError::Best(value.to_string()),
                "best {value:?} should be rejected"
            );
        }
    }

    #[test]
    fn invalid_hidden_and_discarded_values_are_errors() {
        let hidden = VideoFilterQuery {
            hidden: Some("maybe".to_string()),
            ..VideoFilterQuery::default()
        };
        let discarded = VideoFilterQuery {
            discarded: Some("0".to_string()),
            ..VideoFilterQuery::default()
        };

        assert_eq!(
            VideoFilters::parse(&hidden).unwrap_err(),
            VideoFilterError::Hidden("maybe".to_string())
        );
        assert_eq!(
            VideoFilters::parse(&discarded).unwrap_err(),
            VideoFilterError::Discarded("0".to_string())
        );
    }

    #[test]
    fn invalid_limit_and_offset_are_errors() {
        let limit = VideoFilterQuery {
            limit: Some("many".to_string()),
            ..VideoFilterQuery::default()
        };
        let offset = VideoFilterQuery {
            offset: Some("1.5".to_string()),
            ..VideoFilterQuery::default()
        };

        assert_eq!(
            VideoFilters::parse(&limit).unwrap_err(),
            VideoFilterError::Limit("many".to_string())
        );
        assert_eq!(
            VideoFilters::parse(&offset).unwrap_err(),
            VideoFilterError::Offset("1.5".to_string())
        );
    }

    #[test]
    fn free_parser_uses_the_same_defaults_and_validation() {
        assert_eq!(
            parse_video_filters(&empty_query()).unwrap(),
            VideoFilters::default()
        );
    }
}
