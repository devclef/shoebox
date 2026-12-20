use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;
use chrono::{DateTime, NaiveDate, Utc};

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
    pub rating: Option<i32>,
    pub duration: Option<i64>,
    pub original_file_path: Option<String>,
    pub exif_data: Option<serde_json::Value>,
    pub location: Option<String>,
    pub event: Option<String>,
    pub tags: Vec<String>,
    pub people: Vec<String>,
    pub shoeboxes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateVideoDto {
    pub title: Option<String>,
    pub description: Option<String>,
    pub rating: Option<i32>,
    pub location: Option<String>,
    pub event: Option<String>,
    pub tags: Option<Vec<String>>,
    pub people: Option<Vec<String>>,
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
    pub people: Option<Vec<String>>,
    pub shoeboxes: Option<Vec<String>>,
    pub location: Option<String>,
    pub event: Option<String>,
    pub rating: Option<i32>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
    pub unreviewed: Option<bool>,
    pub missing: Option<bool>,
    pub sort_by: Option<String>,
    pub sort_order: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub min_duration: Option<i64>,
    pub max_duration: Option<i64>,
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
    pub video_ids: Vec<String>,
    pub project_name: String,
    #[serde(default)]
    pub use_original_files: bool,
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
}
