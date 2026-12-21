//! Pure AroundThisDay strip rules (D4.2.3, D5.5).

use chrono::{Duration, NaiveDate};
use serde::Serialize;

use crate::models::{Event, EventRef};

use super::events::{events_for_day, DayStats};

/// One date in the AroundThisDay strip.
#[derive(Debug, Clone, Serialize)]
pub struct StripDay {
    pub date: NaiveDate,
    pub clip_count: i64,
    pub unreviewed_count: i64,
    pub best_count: i64,
    pub events: Vec<EventRef>,
    pub is_around: bool,
}

/// The response of `GET /api/days/strip` (D4.2.3).
#[derive(Debug, Clone, Serialize)]
pub struct StripResponse {
    pub around: NaiveDate,
    pub days: Vec<StripDay>,
}

/// D4.2.3: return `days` consecutive dates with `days / 2` dates before
/// `around`, then `around`, then the remaining dates. Missing stats become
/// zero-count days. Events are attached by their inclusive day spans.
pub fn build_strip(
    around: NaiveDate,
    days: u32,
    stats: &[DayStats],
    events: &[Event],
) -> Vec<StripDay> {
    if days == 0 {
        return Vec::new();
    }

    let before = i64::from(days / 2);
    let first = around - Duration::days(before);

    (0..days)
        .map(|offset| {
            let date = first + Duration::days(i64::from(offset));
            let day_stats = stats.iter().find(|stats| stats.date == date);

            StripDay {
                date,
                clip_count: day_stats.map_or(0, |stats| stats.clip_count),
                unreviewed_count: day_stats.map_or(0, |stats| stats.unreviewed_count),
                best_count: day_stats.map_or(0, |stats| stats.best_count),
                events: events_for_day(events, date),
                is_around: date == around,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn day(value: &str) -> NaiveDate {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("valid fake date")
    }

    fn event(id: &str, name: &str, first_day: &str, last_day: &str) -> Event {
        let timestamp = day("2026-01-01").and_hms_opt(0, 0, 0).unwrap();
        Event {
            id: id.to_string(),
            name: name.to_string(),
            first_day: day(first_day),
            last_day: day(last_day),
            created_at: timestamp,
            updated_at: timestamp,
        }
    }

    fn stats(date: &str, clip_count: i64, unreviewed_count: i64, best_count: i64) -> DayStats {
        DayStats {
            date: day(date),
            clip_count,
            unreviewed_count,
            best_count,
            thrown_out_count: 0,
            total_duration_ms: 0,
            boxes: Vec::new(),
        }
    }

    fn dates(days: &[StripDay]) -> Vec<NaiveDate> {
        days.iter().map(|day| day.date).collect()
    }

    fn event_ids(events: &[EventRef]) -> Vec<&str> {
        events.iter().map(|event| event.id.as_str()).collect()
    }

    #[test]
    fn even_days_put_the_extra_date_after_around() {
        let strip = build_strip(day("2026-12-19"), 14, &[], &[]);

        assert_eq!(strip.len(), 14);
        assert_eq!(dates(&strip)[0], day("2026-12-12"));
        assert_eq!(dates(&strip)[13], day("2026-12-25"));
        assert_eq!(
            strip.iter().position(|day| day.is_around),
            Some(7),
            "around follows seven dates"
        );
        assert_eq!(strip.iter().filter(|day| day.is_around).count(), 1);
    }

    #[test]
    fn odd_days_are_balanced_around_the_centre() {
        let strip = build_strip(day("2026-07-04"), 7, &[], &[]);

        assert_eq!(
            dates(&strip),
            [
                day("2026-07-01"),
                day("2026-07-02"),
                day("2026-07-03"),
                day("2026-07-04"),
                day("2026-07-05"),
                day("2026-07-06"),
                day("2026-07-07"),
            ]
        );
        assert_eq!(strip.iter().position(|day| day.is_around), Some(3));
    }

    #[test]
    fn one_day_contains_only_around() {
        let strip = build_strip(day("2026-07-04"), 1, &[], &[]);

        assert_eq!(strip.len(), 1);
        assert_eq!(strip[0].date, day("2026-07-04"));
        assert!(strip[0].is_around);
        assert_eq!(strip[0].clip_count, 0);
        assert_eq!(strip[0].unreviewed_count, 0);
        assert_eq!(strip[0].best_count, 0);
    }

    #[test]
    fn missing_dates_are_filled_with_zero_counts() {
        let stats = [stats("2026-07-01", 2, 1, 1), stats("2026-07-03", 4, 3, 2)];

        let strip = build_strip(day("2026-07-02"), 5, &stats, &[]);

        assert_eq!(
            dates(&strip),
            [
                day("2026-06-30"),
                day("2026-07-01"),
                day("2026-07-02"),
                day("2026-07-03"),
                day("2026-07-04"),
            ]
        );
        assert_eq!(strip[1].clip_count, 2);
        assert_eq!(strip[1].unreviewed_count, 1);
        assert_eq!(strip[1].best_count, 1);
        assert_eq!(strip[3].clip_count, 4);
        for index in [0, 2, 4] {
            assert_eq!(strip[index].clip_count, 0);
            assert_eq!(strip[index].unreviewed_count, 0);
            assert_eq!(strip[index].best_count, 0);
        }
    }

    #[test]
    fn events_are_attached_for_each_inclusive_day() {
        let events = [
            event("event-2", "Test Extension", "2026-07-02", "2026-07-05"),
            event("event-1", "Fake Camp Week", "2026-07-01", "2026-07-03"),
        ];

        let strip = build_strip(day("2026-07-03"), 5, &[], &events);

        assert_eq!(event_ids(&strip[0].events), ["event-1"]);
        assert_eq!(
            event_ids(&strip[1].events),
            ["event-1", "event-2"],
            "Events with different first days keep first-day order"
        );
        assert_eq!(event_ids(&strip[2].events), ["event-1", "event-2"]);
        assert_eq!(event_ids(&strip[3].events), ["event-2"]);
        assert_eq!(event_ids(&strip[4].events), ["event-2"]);
    }

    #[test]
    fn month_and_year_boundaries_stay_consecutive() {
        let new_year = build_strip(day("2026-01-01"), 6, &[], &[]);
        assert_eq!(
            dates(&new_year),
            [
                day("2025-12-29"),
                day("2025-12-30"),
                day("2025-12-31"),
                day("2026-01-01"),
                day("2026-01-02"),
                day("2026-01-03"),
            ]
        );
        assert_eq!(new_year.iter().position(|day| day.is_around), Some(3));

        let year_end = build_strip(day("2025-12-31"), 5, &[], &[]);
        assert_eq!(
            dates(&year_end),
            [
                day("2025-12-29"),
                day("2025-12-30"),
                day("2025-12-31"),
                day("2026-01-01"),
                day("2026-01-02"),
            ]
        );
        assert_eq!(year_end.iter().position(|day| day.is_around), Some(2));
    }

    #[test]
    fn strip_response_serializes_the_d423_shape() {
        let events = [event(
            "event-1",
            "Fake Camp Week",
            "2026-12-19",
            "2026-12-19",
        )];
        let response = StripResponse {
            around: day("2026-12-19"),
            days: build_strip(
                day("2026-12-19"),
                3,
                &[stats("2026-12-19", 9, 7, 1)],
                &events,
            ),
        };

        assert_eq!(
            serde_json::to_value(response).unwrap(),
            json!({
                "around": "2026-12-19",
                "days": [
                    {
                        "date": "2026-12-18",
                        "clip_count": 0,
                        "unreviewed_count": 0,
                        "best_count": 0,
                        "events": [],
                        "is_around": false
                    },
                    {
                        "date": "2026-12-19",
                        "clip_count": 9,
                        "unreviewed_count": 7,
                        "best_count": 1,
                        "events": [{"id": "event-1", "name": "Fake Camp Week"}],
                        "is_around": true
                    },
                    {
                        "date": "2026-12-20",
                        "clip_count": 0,
                        "unreviewed_count": 0,
                        "best_count": 0,
                        "events": [],
                        "is_around": false
                    }
                ]
            })
        );
    }
}
