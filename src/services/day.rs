//! Days-list queries and the D4.2.1 response shape.

use std::collections::HashSet;

use chrono::NaiveDate;
use serde::Serialize;
use sqlx::{FromRow, Pool, Postgres};

use crate::error::Result;
use crate::models::Event;
use crate::review::day::{split_piles, DaySummary, Piles};
use crate::review::events::events_for_day;
use crate::review::state::review_state;
use crate::services::settings::get_settings;

/// R2.7: the Home window is fixed at fourteen days, including today.
pub const DAYS_WINDOW_DAYS: u32 = 14;

const DAY_AGGREGATES_SQL: &str = "SELECT local_date,
        COUNT(*) FILTER (WHERE discarded_at IS NULL) AS clip_count,
        COUNT(*) FILTER (WHERE discarded_at IS NULL AND reviewed_at IS NULL)
            AS unreviewed_count,
        COUNT(*) FILTER (WHERE discarded_at IS NULL AND reviewed_at IS NOT NULL)
            AS reviewed_count,
        COUNT(*) FILTER (WHERE discarded_at IS NULL AND is_best) AS best_count,
        COUNT(*) FILTER (
            WHERE discarded_at IS NULL
              AND duration IS NOT NULL
              AND $1 > 0
              AND NOT hidden_override
              AND duration < $1 * 1000
        ) AS short_count,
        COUNT(*) FILTER (WHERE discarded_at IS NOT NULL) AS thrown_out_count,
        COALESCE(SUM(duration) FILTER (WHERE discarded_at IS NULL), 0)::BIGINT
            AS total_duration_ms
     FROM videos
     GROUP BY local_date
     HAVING COUNT(*) FILTER (WHERE discarded_at IS NULL) > 0
     ORDER BY local_date DESC";

const EVENTS_SQL: &str = "SELECT id, name, first_day, last_day, created_at, updated_at FROM events";

const NOTE_DAYS_SQL: &str = "SELECT local_date FROM day_notes";

const BOX_COUNTS_SQL: &str = "SELECT s.id, s.name,
            COUNT(v.id) FILTER (WHERE v.discarded_at IS NULL) AS clip_count
     FROM shoeboxes s
     LEFT JOIN video_shoeboxes vs ON vs.shoebox_id = s.id
     LEFT JOIN videos v ON v.id = vs.video_id
     GROUP BY s.id, s.name
     ORDER BY s.name";

const BEST_YEARS_SQL: &str = "SELECT DISTINCT EXTRACT(YEAR FROM local_date)::INTEGER AS year
     FROM videos
     WHERE is_best AND discarded_at IS NULL
     ORDER BY year DESC";

/// The older-pile totals and their day rows (D4.2.1).
#[derive(Debug, Clone, Serialize)]
pub struct OlderPile {
    pub day_count: i64,
    pub clip_count: i64,
    pub days: Vec<DaySummary>,
}

/// A Box link on Home. Thrown-out clips do not count (R2.6).
#[derive(Debug, Clone, Serialize, FromRow)]
pub struct BoxSummary {
    pub id: String,
    pub name: String,
    pub clip_count: i64,
}

/// The response of `GET /api/days` (D4.2.1).
#[derive(Debug, Clone, Serialize)]
pub struct DaysResponse {
    pub today: NaiveDate,
    pub window_days: u32,
    pub new: Vec<DaySummary>,
    pub older: OlderPile,
    pub boxes: Vec<BoxSummary>,
    pub best_years: Vec<i32>,
}

/// One grouped row from `videos`. All counts except `thrown_out_count` leave
/// thrown-out clips out; short clips stay in `unreviewed_count` (R2.1, R7.2).
#[derive(Debug, Clone, FromRow)]
struct DayAggregate {
    local_date: NaiveDate,
    clip_count: i64,
    unreviewed_count: i64,
    reviewed_count: i64,
    best_count: i64,
    short_count: i64,
    thrown_out_count: i64,
    total_duration_ms: i64,
}

impl DayAggregate {
    fn into_summary(self, events: &[Event], note_days: &HashSet<NaiveDate>) -> DaySummary {
        let day = self.local_date;
        DaySummary {
            date: day,
            clip_count: self.clip_count,
            unreviewed_count: self.unreviewed_count,
            reviewed_count: self.reviewed_count,
            best_count: self.best_count,
            short_count: self.short_count,
            thrown_out_count: self.thrown_out_count,
            total_duration_ms: self.total_duration_ms,
            events: events_for_day(events, day),
            has_note: note_days.contains(&day),
            review_state: review_state(self.clip_count, self.unreviewed_count, self.reviewed_count),
        }
    }
}

/// Load Home's days list using the generated `videos.local_date` column
/// (D2.2, D4.2.1). `today` is supplied by the route so tests and the browser's
/// local date agree.
// Removed when the /api/days route calls get_days in the next step.
#[allow(dead_code)]
pub async fn get_days(db: &Pool<Postgres>, today: NaiveDate) -> Result<DaysResponse> {
    let settings = get_settings(db).await?;
    let short_clip_seconds = i64::from(settings.short_clip_seconds);

    let aggregates = sqlx::query_as::<_, DayAggregate>(DAY_AGGREGATES_SQL)
        .bind(short_clip_seconds)
        .fetch_all(db)
        .await?;
    let events = sqlx::query_as::<_, Event>(EVENTS_SQL).fetch_all(db).await?;
    let note_days: HashSet<NaiveDate> = sqlx::query_scalar::<_, NaiveDate>(NOTE_DAYS_SQL)
        .fetch_all(db)
        .await?
        .into_iter()
        .collect();
    let boxes = sqlx::query_as::<_, BoxSummary>(BOX_COUNTS_SQL)
        .fetch_all(db)
        .await?;
    let best_years = sqlx::query_scalar::<_, i32>(BEST_YEARS_SQL)
        .fetch_all(db)
        .await?;

    let days: Vec<DaySummary> = aggregates
        .into_iter()
        .map(|aggregate| aggregate.into_summary(&events, &note_days))
        .collect();

    Ok(build_response(today, days, boxes, best_years))
}

/// Split mapped days into the two piles and add the older totals (D4.2.1).
fn build_response(
    today: NaiveDate,
    days: Vec<DaySummary>,
    boxes: Vec<BoxSummary>,
    best_years: Vec<i32>,
) -> DaysResponse {
    let Piles { new, older } = split_piles(&days, today, DAYS_WINDOW_DAYS);
    let older = OlderPile {
        day_count: older.len() as i64,
        // R2.4: the older-pile count is the clips still to review.
        clip_count: older.iter().map(|day| day.unreviewed_count).sum(),
        days: older,
    };

    DaysResponse {
        today,
        window_days: DAYS_WINDOW_DAYS,
        new,
        older,
        boxes,
        best_years,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDateTime;
    use serde_json::json;

    use crate::review::state::ReviewState;

    fn day(value: &str) -> NaiveDate {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("valid fake date")
    }

    fn timestamp(value: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%M:%S").expect("valid fake timestamp")
    }

    fn event(id: &str, name: &str, first_day: &str, last_day: &str) -> Event {
        Event {
            id: id.to_string(),
            name: name.to_string(),
            first_day: day(first_day),
            last_day: day(last_day),
            created_at: timestamp("2026-01-01T00:00:00"),
            updated_at: timestamp("2026-01-01T00:00:00"),
        }
    }

    fn aggregate(date: &str) -> DayAggregate {
        DayAggregate {
            local_date: day(date),
            clip_count: 9,
            unreviewed_count: 7,
            reviewed_count: 2,
            best_count: 1,
            short_count: 2,
            thrown_out_count: 1,
            total_duration_ms: 184_000,
        }
    }

    fn summary(date: &str, clip_count: i64, unreviewed_count: i64) -> DaySummary {
        DaySummary {
            date: day(date),
            clip_count,
            unreviewed_count,
            reviewed_count: clip_count - unreviewed_count,
            best_count: 0,
            short_count: 0,
            thrown_out_count: 0,
            total_duration_ms: 0,
            events: Vec::new(),
            has_note: false,
            review_state: ReviewState::InProgress,
        }
    }

    #[test]
    fn aggregate_maps_counts_events_note_and_review_state() {
        let events = vec![
            event("event-1", "Fake Camp Week", "2026-07-01", "2026-07-07"),
            event("event-2", "Another Event", "2026-08-01", "2026-08-02"),
        ];
        let note_days = HashSet::from([day("2026-07-04")]);

        let mapped = aggregate("2026-07-04").into_summary(&events, &note_days);

        assert_eq!(mapped.date, day("2026-07-04"));
        assert_eq!(mapped.clip_count, 9);
        assert_eq!(mapped.unreviewed_count, 7);
        assert_eq!(mapped.reviewed_count, 2);
        assert_eq!(mapped.best_count, 1);
        assert_eq!(mapped.short_count, 2);
        assert_eq!(mapped.thrown_out_count, 1);
        assert_eq!(mapped.total_duration_ms, 184_000);
        assert_eq!(mapped.events.len(), 1);
        assert_eq!(mapped.events[0].id, "event-1");
        assert!(mapped.has_note);
        assert_eq!(mapped.review_state, ReviewState::InProgress);
    }

    #[test]
    fn aggregate_without_a_note_or_reviewed_clip_is_not_started() {
        let row = DayAggregate {
            clip_count: 3,
            unreviewed_count: 3,
            reviewed_count: 0,
            ..aggregate("2026-07-04")
        };

        let mapped = row.into_summary(&[], &HashSet::new());

        assert!(!mapped.has_note);
        assert!(mapped.events.is_empty());
        assert_eq!(mapped.review_state, ReviewState::NotStarted);
    }

    #[test]
    fn response_uses_the_fourteen_day_window_and_unreviewed_older_count() {
        let today = day("2026-12-20");
        let days = vec![
            summary("2026-12-07", 9, 7),
            summary("2026-12-06", 10, 4),
            summary("2026-11-30", 5, 2),
            summary("2026-12-19", 3, 0),
        ];

        let response = build_response(today, days, Vec::new(), Vec::new());

        assert_eq!(response.today, today);
        assert_eq!(response.window_days, 14);
        assert_eq!(response.new.len(), 1);
        assert_eq!(response.new[0].date, day("2026-12-07"));
        assert_eq!(response.older.day_count, 2);
        assert_eq!(response.older.clip_count, 6);
        assert_eq!(response.older.days[0].date, day("2026-12-06"));
        assert_eq!(response.older.days[1].date, day("2026-11-30"));
    }

    #[test]
    fn days_response_serializes_with_the_d421_shape() {
        let response = DaysResponse {
            today: day("2026-12-20"),
            window_days: 14,
            new: vec![aggregate("2026-12-19").into_summary(&[], &HashSet::new())],
            older: OlderPile {
                day_count: 1,
                clip_count: 4,
                days: vec![summary("2026-11-30", 5, 4)],
            },
            boxes: vec![BoxSummary {
                id: "00000000-0000-4000-8000-0000000000b1".to_string(),
                name: "Sample Lake Trip".to_string(),
                clip_count: 12,
            }],
            best_years: vec![2026, 2025],
        };

        let value = serde_json::to_value(response).unwrap();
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
                "best_years",
                "boxes",
                "new",
                "older",
                "today",
                "window_days"
            ]
        );
        assert_eq!(value["today"], json!("2026-12-20"));
        assert_eq!(value["window_days"], json!(14));
        assert_eq!(
            value["new"][0],
            json!({
                "date": "2026-12-19",
                "clip_count": 9,
                "unreviewed_count": 7,
                "reviewed_count": 2,
                "best_count": 1,
                "short_count": 2,
                "thrown_out_count": 1,
                "total_duration_ms": 184000,
                "events": [],
                "has_note": false,
                "review_state": "in_progress"
            })
        );
        assert_eq!(
            value["older"],
            json!({
                "day_count": 1,
                "clip_count": 4,
                "days": [{
                    "date": "2026-11-30",
                    "clip_count": 5,
                    "unreviewed_count": 4,
                    "reviewed_count": 1,
                    "best_count": 0,
                    "short_count": 0,
                    "thrown_out_count": 0,
                    "total_duration_ms": 0,
                    "events": [],
                    "has_note": false,
                    "review_state": "in_progress"
                }]
            })
        );
        assert_eq!(
            value["boxes"],
            json!([{
                "id": "00000000-0000-4000-8000-0000000000b1",
                "name": "Sample Lake Trip",
                "clip_count": 12
            }])
        );
        assert_eq!(value["best_years"], json!([2026, 2025]));
    }
}
