//! Pure clip-day and day-pile rules (D2.2, D5.1).

use std::cmp::Reverse;

use chrono::{Duration, NaiveDate, NaiveDateTime, NaiveTime};
use serde::Serialize;

use crate::models::EventRef;

use super::state::ReviewState;

/// One day row in the days list (D4.2.1).
#[derive(Debug, Clone, Serialize)]
pub struct DaySummary {
    pub date: NaiveDate,
    pub clip_count: i64,
    pub unreviewed_count: i64,
    pub reviewed_count: i64,
    pub best_count: i64,
    pub short_count: i64,
    pub thrown_out_count: i64,
    pub total_duration_ms: i64,
    pub events: Vec<EventRef>,
    pub has_note: bool,
    pub review_state: ReviewState,
}

/// The two day groups on Home. Each list is newest first.
#[derive(Debug, Clone, Serialize)]
pub struct Piles {
    pub new: Vec<DaySummary>,
    pub older: Vec<DaySummary>,
}

/// D2.2's oldest-first clip order: `created_date` as written, then
/// `created_at`, then `file_name`. A missing `created_date` sorts first.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct ClipSortKey {
    pub created_date: Option<String>,
    pub created_at: NaiveDateTime,
    pub file_name: String,
}

impl ClipSortKey {
    pub fn new(
        created_date: Option<String>,
        created_at: NaiveDateTime,
        file_name: String,
    ) -> Self {
        Self {
            created_date,
            created_at,
            file_name,
        }
    }
}

/// D2.2/D4.2.2: sort clip-like values oldest first by their `ClipSortKey`.
pub fn sort_clips_oldest_first<T>(clips: &mut [T], key: impl Fn(&T) -> ClipSortKey) {
    clips.sort_by_key(key);
}

/// D2.2/R1.9: read the date as written in `created_date`, with no zone
/// conversion. Fall back to `created_at`'s date when the prefix is absent or
/// is not a real calendar date.
pub fn clip_day(created_date: Option<&str>, created_at: NaiveDateTime) -> NaiveDate {
    created_date
        .and_then(written_day)
        .unwrap_or_else(|| created_at.date())
}

fn written_day(value: &str) -> Option<NaiveDate> {
    let bytes = value.as_bytes();
    let has_date_prefix = bytes.len() >= 10
        && bytes[..4].iter().all(|byte| byte.is_ascii_digit())
        && bytes[4] == b'-'
        && bytes[5..7].iter().all(|byte| byte.is_ascii_digit())
        && bytes[7] == b'-'
        && bytes[8..10].iter().all(|byte| byte.is_ascii_digit());

    if !has_date_prefix {
        return None;
    }

    NaiveDate::parse_from_str(&value[..10], "%Y-%m-%d").ok()
}

/// D2.2: characters 12-16 (`HH:MM`) of `created_date`, when they are a valid
/// time of day. No time-zone conversion is applied.
pub fn time_of_day(created_date: Option<&str>) -> Option<String> {
    let value = created_date?.get(11..16)?;
    let time = NaiveTime::parse_from_str(value, "%H:%M").ok()?;

    (time.format("%H:%M").to_string() == value).then(|| value.to_string())
}

/// D4.2.1/R2.1/R2.4: split days into the inclusive `window_days` window and
/// the older pile. Future days stay in `new` for clock skew. Days without an
/// unreviewed clip are omitted. Both piles are newest first.
pub fn split_piles(days: &[DaySummary], today: NaiveDate, window_days: u32) -> Piles {
    let mut new = Vec::new();
    let mut older = Vec::new();

    for day in days.iter().filter(|day| day.unreviewed_count > 0) {
        match pile_for(day.date, today, window_days) {
            Pile::New => new.push(day.clone()),
            Pile::Older => older.push(day.clone()),
        }
    }

    new.sort_by_key(|day| Reverse(day.date));
    older.sort_by_key(|day| Reverse(day.date));

    Piles { new, older }
}

/// The pile a date belongs to. The inclusive window is `window_days` ending
/// today; future dates belong to the new pile (D4.2.1).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Pile {
    New,
    Older,
}

fn pile_for(date: NaiveDate, today: NaiveDate, window_days: u32) -> Pile {
    let days_before_today = i64::from(window_days) - 1;
    let in_new = match today.checked_sub_signed(Duration::days(days_before_today)) {
        Some(start) => date >= start,
        None => days_before_today >= 0,
    };

    if in_new {
        Pile::New
    } else {
        Pile::Older
    }
}

/// R4.4/D4.2.2: the next older day with unreviewed clips in the same pile as
/// `current`, or `None` at that pile's older end.
pub fn next_day_in_pile(
    days: &[DaySummary],
    current: NaiveDate,
    today: NaiveDate,
    window_days: u32,
) -> Option<NaiveDate> {
    let pile = pile_for(current, today, window_days);

    days.iter()
        .filter(|day| day.unreviewed_count > 0)
        .filter(|day| pile_for(day.date, today, window_days) == pile)
        .map(|day| day.date)
        .filter(|date| *date < current)
        .max()
}

/// R4.4/D4.2.2: the next newer day with unreviewed clips in the same pile as
/// `current`, or `None` at that pile's newer end.
pub fn previous_day_in_pile(
    days: &[DaySummary],
    current: NaiveDate,
    today: NaiveDate,
    window_days: u32,
) -> Option<NaiveDate> {
    let pile = pile_for(current, today, window_days);

    days.iter()
        .filter(|day| day.unreviewed_count > 0)
        .filter(|day| pile_for(day.date, today, window_days) == pile)
        .map(|day| day.date)
        .filter(|date| *date > current)
        .min()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn day(value: &str) -> NaiveDate {
        NaiveDate::parse_from_str(value, "%Y-%m-%d").expect("valid fake date")
    }

    fn timestamp(value: &str) -> NaiveDateTime {
        NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%M:%S").expect("valid fake timestamp")
    }

    fn summary(date: &str, unreviewed_count: i64) -> DaySummary {
        let reviewed_count = i64::from(unreviewed_count == 0);
        DaySummary {
            date: day(date),
            clip_count: unreviewed_count + reviewed_count,
            unreviewed_count,
            reviewed_count,
            best_count: 0,
            short_count: 0,
            thrown_out_count: 0,
            total_duration_ms: 0,
            events: Vec::new(),
            has_note: false,
            review_state: ReviewState::NotStarted,
        }
    }

    fn dates(days: &[DaySummary]) -> Vec<NaiveDate> {
        days.iter().map(|day| day.date).collect()
    }

    #[test]
    fn clip_day_reads_a_valid_created_date_without_changing_its_zone() {
        let created_at = timestamp("2020-01-02T03:04:05");

        assert_eq!(
            clip_day(Some("2026-07-04T23:30:00-05:00"), created_at),
            day("2026-07-04")
        );
    }

    #[test]
    fn clip_day_falls_back_for_an_impossible_date() {
        let created_at = timestamp("2020-01-02T03:04:05");

        assert_eq!(
            clip_day(Some("2026-02-30T18:22:05Z"), created_at),
            day("2020-01-02")
        );
    }

    #[test]
    fn clip_day_falls_back_for_garbage() {
        let created_at = timestamp("2020-01-02T03:04:05");

        assert_eq!(
            clip_day(Some("not-a-date"), created_at),
            day("2020-01-02")
        );
    }

    #[test]
    fn clip_day_falls_back_when_created_date_is_missing() {
        let created_at = timestamp("2020-01-02T03:04:05");

        assert_eq!(clip_day(None, created_at), day("2020-01-02"));
    }

    #[test]
    fn time_of_day_reads_the_written_hour_and_minute() {
        assert_eq!(
            time_of_day(Some("2026-07-04T18:22:05.000000Z")).as_deref(),
            Some("18:22")
        );
    }

    #[test]
    fn time_of_day_rejects_missing_and_invalid_times() {
        assert_eq!(time_of_day(None), None);
        assert_eq!(time_of_day(Some("2026-07-04")), None);
        assert_eq!(time_of_day(Some("2026-07-04T25:22:05Z")), None);
    }

    #[test]
    fn split_piles_uses_the_inclusive_fourteen_day_window_and_future_days() {
        let today = day("2026-12-20");
        let days = vec![
            summary("2026-12-06", 1),
            summary("2026-12-07", 1),
            summary("2026-12-21", 1),
        ];

        let piles = split_piles(&days, today, 14);

        assert_eq!(
            dates(&piles.new),
            [day("2026-12-21"), day("2026-12-07")]
        );
        assert_eq!(dates(&piles.older), [day("2026-12-06")]);
    }

    #[test]
    fn split_piles_leaves_days_without_unreviewed_clips_out() {
        let today = day("2026-12-20");
        let days = vec![
            summary("2026-12-19", 0),
            summary("2026-12-06", 0),
            summary("2026-12-21", 0),
        ];

        let piles = split_piles(&days, today, 14);

        assert!(piles.new.is_empty());
        assert!(piles.older.is_empty());
    }

    #[test]
    fn split_piles_sorts_both_piles_newest_first() {
        let today = day("2026-12-20");
        let days = vec![
            summary("2026-11-30", 1),
            summary("2026-12-07", 1),
            summary("2026-12-19", 1),
            summary("2026-12-06", 1),
            summary("2026-11-20", 1),
            summary("2026-12-20", 1),
        ];

        let piles = split_piles(&days, today, 14);

        assert_eq!(
            dates(&piles.new),
            [
                day("2026-12-20"),
                day("2026-12-19"),
                day("2026-12-07")
            ]
        );
        assert_eq!(
            dates(&piles.older),
            [
                day("2026-12-06"),
                day("2026-11-30"),
                day("2026-11-20")
            ]
        );
    }

    fn sort_key(
        created_date: Option<&str>,
        created_at: &str,
        file_name: &str,
    ) -> ClipSortKey {
        ClipSortKey::new(
            created_date.map(str::to_string),
            timestamp(created_at),
            file_name.to_string(),
        )
    }

    #[derive(Debug)]
    struct SortClip {
        label: &'static str,
        key: ClipSortKey,
    }

    fn sort_clip(label: &'static str, key: ClipSortKey) -> SortClip {
        SortClip { label, key }
    }

    fn sorted_labels(clips: &mut [SortClip]) -> Vec<&'static str> {
        sort_clips_oldest_first(clips, |clip| clip.key.clone());
        clips.iter().map(|clip| clip.label).collect()
    }

    #[test]
    fn clip_sort_uses_created_date_first() {
        let mut clips = vec![
            sort_clip(
                "later",
                sort_key(
                    Some("2026-07-04T18:22:05Z"),
                    "2026-01-01T00:00:00",
                    "CLIP_0001.MP4",
                ),
            ),
            sort_clip(
                "earliest",
                sort_key(
                    Some("2026-07-04T09:00:00Z"),
                    "2026-01-03T00:00:00",
                    "CLIP_0003.MP4",
                ),
            ),
            sort_clip(
                "middle",
                sort_key(
                    Some("2026-07-04T12:00:00Z"),
                    "2026-01-02T00:00:00",
                    "CLIP_0002.MP4",
                ),
            ),
        ];

        assert_eq!(sorted_labels(&mut clips), ["earliest", "middle", "later"]);
    }

    #[test]
    fn clip_sort_uses_created_at_when_created_date_ties() {
        let mut clips = vec![
            sort_clip(
                "imported-later",
                sort_key(
                    Some("2026-07-04T18:22:05Z"),
                    "2026-01-02T00:00:00",
                    "CLIP_0001.MP4",
                ),
            ),
            sort_clip(
                "imported-first",
                sort_key(
                    Some("2026-07-04T18:22:05Z"),
                    "2026-01-01T00:00:00",
                    "CLIP_0002.MP4",
                ),
            ),
        ];

        assert_eq!(
            sorted_labels(&mut clips),
            ["imported-first", "imported-later"]
        );
    }

    #[test]
    fn clip_sort_uses_file_name_when_both_dates_tie() {
        let mut clips = vec![
            sort_clip(
                "second",
                sort_key(
                    Some("2026-07-04T18:22:05Z"),
                    "2026-01-01T00:00:00",
                    "CLIP_0002.MP4",
                ),
            ),
            sort_clip(
                "third",
                sort_key(
                    Some("2026-07-04T18:22:05Z"),
                    "2026-01-01T00:00:00",
                    "CLIP_0003.MP4",
                ),
            ),
            sort_clip(
                "first",
                sort_key(
                    Some("2026-07-04T18:22:05Z"),
                    "2026-01-01T00:00:00",
                    "CLIP_0001.MP4",
                ),
            ),
        ];

        assert_eq!(sorted_labels(&mut clips), ["first", "second", "third"]);
    }

    #[test]
    fn clip_sort_places_a_missing_created_date_before_a_written_one() {
        let mut clips = vec![
            sort_clip(
                "dated",
                sort_key(
                    Some("2026-07-04T18:22:05Z"),
                    "2026-01-01T00:00:00",
                    "CLIP_0001.MP4",
                ),
            ),
            sort_clip(
                "undated",
                sort_key(None, "2026-01-01T00:00:00", "CLIP_0002.MP4"),
            ),
        ];

        assert_eq!(sorted_labels(&mut clips), ["undated", "dated"]);
    }

    #[test]
    fn next_and_previous_stay_in_the_new_pile() {
        let today = day("2026-12-20");
        let days = vec![
            summary("2026-12-19", 1),
            summary("2026-12-18", 1),
            summary("2026-12-07", 1),
            summary("2026-12-06", 1),
        ];

        assert_eq!(
            next_day_in_pile(&days, day("2026-12-18"), today, 14),
            Some(day("2026-12-07"))
        );
        assert_eq!(
            previous_day_in_pile(&days, day("2026-12-18"), today, 14),
            Some(day("2026-12-19"))
        );
        assert_eq!(
            next_day_in_pile(&days, day("2026-12-07"), today, 14),
            None
        );
        assert_eq!(
            previous_day_in_pile(&days, day("2026-12-19"), today, 14),
            None
        );
    }

    #[test]
    fn next_and_previous_stay_in_the_older_pile() {
        let today = day("2026-12-20");
        let days = vec![
            summary("2026-12-19", 1),
            summary("2026-12-07", 1),
            summary("2026-12-06", 1),
            summary("2026-11-30", 1),
            summary("2026-11-20", 1),
        ];

        assert_eq!(
            next_day_in_pile(&days, day("2026-12-06"), today, 14),
            Some(day("2026-11-30"))
        );
        assert_eq!(
            previous_day_in_pile(&days, day("2026-12-06"), today, 14),
            None
        );
        assert_eq!(
            next_day_in_pile(&days, day("2026-11-30"), today, 14),
            Some(day("2026-11-20"))
        );
        assert_eq!(
            previous_day_in_pile(&days, day("2026-11-30"), today, 14),
            Some(day("2026-12-06"))
        );
    }

    #[test]
    fn next_day_is_none_on_the_last_day_of_a_pile() {
        let today = day("2026-12-20");
        let days = vec![
            summary("2026-12-06", 1),
            summary("2026-11-30", 1),
        ];

        assert_eq!(
            next_day_in_pile(&days, day("2026-11-30"), today, 14),
            None
        );
        assert_eq!(
            previous_day_in_pile(&days, day("2026-11-30"), today, 14),
            Some(day("2026-12-06"))
        );
    }

    #[test]
    fn navigation_skips_days_without_unreviewed_clips() {
        let today = day("2026-12-20");
        let days = vec![
            summary("2026-12-19", 1),
            summary("2026-12-18", 0),
            summary("2026-12-17", 1),
        ];

        assert_eq!(
            next_day_in_pile(&days, day("2026-12-19"), today, 14),
            Some(day("2026-12-17"))
        );
        assert_eq!(
            previous_day_in_pile(&days, day("2026-12-17"), today, 14),
            Some(day("2026-12-19"))
        );
    }

    #[test]
    fn navigation_still_works_after_the_current_day_is_done() {
        let today = day("2026-12-20");
        let days = vec![
            summary("2026-12-19", 0),
            summary("2026-12-18", 1),
        ];

        assert_eq!(
            next_day_in_pile(&days, day("2026-12-19"), today, 14),
            Some(day("2026-12-18"))
        );
        assert_eq!(
            previous_day_in_pile(&days, day("2026-12-18"), today, 14),
            None
        );
    }
}
