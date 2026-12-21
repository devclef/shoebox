use chrono::{DateTime, NaiveDate, NaiveDateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

/// A named span of days. Clips belong to an Event when their `local_date`
/// falls between `first_day` and `last_day` (D2.3).
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Event {
    pub id: String,
    pub name: String,
    pub first_day: NaiveDate,
    pub last_day: NaiveDate,
    pub created_at: NaiveDateTime,
    pub updated_at: NaiveDateTime,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct EventRef {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct BoxRef {
    pub id: String,
    pub name: String,
}

/// Response of `PUT /api/days/{date}/note` (D4.2.5). `note` is `None` when
/// the saved note was empty and the row was deleted.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DayNote {
    pub date: NaiveDate,
    pub note: Option<String>,
}

/// Body of `PUT /api/days/{date}/note` (D4.2.5).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PutDayNoteRequest {
    pub note: String,
}

/// Body of `PUT /api/days/{date}/events` (D4.2.4).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PutDayEventsRequest {
    pub event_ids: Vec<String>,
}

/// One item of the `PUT /api/days/{date}/events` response (D4.2.4).
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct DayEvent {
    pub id: String,
    pub name: String,
    pub first_day: NaiveDate,
    pub last_day: NaiveDate,
}

/// Response of `PUT /api/days/{date}/events`: the new events list for the day.
pub type PutDayEventsResponse = Vec<DayEvent>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    pub short_clip_seconds: u32,
}

/// The API clip shape (D4.1). Every route that returns clips uses it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Clip {
    pub id: String,
    pub file_name: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub created_date: Option<String>,
    pub duration: Option<i64>,
    pub thumbnail_path: Option<String>,
    pub original_file_path: Option<String>,
    pub rating: Option<i32>,
    pub local_date: NaiveDate,
    pub time_of_day: Option<String>,
    pub is_best: bool,
    pub reviewed_at: Option<DateTime<Utc>>,
    pub discarded_at: Option<DateTime<Utc>>,
    pub hidden_override: bool,
    pub is_short: bool,
    pub boxes: Vec<BoxRef>,
    pub events: Vec<EventRef>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const D41_KEYS: [&str; 18] = [
        "id",
        "file_name",
        "title",
        "description",
        "created_date",
        "duration",
        "thumbnail_path",
        "original_file_path",
        "rating",
        "local_date",
        "time_of_day",
        "is_best",
        "reviewed_at",
        "discarded_at",
        "hidden_override",
        "is_short",
        "boxes",
        "events",
    ];

    fn fake_clip() -> Clip {
        Clip {
            id: "00000000-0000-4000-8000-000000000001".to_string(),
            file_name: "CLIP_0001.MP4".to_string(),
            title: None,
            description: Some("Jumped off the fake dock".to_string()),
            created_date: Some("2026-07-04T18:22:05.000000Z".to_string()),
            duration: Some(12400),
            thumbnail_path: Some(
                "/app/thumbnails/00000000-0000-4000-8000-000000000001.jpg".to_string(),
            ),
            original_file_path: None,
            rating: None,
            local_date: NaiveDate::from_ymd_opt(2026, 7, 4).unwrap(),
            time_of_day: Some("18:22".to_string()),
            is_best: true,
            reviewed_at: Some("2026-12-20T15:10:00Z".parse::<DateTime<Utc>>().unwrap()),
            discarded_at: None,
            hidden_override: false,
            is_short: false,
            boxes: vec![BoxRef {
                id: "00000000-0000-4000-8000-0000000000b1".to_string(),
                name: "Sample Lake Trip".to_string(),
            }],
            events: vec![EventRef {
                id: "00000000-0000-4000-8000-0000000000e1".to_string(),
                name: "Fake Camp Week".to_string(),
            }],
        }
    }

    fn serialized_fake_clip() -> serde_json::Value {
        serde_json::to_value(fake_clip()).unwrap()
    }

    #[test]
    fn day_note_models_match_d42() {
        let date = NaiveDate::from_ymd_opt(2026, 12, 19).unwrap();
        let note = DayNote { date, note: None };
        assert_eq!(
            serde_json::to_value(note).unwrap(),
            json!({ "date": "2026-12-19", "note": null })
        );
        let req: PutDayNoteRequest =
            serde_json::from_value(json!({ "note": "Fake rain" })).unwrap();
        assert_eq!(req.note, "Fake rain");
        let req: PutDayEventsRequest =
            serde_json::from_value(json!({ "event_ids": ["e1"] })).unwrap();
        assert_eq!(req.event_ids, vec!["e1".to_string()]);
        let ev = DayEvent {
            id: "e1".into(),
            name: "Fake Camp".into(),
            first_day: date,
            last_day: date,
        };
        assert_eq!(
            serde_json::to_value(ev).unwrap(),
            json!({ "id": "e1", "name": "Fake Camp", "first_day": "2026-12-19", "last_day": "2026-12-19" })
        );
    }

    #[test]
    fn clip_serializes_with_the_d41_shape() {
        let value = serialized_fake_clip();
        let mut keys: Vec<&str> = value
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();
        let mut expected = D41_KEYS.to_vec();
        expected.sort_unstable();
        assert_eq!(keys, expected);
    }

    #[test]
    fn clip_serializes_fake_review_fields() {
        let value = serialized_fake_clip();

        assert_eq!(value["local_date"], json!("2026-07-04"));
        assert_eq!(value["time_of_day"], json!("18:22"));
        assert_eq!(value["is_short"], json!(false));
        assert_eq!(value["is_best"], json!(true));
        assert_eq!(value["reviewed_at"], json!("2026-12-20T15:10:00Z"));
        assert_eq!(value["discarded_at"], serde_json::Value::Null);
        assert_eq!(
            value["boxes"],
            json!([{ "id": "00000000-0000-4000-8000-0000000000b1", "name": "Sample Lake Trip" }])
        );
        assert_eq!(
            value["events"],
            json!([{ "id": "00000000-0000-4000-8000-0000000000e1", "name": "Fake Camp Week" }])
        );
    }

    #[test]
    fn clip_keeps_every_d41_key_when_optional_values_are_empty() {
        let clip = Clip {
            id: "00000000-0000-4000-8000-000000000002".to_string(),
            file_name: "CLIP_0002.MP4".to_string(),
            title: None,
            description: None,
            created_date: None,
            duration: None,
            thumbnail_path: None,
            original_file_path: None,
            rating: None,
            local_date: NaiveDate::from_ymd_opt(2026, 7, 5).unwrap(),
            time_of_day: None,
            is_best: false,
            reviewed_at: None,
            discarded_at: None,
            hidden_override: false,
            is_short: true,
            boxes: Vec::new(),
            events: Vec::new(),
        };

        let value = serde_json::to_value(clip).unwrap();
        let object = value.as_object().unwrap();

        assert_eq!(object.len(), D41_KEYS.len());
        for key in D41_KEYS {
            assert!(object.contains_key(key), "missing JSON field: {key}");
        }
        assert_eq!(value["local_date"], json!("2026-07-05"));
        assert_eq!(value["time_of_day"], serde_json::Value::Null);
        assert_eq!(value["is_short"], json!(true));
        assert_eq!(value["boxes"], json!([]));
        assert_eq!(value["events"], json!([]));
    }
}
