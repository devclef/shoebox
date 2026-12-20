//! Pure short-clip rules (D5.4).

use crate::models::Clip;

/// R7.2/R7.3/R7.6: a known duration below the setting is short unless hidden.
pub fn is_short(duration_ms: Option<i64>, short_clip_seconds: u32, hidden_override: bool) -> bool {
    if short_clip_seconds == 0 || hidden_override {
        return false;
    }

    duration_ms.is_some_and(|duration| duration < i64::from(short_clip_seconds) * 1000)
}

/// Split clips into `(long, short)` while keeping each list in input order.
pub fn split_short(clips: Vec<Clip>) -> (Vec<Clip>, Vec<Clip>) {
    let mut long = Vec::new();
    let mut short = Vec::new();

    for clip in clips {
        if clip.is_short {
            short.push(clip);
        } else {
            long.push(clip);
        }
    }

    (long, short)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;

    fn clip(id: &str, is_short: bool) -> Clip {
        Clip {
            id: id.to_string(),
            file_name: format!("{id}.MP4"),
            title: None,
            description: None,
            created_date: None,
            duration: Some(if is_short { 1_000 } else { 12_000 }),
            thumbnail_path: None,
            original_file_path: None,
            rating: None,
            local_date: NaiveDate::from_ymd_opt(2026, 7, 4).expect("valid fake date"),
            time_of_day: None,
            is_best: false,
            reviewed_at: None,
            discarded_at: None,
            hidden_override: false,
            is_short,
            boxes: Vec::new(),
            events: Vec::new(),
        }
    }

    fn ids(clips: &[Clip]) -> Vec<&str> {
        clips.iter().map(|clip| clip.id.as_str()).collect()
    }

    #[test]
    fn zero_setting_turns_the_rule_off() {
        assert!(!is_short(Some(1), 0, false));
        assert!(!is_short(Some(1), 0, true));
    }

    #[test]
    fn unknown_duration_is_never_short() {
        assert!(!is_short(None, 3, false));
    }

    #[test]
    fn hidden_override_keeps_a_clip_out_of_short() {
        assert!(!is_short(Some(1), 3, true));
    }

    #[test]
    fn duration_must_be_below_the_setting_in_milliseconds() {
        assert!(is_short(Some(2_999), 3, false));
        assert!(!is_short(Some(3_000), 3, false));
    }

    #[test]
    fn split_short_keeps_long_clips_in_input_order() {
        let clips = vec![
            clip("long-1", false),
            clip("short-1", true),
            clip("long-2", false),
            clip("long-3", false),
            clip("short-2", true),
        ];

        let (long, _) = split_short(clips);

        assert_eq!(ids(&long), ["long-1", "long-2", "long-3"]);
    }

    #[test]
    fn split_short_keeps_short_clips_in_input_order() {
        let clips = vec![
            clip("long-1", false),
            clip("short-1", true),
            clip("long-2", false),
            clip("long-3", false),
            clip("short-2", true),
        ];

        let (_, short) = split_short(clips);

        assert_eq!(ids(&short), ["short-1", "short-2"]);
    }

    #[test]
    fn split_short_does_not_invent_clips_for_an_empty_input() {
        let (long, short) = split_short(Vec::new());

        assert!(long.is_empty());
        assert!(short.is_empty());
    }
}
