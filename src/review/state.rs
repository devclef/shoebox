//! Pure review-state and legacy migration rules (D5.2).

#[cfg(test)]
use chrono::{DateTime, Utc};

/// R1.5: a Note holds at most 10,000 characters.
pub const MAX_NOTE_CHARS: usize = 10_000;

/// A Note exceeded the character limit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NoteError {
    pub actual_chars: usize,
}

impl std::fmt::Display for NoteError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "Note has {} characters; the limit is {MAX_NOTE_CHARS}",
            self.actual_chars
        )
    }
}

impl std::error::Error for NoteError {}

/// Validate the Note length in characters, not UTF-8 bytes.
pub fn validate_note(note: &str) -> Result<(), NoteError> {
    let actual_chars = note.chars().count();
    if actual_chars > MAX_NOTE_CHARS {
        return Err(NoteError { actual_chars });
    }
    Ok(())
}

/// The review progress shown for a day (D4.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ReviewState {
    NotStarted,
    InProgress,
    Done,
}

/// R1.8: a clip is reviewed once it has a reviewed time.
#[cfg(test)]
pub fn is_reviewed(reviewed_at: Option<DateTime<Utc>>) -> bool {
    reviewed_at.is_some()
}

/// D4.2: no reviewed clips means not started; no unreviewed clips means done.
pub fn review_state(
    clip_count: i64,
    unreviewed_count: i64,
    reviewed_count: i64,
) -> ReviewState {
    if clip_count == 0 || reviewed_count == 0 {
        ReviewState::NotStarted
    } else if unreviewed_count == 0 {
        ReviewState::Done
    } else {
        ReviewState::InProgress
    }
}

/// The legacy fields that make a clip count as reviewed (D3.3).
///
/// Box membership is deliberately absent: a clip whose only decision is a
/// Box stays unreviewed, matching today's `unreviewed` filter (D3.3, D3.4).
#[derive(Debug, Default, Clone, PartialEq, Eq)]
#[cfg(test)]
pub struct LegacyClip {
    pub rating: Option<i32>,
    pub description: Option<String>,
    pub location: Option<String>,
    pub event: Option<String>,
    pub tag_count: i64,
    pub person_count: i64,
}

/// D3.1: a rating of 4 or 5 becomes Best; 1-3 and NULL do not (R8.3).
#[cfg(test)]
pub fn rating_to_best(rating: Option<i32>) -> bool {
    matches!(rating, Some(4 | 5))
}

/// D3.3: today's `unreviewed` filter would not return the clip (R8.6).
#[cfg(test)]
pub fn legacy_is_reviewed(clip: &LegacyClip) -> bool {
    clip.rating.is_some()
        || clip.description.is_some()
        || clip.location.is_some()
        || clip.event.is_some()
        || clip.tag_count > 0
        || clip.person_count > 0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn blank_clip() -> LegacyClip {
        LegacyClip::default()
    }

    #[test]
    fn note_accepts_exactly_ten_thousand_characters() {
        let note = "a".repeat(MAX_NOTE_CHARS);

        assert_eq!(validate_note(&note), Ok(()));
    }

    #[test]
    fn note_rejects_ten_thousand_and_one_characters() {
        let note = "a".repeat(MAX_NOTE_CHARS + 1);

        assert_eq!(
            validate_note(&note),
            Err(NoteError {
                actual_chars: MAX_NOTE_CHARS + 1
            })
        );
    }

    #[test]
    fn note_counts_multibyte_characters_instead_of_bytes() {
        let note = "é".repeat(MAX_NOTE_CHARS);
        assert_eq!(note.chars().count(), MAX_NOTE_CHARS);
        assert_eq!(note.len(), MAX_NOTE_CHARS * 2);

        assert_eq!(validate_note(&note), Ok(()));
    }

    #[test]
    fn note_rejects_two_byte_characters_over_the_limit() {
        let note = "é".repeat(MAX_NOTE_CHARS + 1);
        assert_eq!(note.chars().count(), MAX_NOTE_CHARS + 1);
        assert_eq!(note.len(), (MAX_NOTE_CHARS + 1) * 2);

        assert_eq!(
            validate_note(&note),
            Err(NoteError {
                actual_chars: MAX_NOTE_CHARS + 1
            })
        );
    }

    #[test]
    fn note_rejects_multibyte_characters_over_the_limit() {
        let note = "🦀".repeat(MAX_NOTE_CHARS + 1);
        assert_eq!(note.chars().count(), MAX_NOTE_CHARS + 1);
        assert_eq!(note.len(), (MAX_NOTE_CHARS + 1) * 4);

        assert_eq!(
            validate_note(&note),
            Err(NoteError {
                actual_chars: MAX_NOTE_CHARS + 1
            })
        );
    }

    #[test]
    fn mixed_width_characters_share_the_same_boundary() {
        let mut note = "aé🦀".repeat(MAX_NOTE_CHARS / 3);
        assert_eq!(note.chars().count(), MAX_NOTE_CHARS - 1);

        note.push('x');
        assert_eq!(validate_note(&note), Ok(()));

        note.push('y');
        assert_eq!(
            validate_note(&note),
            Err(NoteError {
                actual_chars: MAX_NOTE_CHARS + 1
            })
        );
    }

    #[test]
    fn rating_alone_makes_a_clip_reviewed() {
        let clip = LegacyClip {
            rating: Some(3),
            ..blank_clip()
        };
        assert!(legacy_is_reviewed(&clip));
    }

    #[test]
    fn description_alone_makes_a_clip_reviewed() {
        let clip = LegacyClip {
            description: Some("Fake note".to_string()),
            ..blank_clip()
        };
        assert!(legacy_is_reviewed(&clip));
    }

    #[test]
    fn location_alone_makes_a_clip_reviewed() {
        let clip = LegacyClip {
            location: Some("Sample Lake".to_string()),
            ..blank_clip()
        };
        assert!(legacy_is_reviewed(&clip));
    }

    #[test]
    fn event_alone_makes_a_clip_reviewed() {
        let clip = LegacyClip {
            event: Some("Fake Camp Week".to_string()),
            ..blank_clip()
        };
        assert!(legacy_is_reviewed(&clip));
    }

    #[test]
    fn tag_count_alone_makes_a_clip_reviewed() {
        let clip = LegacyClip {
            tag_count: 1,
            ..blank_clip()
        };
        assert!(legacy_is_reviewed(&clip));
    }

    #[test]
    fn person_count_alone_makes_a_clip_reviewed() {
        let clip = LegacyClip {
            person_count: 1,
            ..blank_clip()
        };
        assert!(legacy_is_reviewed(&clip));
    }

    #[test]
    fn no_legacy_fields_stays_unreviewed() {
        assert!(!legacy_is_reviewed(&blank_clip()));
    }

    #[test]
    fn box_only_membership_stays_unreviewed() {
        // A clip with only a Box has no legacy field set. Box membership is
        // not part of the rule, so it stays unreviewed.
        let clip = blank_clip();
        assert!(!legacy_is_reviewed(&clip));
    }

    #[test]
    fn rating_to_best_matches_the_d3_1_sample_rows() {
        let rows = [
            ("CLIP_0001.MP4", Some(5), true),
            ("CLIP_0002.MP4", Some(4), true),
            ("CLIP_0003.MP4", Some(3), false),
            ("CLIP_0004.MP4", None, false),
        ];

        for (file, rating, expected) in rows {
            assert_eq!(rating_to_best(rating), expected, "{file}");
        }
    }

    #[test]
    fn rating_to_best_is_false_for_one_two_three_and_none() {
        for rating in [Some(1), Some(2), Some(3), None] {
            assert!(!rating_to_best(rating), "rating {rating:?}");
        }
    }

    #[test]
    fn reviewed_time_boundary() {
        let reviewed_at = DateTime::parse_from_rfc3339("2026-12-20T15:10:00Z")
            .expect("valid fake timestamp")
            .with_timezone(&Utc);

        assert!(!is_reviewed(None));
        assert!(is_reviewed(Some(reviewed_at)));
    }

    #[test]
    fn review_state_is_not_started_until_a_clip_is_reviewed() {
        assert_eq!(review_state(4, 4, 0), ReviewState::NotStarted);
        assert_eq!(review_state(0, 0, 0), ReviewState::NotStarted);
    }

    #[test]
    fn review_state_is_in_progress_when_some_clips_are_reviewed() {
        assert_eq!(review_state(5, 2, 3), ReviewState::InProgress);
    }

    #[test]
    fn review_state_is_done_when_no_clips_are_unreviewed() {
        assert_eq!(review_state(5, 0, 5), ReviewState::Done);
    }

    #[test]
    fn review_state_uses_the_api_names() {
        assert_eq!(
            serde_json::to_string(&ReviewState::NotStarted).unwrap(),
            r#""not_started""#
        );
        assert_eq!(
            serde_json::to_string(&ReviewState::InProgress).unwrap(),
            r#""in_progress""#
        );
        assert_eq!(
            serde_json::to_string(&ReviewState::Done).unwrap(),
            r#""done""#
        );
    }
}
