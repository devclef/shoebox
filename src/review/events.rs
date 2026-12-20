//! Pure Event rules.

use chrono::{Datelike, NaiveDate};
use std::collections::{BTreeMap, BTreeSet};

/// D3.2: map trimmed legacy event values to Event names and day spans.
///
/// A value used in one calendar year keeps its name. A value used in more
/// than one year gets one span per year, named `<value> (<year>)`. Empty
/// values are ignored. Grouping by the resulting name also merges a split
/// name with an existing value such as `Fake Camp Week (2025)`.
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

#[cfg(test)]
mod tests {
    use super::*;

    fn day(value: &str) -> NaiveDate {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("valid fake date")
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
}
