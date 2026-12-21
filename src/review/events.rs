//! Pure Event rules.

use crate::models::{Event, EventRef};
use chrono::NaiveDate;
#[cfg(test)]
use chrono::Datelike;
use serde::Serialize;
use std::collections::BTreeMap;
#[cfg(test)]
use std::collections::BTreeSet;

use super::day::BoxClipCount;

/// R1.3: an Event's first day is after its last day.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SpanError {
    pub first_day: NaiveDate,
    pub last_day: NaiveDate,
}

impl std::fmt::Display for SpanError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "first day {} is after last day {}",
            self.first_day, self.last_day
        )
    }
}

impl std::error::Error for SpanError {}

/// R1.3/R1.11: a span is valid when its first day is on or before its last.
pub fn validate_span(first_day: NaiveDate, last_day: NaiveDate) -> Result<(), SpanError> {
    if first_day > last_day {
        return Err(SpanError {
            first_day,
            last_day,
        });
    }
    Ok(())
}

/// R1.3: membership is inclusive at both ends.
pub fn event_contains(event: &Event, day: NaiveDate) -> bool {
    event.first_day <= day && day <= event.last_day
}

/// One day's clip counts and per-Box totals for an Event summary (D4.4).
/// Counts other than `thrown_out_count` leave thrown-out clips out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DayStats {
    pub date: NaiveDate,
    pub clip_count: i64,
    pub unreviewed_count: i64,
    pub best_count: i64,
    pub thrown_out_count: i64,
    pub total_duration_ms: i64,
    pub boxes: Vec<BoxClipCount>,
}

/// The bracket totals over an Event's inclusive span (D4.4).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct EventTotals {
    pub day_count: i64,
    pub days_with_clips: i64,
    pub clip_count: i64,
    pub unreviewed_count: i64,
    pub best_count: i64,
    pub thrown_out_count: i64,
    pub total_duration_ms: i64,
    pub boxes: Vec<BoxClipCount>,
}

/// D4.4/R1.3: total only the days inside the Event's inclusive span.
/// `day_count` covers every calendar day in the span, including days with
/// no clips. A thrown-out-only day adds its thrown-out count but is not a
/// day with clips. Box counts are merged by id and ordered by name, then id.
pub fn bracket_totals(event: &Event, stats: &[DayStats]) -> EventTotals {
    let mut totals = EventTotals {
        day_count: (event.last_day - event.first_day).num_days() + 1,
        days_with_clips: 0,
        clip_count: 0,
        unreviewed_count: 0,
        best_count: 0,
        thrown_out_count: 0,
        total_duration_ms: 0,
        boxes: Vec::new(),
    };
    let mut boxes: BTreeMap<String, BoxClipCount> = BTreeMap::new();

    for day in stats.iter().filter(|day| event_contains(event, day.date)) {
        if day.clip_count > 0 {
            totals.days_with_clips += 1;
        }
        totals.clip_count += day.clip_count;
        totals.unreviewed_count += day.unreviewed_count;
        totals.best_count += day.best_count;
        totals.thrown_out_count += day.thrown_out_count;
        totals.total_duration_ms += day.total_duration_ms;

        for box_count in &day.boxes {
            let entry = boxes
                .entry(box_count.id.clone())
                .or_insert_with(|| BoxClipCount {
                    id: box_count.id.clone(),
                    name: box_count.name.clone(),
                    count: 0,
                });
            entry.count += box_count.count;
        }
    }

    totals.boxes = boxes.into_values().collect();
    totals
        .boxes
        .sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.id.cmp(&b.id)));

    totals
}

/// R1.3: Events that contain `day`, by `first_day`, then name (D2.3).
pub fn events_for_day(events: &[Event], day: NaiveDate) -> Vec<EventRef> {
    let mut matching: Vec<&Event> = events
        .iter()
        .filter(|event| event_contains(event, day))
        .collect();

    matching.sort_by(|a, b| {
        a.first_day
            .cmp(&b.first_day)
            .then_with(|| a.name.cmp(&b.name))
    });

    matching
        .into_iter()
        .map(|event| EventRef {
            id: event.id.clone(),
            name: event.name.clone(),
        })
        .collect()
}

/// D3.2: map trimmed legacy event values to Event names and day spans.
///
/// A value used in one calendar year keeps its name. A value used in more
/// than one year gets one span per year, named `<value> (<year>)`. Empty
/// values are ignored. Grouping by the resulting name also merges a split
/// name with an existing value such as `Fake Camp Week (2025)`.
#[cfg(test)]
pub fn migration_event_spans(clips: &[(String, NaiveDate)]) -> Vec<(String, NaiveDate, NaiveDate)> {
    let mut years_by_name: BTreeMap<&str, BTreeSet<i32>> = BTreeMap::new();

    for (raw_name, day) in clips {
        let name = raw_name.trim();
        if !name.is_empty() {
            years_by_name.entry(name).or_default().insert(day.year());
        }
    }

    let mut spans: BTreeMap<String, (NaiveDate, NaiveDate)> = BTreeMap::new();

    for (raw_name, day) in clips {
        let name = raw_name.trim();
        if name.is_empty() {
            continue;
        }

        let event_name = if years_by_name[name].len() > 1 {
            format!("{name} ({})", day.year())
        } else {
            name.to_string()
        };

        spans
            .entry(event_name)
            .and_modify(|(first_day, last_day)| {
                *first_day = (*first_day).min(*day);
                *last_day = (*last_day).max(*day);
            })
            .or_insert((*day, *day));
    }

    spans
        .into_iter()
        .map(|(name, (first_day, last_day))| (name, first_day, last_day))
        .collect()
}

/// One span change that `apply_day_events` wants made. Nothing is applied here.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SpanChange<'a> {
    pub event_id: &'a str,
    pub first_day: NaiveDate,
    pub last_day: NaiveDate,
}

/// Why a day's Event list cannot be applied.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DayEventsError {
    /// Listed ids that match no Event (maps to a 4xx not-found/bad request).
    UnknownIds(Vec<String>),
    /// 409: dropping the Event would split its span or empty it.
    Conflict { event_id: String, reason: String },
}

impl std::fmt::Display for DayEventsError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            DayEventsError::UnknownIds(ids) => write!(f, "unknown event ids: {}", ids.join(", ")),
            DayEventsError::Conflict { event_id, reason } => {
                write!(f, "event {event_id} cannot leave the day: {reason}")
            }
        }
    }
}

impl std::error::Error for DayEventsError {}

/// D4.2.4: plan the span changes that make `day` belong to exactly the
/// listed Events. A listed Event is widened to cover the day. An unlisted
/// Event that holds the day is narrowed when the day is its first or last
/// day. A day strictly inside an unlisted span, or a one-day unlisted Event,
/// is a conflict. Unknown ids are an error. The plan has only changed spans.
pub fn apply_day_events<'a>(
    day: NaiveDate,
    events: &'a [Event],
    listed_ids: &[String],
) -> Result<Vec<SpanChange<'a>>, DayEventsError> {
    let unknown: Vec<String> = listed_ids
        .iter()
        .filter(|id| !events.iter().any(|event| &event.id == *id))
        .cloned()
        .collect();
    if !unknown.is_empty() {
        return Err(DayEventsError::UnknownIds(unknown));
    }

    let mut plan = Vec::new();
    for event in events {
        let listed = listed_ids.contains(&event.id);
        let conflict = |reason: &str| DayEventsError::Conflict {
            event_id: event.id.clone(),
            reason: reason.to_string(),
        };

        if listed {
            if event_contains(event, day) {
                continue;
            }
            plan.push(SpanChange {
                event_id: &event.id,
                first_day: event.first_day.min(day),
                last_day: event.last_day.max(day),
            });
        } else if event_contains(event, day) {
            if event.first_day == event.last_day {
                return Err(conflict("it is a one-day Event"));
            }
            let (first_day, last_day) = if day == event.first_day {
                (day.succ_opt().expect("date in range"), event.last_day)
            } else if day == event.last_day {
                (event.first_day, day.pred_opt().expect("date in range"))
            } else {
                return Err(conflict("the day is inside its span"));
            };
            plan.push(SpanChange {
                event_id: &event.id,
                first_day,
                last_day,
            });
        }
    }
    Ok(plan)
}

#[cfg(test)]
mod tests {
    use super::*;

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

    fn event_refs(refs: &[EventRef]) -> Vec<(&str, &str)> {
        refs.iter()
            .map(|event| (event.id.as_str(), event.name.as_str()))
            .collect()
    }

    fn box_count(id: &str, name: &str, count: i64) -> BoxClipCount {
        BoxClipCount {
            id: id.to_string(),
            name: name.to_string(),
            count,
        }
    }

    fn day_stats(
        date: &str,
        clip_count: i64,
        unreviewed_count: i64,
        best_count: i64,
        thrown_out_count: i64,
        total_duration_ms: i64,
        boxes: Vec<BoxClipCount>,
    ) -> DayStats {
        DayStats {
            date: day(date),
            clip_count,
            unreviewed_count,
            best_count,
            thrown_out_count,
            total_duration_ms,
            boxes,
        }
    }

    #[test]
    fn validate_span_accepts_equal_days_and_forward_spans() {
        assert_eq!(
            validate_span(day("2025-07-01"), day("2025-07-01")),
            Ok(())
        );
        assert_eq!(
            validate_span(day("2025-07-01"), day("2025-07-03")),
            Ok(())
        );
    }

    #[test]
    fn validate_span_rejects_a_reversed_span() {
        let first_day = day("2025-07-04");
        let last_day = day("2025-07-03");

        assert_eq!(
            validate_span(first_day, last_day),
            Err(SpanError {
                first_day,
                last_day
            })
        );
        assert_eq!(
            SpanError {
                first_day,
                last_day
            }
            .to_string(),
            "first day 2025-07-04 is after last day 2025-07-03"
        );
    }

    #[test]
    fn event_contains_includes_both_boundary_days() {
        let event = event("event-1", "Fake Camp Week", "2025-07-01", "2025-07-03");

        assert!(event_contains(&event, day("2025-07-01")));
        assert!(event_contains(&event, day("2025-07-02")));
        assert!(event_contains(&event, day("2025-07-03")));
    }

    #[test]
    fn event_contains_excludes_the_days_immediately_before_and_after() {
        let event = event("event-1", "Fake Camp Week", "2025-07-01", "2025-07-03");

        assert!(!event_contains(&event, day("2025-06-30")));
        assert!(!event_contains(&event, day("2025-07-04")));
    }

    #[test]
    fn bracket_totals_sums_only_days_inside_the_inclusive_span() {
        let event = event("event-1", "Fake Camp Week", "2025-07-01", "2025-07-03");
        let stats = [
            day_stats(
                "2025-06-30",
                100,
                100,
                100,
                100,
                9_000_000,
                vec![box_count("box-before", "Before Box", 100)],
            ),
            day_stats(
                "2025-07-01",
                2,
                1,
                1,
                0,
                20_000,
                vec![box_count("box-1", "Sample Lake Trip", 2)],
            ),
            day_stats(
                "2025-07-02",
                3,
                2,
                0,
                1,
                30_000,
                vec![box_count("box-1", "Sample Lake Trip", 1)],
            ),
            day_stats(
                "2025-07-03",
                4,
                0,
                1,
                0,
                40_000,
                vec![box_count("box-2", "Test Birthday", 4)],
            ),
            day_stats(
                "2025-07-04",
                100,
                100,
                100,
                100,
                9_000_000,
                vec![box_count("box-after", "After Box", 100)],
            ),
        ];

        let totals = bracket_totals(&event, &stats);

        assert_eq!(
            totals,
            EventTotals {
                day_count: 3,
                days_with_clips: 3,
                clip_count: 9,
                unreviewed_count: 3,
                best_count: 2,
                thrown_out_count: 1,
                total_duration_ms: 90_000,
                boxes: vec![
                    box_count("box-1", "Sample Lake Trip", 3),
                    box_count("box-2", "Test Birthday", 4),
                ],
            }
        );
    }

    #[test]
    fn bracket_totals_does_not_count_thrown_out_only_days_as_days_with_clips() {
        let event = event("event-1", "Fake Camp Week", "2025-07-01", "2025-07-04");
        let stats = [
            day_stats("2025-07-01", 0, 0, 0, 2, 0, Vec::new()),
            day_stats("2025-07-02", 0, 0, 0, 1, 0, Vec::new()),
            day_stats(
                "2025-07-03",
                2,
                1,
                1,
                0,
                25_000,
                vec![box_count("box-1", "Sample Lake Trip", 2)],
            ),
        ];

        let totals = bracket_totals(&event, &stats);

        assert_eq!(totals.day_count, 4);
        assert_eq!(totals.days_with_clips, 1);
        assert_eq!(totals.clip_count, 2);
        assert_eq!(totals.unreviewed_count, 1);
        assert_eq!(totals.best_count, 1);
        assert_eq!(totals.thrown_out_count, 3);
        assert_eq!(totals.total_duration_ms, 25_000);
        assert_eq!(
            totals.boxes,
            vec![box_count("box-1", "Sample Lake Trip", 2)]
        );
    }

    #[test]
    fn events_for_day_returns_overlapping_events_by_first_day() {
        let events = [
            event("event-1", "Fake Camp Week", "2025-07-01", "2025-07-03"),
            event(
                "event-2",
                "Fake Camp Week Extension",
                "2025-07-02",
                "2025-07-05",
            ),
        ];

        assert_eq!(
            event_refs(&events_for_day(&events, day("2025-07-02"))),
            vec![
                ("event-1", "Fake Camp Week"),
                ("event-2", "Fake Camp Week Extension"),
            ]
        );
    }

    #[test]
    fn events_for_day_breaks_first_day_ties_by_name() {
        let events = [
            event("event-2", "Test Party", "2025-07-01", "2025-07-03"),
            event("event-1", "Fake Camp Week", "2025-07-01", "2025-07-02"),
        ];

        assert_eq!(
            event_refs(&events_for_day(&events, day("2025-07-01"))),
            vec![
                ("event-1", "Fake Camp Week"),
                ("event-2", "Test Party"),
            ]
        );
    }

    #[test]
    fn events_for_day_is_empty_outside_every_span() {
        let events = [event(
            "event-1",
            "Fake Camp Week",
            "2025-07-01",
            "2025-07-03",
        )];

        assert!(events_for_day(&events, day("2025-06-30")).is_empty());
        assert!(events_for_day(&events, day("2025-07-04")).is_empty());
    }

    #[test]
    fn migration_event_spans_match_the_d3_2_sample_rows() {
        let rows = [
            // CLIP_0005.MP4
            ("Fake Camp Week".to_string(), day("2025-07-01")),
            // CLIP_0006.MP4
            ("Fake Camp Week".to_string(), day("2025-07-03")),
            // CLIP_0007.MP4
            ("Test Party".to_string(), day("2026-08-10")),
            // CLIP_0008.MP4
            ("Test Party".to_string(), day("2025-12-31")),
            // CLIP_0009.MP4 has a NULL event. NULL values are filtered
            // before this pure mapping, so an empty value stands in here.
            (String::new(), day("2025-07-02")),
        ];

        assert_eq!(
            migration_event_spans(&rows),
            vec![
                (
                    "Fake Camp Week".to_string(),
                    day("2025-07-01"),
                    day("2025-07-03"),
                ),
                (
                    "Test Party (2025)".to_string(),
                    day("2025-12-31"),
                    day("2025-12-31"),
                ),
                (
                    "Test Party (2026)".to_string(),
                    day("2026-08-10"),
                    day("2026-08-10"),
                ),
            ]
        );
    }

    #[test]
    fn migration_event_spans_trim_names_and_skip_empty_values() {
        let rows = [
            ("  Fake Camp Week \t".to_string(), day("2025-07-01")),
            ("Fake Camp Week".to_string(), day("2025-07-03")),
            (String::new(), day("2025-07-02")),
            ("   ".to_string(), day("2025-07-02")),
        ];

        assert_eq!(
            migration_event_spans(&rows),
            vec![(
                "Fake Camp Week".to_string(),
                day("2025-07-01"),
                day("2025-07-03"),
            )]
        );
    }

    fn ids(values: &[&str]) -> Vec<String> {
        values.iter().map(|v| v.to_string()).collect()
    }

    #[test]
    fn apply_day_events_widens_a_listed_event_after_its_span() {
        let events = [event("e1", "Fake Camp", "2025-07-01", "2025-07-03")];
        let plan = apply_day_events(day("2025-07-05"), &events, &ids(&["e1"])).unwrap();
        assert_eq!(
            plan,
            vec![SpanChange {
                event_id: "e1",
                first_day: day("2025-07-01"),
                last_day: day("2025-07-05")
            }]
        );
    }

    #[test]
    fn apply_day_events_widens_a_listed_event_before_its_span() {
        let events = [event("e1", "Fake Camp", "2025-07-03", "2025-07-04")];
        let plan = apply_day_events(day("2025-07-01"), &events, &ids(&["e1"])).unwrap();
        assert_eq!(plan[0].first_day, day("2025-07-01"));
        assert_eq!(plan[0].last_day, day("2025-07-04"));
    }

    #[test]
    fn apply_day_events_leaves_a_listed_event_that_already_holds_the_day() {
        let events = [event("e1", "Fake Camp", "2025-07-01", "2025-07-03")];
        let plan = apply_day_events(day("2025-07-02"), &events, &ids(&["e1"])).unwrap();
        assert!(plan.is_empty());
    }

    #[test]
    fn apply_day_events_narrows_an_unlisted_event_at_its_first_day() {
        let events = [event("e1", "Fake Camp", "2025-07-01", "2025-07-03")];
        let plan = apply_day_events(day("2025-07-01"), &events, &[]).unwrap();
        assert_eq!(
            plan,
            vec![SpanChange {
                event_id: "e1",
                first_day: day("2025-07-02"),
                last_day: day("2025-07-03")
            }]
        );
    }

    #[test]
    fn apply_day_events_narrows_an_unlisted_event_at_its_last_day() {
        let events = [event("e1", "Fake Camp", "2025-07-01", "2025-07-03")];
        let plan = apply_day_events(day("2025-07-03"), &events, &[]).unwrap();
        assert_eq!(
            plan,
            vec![SpanChange {
                event_id: "e1",
                first_day: day("2025-07-01"),
                last_day: day("2025-07-02")
            }]
        );
    }

    #[test]
    fn apply_day_events_conflicts_for_a_day_inside_an_unlisted_span() {
        let events = [event("e1", "Fake Camp", "2025-07-01", "2025-07-03")];
        let err = apply_day_events(day("2025-07-02"), &events, &[]).unwrap_err();
        assert!(matches!(err, DayEventsError::Conflict { ref event_id, .. } if event_id == "e1"));
    }

    #[test]
    fn apply_day_events_conflicts_for_an_unlisted_one_day_event() {
        let events = [event("e1", "Test Party", "2025-07-02", "2025-07-02")];
        let err = apply_day_events(day("2025-07-02"), &events, &[]).unwrap_err();
        assert!(matches!(err, DayEventsError::Conflict { ref event_id, .. } if event_id == "e1"));
    }

    #[test]
    fn apply_day_events_rejects_unknown_ids() {
        let events = [event("e1", "Fake Camp", "2025-07-01", "2025-07-03")];
        let err = apply_day_events(day("2025-07-02"), &events, &ids(&["e1", "nope"])).unwrap_err();
        assert_eq!(err, DayEventsError::UnknownIds(ids(&["nope"])));
    }

    #[test]
    fn apply_day_events_ignores_unlisted_events_away_from_the_day() {
        let events = [event("e1", "Fake Camp", "2025-07-01", "2025-07-03")];
        assert!(apply_day_events(day("2025-08-01"), &events, &[]).unwrap().is_empty());
    }
}
