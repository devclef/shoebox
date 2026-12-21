//! Pure export planning: safe names, file numbering, notes.txt (D5.6).

use std::collections::HashSet;
use std::fmt;

use chrono::{NaiveDate, NaiveDateTime};
use serde::Serialize;

const MAX_PROJECT_LEN: usize = 100;
const MIN_PAD: usize = 3;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExportError {
    InvalidProjectName,
    InvalidFileName,
}

impl fmt::Display for ExportError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidProjectName => write!(f, "Invalid project name"),
            Self::InvalidFileName => write!(f, "Invalid file name"),
        }
    }
}

impl std::error::Error for ExportError {}

/// One clip to export.
#[derive(Debug, Clone)]
pub struct ExportItem {
    pub id: String,
    pub file_name: String,
    pub title: Option<String>,
    pub day: NaiveDate,
    pub created_date: Option<NaiveDateTime>,
    pub duration_ms: Option<i64>,
    pub file_size: Option<i64>,
    pub best: bool,
    pub note: Option<String>,
    pub boxes: Vec<String>,
    pub events: Vec<String>,
    pub tags: Vec<String>,
}

/// A note for one day.
#[derive(Debug, Clone)]
pub struct DayNote {
    pub day: NaiveDate,
    pub note: Option<String>,
}

/// One entry of `metadata.json` (D4.6.3). No rating and no people.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ExportMetadata {
    pub id: String,
    pub file_name: String,
    pub exported_file_name: String,
    pub title: Option<String>,
    pub day: NaiveDate,
    pub created_date: Option<NaiveDateTime>,
    pub duration_ms: Option<i64>,
    pub file_size: Option<i64>,
    pub best: bool,
    pub note: Option<String>,
    pub boxes: Vec<String>,
    pub events: Vec<String>,
    pub tags: Vec<String>,
}

impl ExportMetadata {
    pub fn new(item: &ExportItem, exported_file_name: &str) -> Self {
        Self {
            id: item.id.clone(),
            file_name: item.file_name.clone(),
            exported_file_name: exported_file_name.to_string(),
            title: item.title.clone(),
            day: item.day,
            created_date: item.created_date,
            duration_ms: item.duration_ms,
            file_size: item.file_size,
            best: item.best,
            note: item.note.clone(),
            boxes: item.boxes.clone(),
            events: item.events.clone(),
            tags: item.tags.clone(),
        }
    }
}

/// D4.6.1: trim, spaces to `_`, keep only safe characters.
pub fn safe_project_name(name: &str) -> Result<String, ExportError> {
    let trimmed = name.trim();
    if trimmed.starts_with('.')
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
    {
        return Err(ExportError::InvalidProjectName);
    }

    let cleaned: String = trimmed
        .chars()
        .map(|c| if c == ' ' { '_' } else { c })
        .filter(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | '.' | '(' | ')'))
        .collect();

    if cleaned.is_empty() || cleaned.starts_with('.') || cleaned.chars().count() > MAX_PROJECT_LEN {
        return Err(ExportError::InvalidProjectName);
    }
    Ok(cleaned)
}

/// Reject separators, `..` and empty names.
pub fn safe_file_name(name: &str) -> Result<String, ExportError> {
    if name.is_empty()
        || name.contains('/')
        || name.contains('\\')
        || name.contains("..")
        || name.contains('\0')
    {
        return Err(ExportError::InvalidFileName);
    }
    Ok(name.to_string())
}

fn with_suffix(name: &str, n: usize) -> String {
    match name.rfind('.') {
        Some(i) if i > 0 => format!("{}_{}{}", &name[..i], n, &name[i..]),
        _ => format!("{name}_{n}"),
    }
}

/// D4.6.2: names in input order. Numbering follows day, then time.
pub fn plan_file_names(items: &[ExportItem], number_by_date: bool) -> Vec<String> {
    let mut rank = vec![0usize; items.len()];
    if number_by_date {
        let mut order: Vec<usize> = (0..items.len()).collect();
        order.sort_by_key(|&i| (items[i].day, items[i].created_date, i));
        for (pos, &i) in order.iter().enumerate() {
            rank[i] = pos + 1;
        }
    }
    let width = MIN_PAD.max(items.len().to_string().len());

    let mut used = HashSet::new();
    items
        .iter()
        .enumerate()
        .map(|(i, item)| {
            let base = if number_by_date {
                format!(
                    "{:0width$}_{}_{}",
                    rank[i],
                    item.day.format("%Y-%m-%d"),
                    item.file_name
                )
            } else {
                item.file_name.clone()
            };
            let mut name = base.clone();
            let mut n = 2;
            while !used.insert(name.clone()) {
                name = with_suffix(&base, n);
                n += 1;
            }
            name
        })
        .collect()
}

/// D4.6.3: the notes.txt text. `items` must be in export order and
/// `names` come from `plan_file_names` for the same items.
pub fn render_notes(
    project: &str,
    export_date: NaiveDate,
    items: &[ExportItem],
    names: &[String],
    day_notes: &[DayNote],
) -> String {
    let mut out = format!(
        "{project}\nExported {}, {} clips\n",
        export_date.format("%Y-%m-%d"),
        items.len()
    );

    let mut days: Vec<NaiveDate> = items.iter().map(|i| i.day).collect();
    days.sort();
    days.dedup();

    for day in days {
        let mut events: Vec<&str> = Vec::new();
        for item in items.iter().filter(|i| i.day == day) {
            for e in &item.events {
                if !events.contains(&e.as_str()) {
                    events.push(e);
                }
            }
        }

        out.push('\n');
        out.push_str(&format!("== {}", day.format("%Y-%m-%d")));
        if !events.is_empty() {
            out.push_str(&format!(" · {}", events.join(", ")));
        }
        out.push_str(" ==\n");

        let day_note = day_notes
            .iter()
            .find(|d| d.day == day)
            .and_then(|d| d.note.as_deref())
            .filter(|n| !n.trim().is_empty());
        if let Some(note) = day_note {
            out.push_str(&format!("Day note: {note}\n"));
        }

        for (idx, item) in items.iter().enumerate().filter(|(_, i)| i.day == day) {
            out.push('\n');
            out.push_str(names.get(idx).map(String::as_str).unwrap_or(&item.file_name));
            if item.best {
                out.push_str("  [Best]");
            }
            out.push('\n');
            if let Some(note) = item.note.as_deref().filter(|n| !n.trim().is_empty()) {
                for line in note.lines() {
                    out.push_str(&format!("    {line}\n"));
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn d(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }

    fn item(name: &str, day: &str) -> ExportItem {
        ExportItem {
            id: format!("id-{name}"),
            file_name: name.to_string(),
            title: None,
            day: d(day),
            created_date: None,
            duration_ms: None,
            file_size: None,
            best: false,
            note: None,
            boxes: vec![],
            events: vec![],
            tags: vec![],
        }
    }

    #[test]
    fn project_name_rejects_unsafe() {
        for bad in ["../x", "a/b", ".hidden", "!!!", "", "   ", "a\\b"] {
            assert!(safe_project_name(bad).is_err(), "{bad}");
        }
        assert!(safe_project_name(&"a".repeat(101)).is_err());
    }

    #[test]
    fn project_name_stays_readable() {
        assert_eq!(safe_project_name("Best of 2026").unwrap(), "Best_of_2026");
        assert_eq!(safe_project_name("  Trip (1)!  ").unwrap(), "Trip_(1)");
        assert_eq!(safe_project_name(&"a".repeat(100)).unwrap().len(), 100);
    }

    #[test]
    fn file_name_rules() {
        assert_eq!(safe_file_name("CLIP_0001.MP4").unwrap(), "CLIP_0001.MP4");
        for bad in ["", "a/b", "a\\b", "..", "a..b"] {
            assert!(safe_file_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn numbering_by_date_and_order() {
        let items = vec![item("B.MP4", "2026-07-05"), item("A.MP4", "2026-07-04")];
        assert_eq!(
            plan_file_names(&items, true),
            vec!["002_2026-07-05_B.MP4", "001_2026-07-04_A.MP4"]
        );
    }

    #[test]
    fn padding_at_999_and_1000() {
        let make = |n: usize| -> Vec<ExportItem> {
            (0..n).map(|i| item(&format!("c{i}.MP4"), "2026-07-04")).collect()
        };
        assert_eq!(plan_file_names(&make(999), true)[0], "001_2026-07-04_c0.MP4");
        assert_eq!(plan_file_names(&make(1000), true)[0], "0001_2026-07-04_c0.MP4");
    }

    #[test]
    fn duplicates_get_suffix() {
        let items = vec![
            item("CLIP_0001.MP4", "2026-07-04"),
            item("CLIP_0001.MP4", "2026-07-04"),
            item("CLIP_0001.MP4", "2026-07-04"),
            item("NOEXT", "2026-07-04"),
            item("NOEXT", "2026-07-04"),
        ];
        assert_eq!(
            plan_file_names(&items, false),
            vec!["CLIP_0001.MP4", "CLIP_0001_2.MP4", "CLIP_0001_3.MP4", "NOEXT", "NOEXT_2"]
        );
    }

    fn sample() -> (Vec<ExportItem>, Vec<String>) {
        let mut a = item("CLIP_0001.MP4", "2026-07-04");
        a.best = true;
        a.note = Some("Jumped off the fake dock".into());
        a.events = vec!["Fake Camp Week".into()];
        let b = item("CLIP_0002.MP4", "2026-07-04");
        let items = vec![a, b];
        let names = plan_file_names(&items, true);
        (items, names)
    }

    #[test]
    fn notes_match_sample() {
        let (items, names) = sample();
        let notes = vec![DayNote {
            day: d("2026-07-04"),
            note: Some("Rainy morning at Sample Lake".into()),
        }];
        let text = render_notes("Sample Lake Trip", d("2026-12-20"), &items, &names, &notes);
        let want = "Sample Lake Trip\nExported 2026-12-20, 2 clips\n\n\
== 2026-07-04 · Fake Camp Week ==\nDay note: Rainy morning at Sample Lake\n\n\
001_2026-07-04_CLIP_0001.MP4  [Best]\n    Jumped off the fake dock\n\n\
002_2026-07-04_CLIP_0002.MP4\n";
        assert_eq!(text, want);
    }

    #[test]
    fn notes_two_line_and_empty_note() {
        let (mut items, names) = sample();
        items[0].note = Some("line one\nline two".into());
        items[1].note = Some(String::new());
        let text = render_notes("P", d("2026-12-20"), &items, &names, &[]);
        assert!(text.contains("  [Best]\n    line one\n    line two\n"));
        assert!(text.ends_with("002_2026-07-04_CLIP_0002.MP4\n"));
        assert!(!text.contains("Day note"));
    }

    #[test]
    fn metadata_has_no_rating_or_people() {
        let (items, names) = sample();
        let json = serde_json::to_value(ExportMetadata::new(&items[0], &names[0])).unwrap();
        assert!(json.get("rating").is_none());
        assert!(json.get("people").is_none());
        assert_eq!(json["exported_file_name"], "001_2026-07-04_CLIP_0001.MP4");
        assert_eq!(json["best"], true);
    }
}
