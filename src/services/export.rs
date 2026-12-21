use std::path::{Path, PathBuf};

use chrono::{NaiveDate, NaiveDateTime, Utc};
use tokio::fs;
use tokio::io::AsyncWriteExt;
use tracing::info;

use crate::config::Config;
use crate::error::{AppError, Result};
use crate::models::{Clip, ExportRequest, ExportSource, VideoFilters};
use crate::review::export_plan::{
    plan_file_names, render_notes, safe_file_name, safe_project_name, DayNote, ExportItem,
    ExportMetadata,
};
use crate::services::video::VideoService;

/// Upper bound for a filter export, which is not paged.
const FILTER_EXPORT_LIMIT: i64 = 100_000;

pub struct ExportService {
    #[allow(dead_code)]
    config: Config,
    video_service: VideoService,
    export_base_path: PathBuf,
}

/// Work out the export folder and check that it stays inside `base`.
///
/// `base` is created when missing and resolved to its canonical form, so
/// symlinks and `..` cannot lead out of it (400 otherwise).
pub fn resolve_export_dir(base: &Path, folder_name: &str) -> Result<PathBuf> {
    std::fs::create_dir_all(base).map_err(AppError::Io)?;
    let canonical_base = base.canonicalize().map_err(AppError::Io)?;
    let candidate = canonical_base.join(folder_name);

    let outside = || AppError::BadRequest("Export folder is outside the export base path".into());

    if candidate.parent() != Some(canonical_base.as_path()) {
        return Err(outside());
    }
    if candidate.exists() {
        let real = candidate.canonicalize().map_err(AppError::Io)?;
        if !real.starts_with(&canonical_base) {
            return Err(outside());
        }
    }
    Ok(candidate)
}

/// Copy `src` to `dest`. Fails when `dest` already exists; never touches `src`.
async fn copy_new(src: &Path, dest: &Path) -> Result<()> {
    let mut input = fs::File::open(src).await.map_err(AppError::Io)?;
    let mut output = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(dest)
        .await
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                AppError::Conflict(format!("{} already exists", dest.display()))
            } else {
                AppError::Io(e)
            }
        })?;
    tokio::io::copy(&mut input, &mut output)
        .await
        .map_err(AppError::Io)?;
    output.flush().await.map_err(AppError::Io)?;
    Ok(())
}

/// Write `contents` to a new file; fails when it already exists.
async fn write_new(dest: &Path, contents: &[u8]) -> Result<()> {
    let mut output = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(dest)
        .await
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists {
                AppError::Conflict(format!("{} already exists", dest.display()))
            } else {
                AppError::Io(e)
            }
        })?;
    output.write_all(contents).await.map_err(AppError::Io)?;
    output.flush().await.map_err(AppError::Io)?;
    Ok(())
}

fn parse_created(value: Option<&str>) -> Option<NaiveDateTime> {
    let value = value?;
    chrono::DateTime::parse_from_rfc3339(value)
        .map(|d| d.naive_utc())
        .ok()
        .or_else(|| NaiveDateTime::parse_from_str(value, "%Y-%m-%d %H:%M:%S").ok())
        .or_else(|| NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%M:%S").ok())
}

impl ExportService {
    pub fn new(config: Config, video_service: VideoService) -> Self {
        let export_base_path = PathBuf::from(&config.media.export_base_path);
        Self {
            config,
            video_service,
            export_base_path,
        }
    }

    /// Clips to export. Thrown out clips are always dropped.
    async fn resolve_clips(&self, request: &ExportRequest) -> Result<Vec<Clip>> {
        let source = request
            .source()
            .map_err(|e| AppError::BadRequest(e.to_string()))?;

        let mut clips = match source {
            ExportSource::Ids(ids) => {
                let mut clips = Vec::with_capacity(ids.len());
                for id in &ids {
                    clips.push(self.video_service.find_clip_by_id(id).await?);
                }
                clips
            }
            ExportSource::Filter(mut filters) => {
                filters.discarded = false;
                if request.best_only {
                    filters.best = Some(true);
                }
                if request.filter.as_ref().is_some_and(|f| f.limit.is_none()) {
                    filters = VideoFilters {
                        limit: FILTER_EXPORT_LIMIT,
                        ..filters
                    };
                }
                self.video_service.find_clips(&filters).await?
            }
        };

        clips.retain(|c| c.discarded_at.is_none());
        if request.best_only {
            clips.retain(|c| c.is_best);
        }
        Ok(clips)
    }

    /// Returns the export folder, the planned file names and the notes file name.
    pub async fn export_videos(&self, request: ExportRequest) -> Result<ExportOutcome> {
        let project = safe_project_name(&request.project_name)
            .map_err(|e| AppError::BadRequest(e.to_string()))?;
        let clips = self.resolve_clips(&request).await?;

        let date = Utc::now().format("%Y-%m-%d_%H-%M-%S").to_string();
        let project_dir = resolve_export_dir(&self.export_base_path, &format!("{date}_{project}"))?;

        // Build the plan, with the source path of each clip.
        let mut items = Vec::with_capacity(clips.len());
        let mut sources = Vec::with_capacity(clips.len());
        for clip in &clips {
            let meta = self.video_service.find_with_metadata(&clip.id).await?;
            let (source, name) = match clip.original_file_path.as_ref() {
                Some(original) if request.use_original_files => (
                    PathBuf::from(original),
                    Path::new(original)
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_else(|| clip.file_name.clone()),
                ),
                _ => (PathBuf::from(&meta.video.file_path), clip.file_name.clone()),
            };
            let file_name =
                safe_file_name(&name).map_err(|e| AppError::BadRequest(e.to_string()))?;
            sources.push(source);
            items.push(ExportItem {
                id: clip.id.clone(),
                file_name,
                title: clip.title.clone(),
                day: clip.local_date,
                created_date: parse_created(clip.created_date.as_deref()),
                duration_ms: clip.duration,
                file_size: meta.video.file_size,
                best: clip.is_best,
                note: clip.description.clone(),
                boxes: clip.boxes.iter().map(|b| b.name.clone()).collect(),
                events: clip.events.iter().map(|e| e.name.clone()).collect(),
                tags: meta.tags.clone(),
            });
        }
        let names = plan_file_names(&items, request.number_by_date);

        fs::create_dir_all(&project_dir).await.map_err(AppError::Io)?;
        info!("Exporting {} clips to {}", items.len(), project_dir.display());

        // Copy only; sources are never moved or changed.
        for (source, name) in sources.iter().zip(&names) {
            let dest = project_dir.join(safe_file_name(name).map_err(|e| AppError::BadRequest(e.to_string()))?);
            copy_new(source, &dest).await?;
        }

        let metadata: Vec<ExportMetadata> = items
            .iter()
            .zip(&names)
            .map(|(item, name)| ExportMetadata::new(item, name))
            .collect();
        let metadata_json = serde_json::to_string_pretty(&metadata).map_err(|e| {
            AppError::InternalServerError(format!("Failed to serialize metadata: {e}"))
        })?;
        write_new(&project_dir.join("metadata.json"), metadata_json.as_bytes()).await?;

        if request.notes_file {
            let mut days: Vec<NaiveDate> = items.iter().map(|i| i.day).collect();
            days.sort();
            days.dedup();
            let day_notes = self.video_service.day_notes(&days).await?;
            let text = build_notes_text(
                request.project_name.trim(),
                Utc::now().date_naive(),
                &items,
                &names,
                day_notes,
            );
            write_new(&project_dir.join("notes.txt"), text.as_bytes()).await?;
        }

        Ok(ExportOutcome {
            export_path: project_dir.to_string_lossy().to_string(),
            video_count: items.len(),
            files: names,
            notes_file: notes_file_name(request.notes_file),
        })
    }
}

/// Result of an export.
#[derive(Debug)]
pub struct ExportOutcome {
    pub export_path: String,
    pub video_count: usize,
    pub files: Vec<String>,
    pub notes_file: Option<String>,
}

/// Name of the notes file, or None when notes were not asked for.
fn notes_file_name(notes_file: bool) -> Option<String> {
    notes_file.then(|| "notes.txt".to_string())
}

/// Pure notes.txt builder. `project` is the original (trimmed) project name,
/// not the folder-safe one.
fn build_notes_text(
    project: &str,
    export_date: NaiveDate,
    items: &[ExportItem],
    names: &[String],
    day_notes: Vec<(NaiveDate, String)>,
) -> String {
    let day_notes: Vec<DayNote> = day_notes
        .into_iter()
        .map(|(day, note)| DayNote {
            day,
            note: Some(note),
        })
        .collect();
    render_notes(project, export_date, items, names, &day_notes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{ExportRequestError, VideoFilterQuery};

    fn request(ids: Option<Vec<&str>>, filter: Option<VideoFilterQuery>) -> ExportRequest {
        ExportRequest {
            video_ids: ids.map(|v| v.into_iter().map(String::from).collect()),
            filter,
            project_name: "P".into(),
            use_original_files: false,
            number_by_date: false,
            notes_file: false,
            best_only: false,
        }
    }

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "shoebox_export_{name}_{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn request_needs_a_source() {
        assert_eq!(
            request(None, None).source().unwrap_err(),
            ExportRequestError::NoSource
        );
    }

    #[test]
    fn request_rejects_both_sources() {
        let r = request(Some(vec!["a"]), Some(VideoFilterQuery::default()));
        assert_eq!(r.source().unwrap_err(), ExportRequestError::BothSources);
    }

    #[test]
    fn request_accepts_ids_only() {
        let r = request(Some(vec!["a", "b"]), None);
        assert_eq!(
            r.source().unwrap(),
            ExportSource::Ids(vec!["a".into(), "b".into()])
        );
    }

    #[test]
    fn request_accepts_filter_only() {
        let q = VideoFilterQuery {
            year: Some("2026".into()),
            ..Default::default()
        };
        match request(None, Some(q)).source().unwrap() {
            ExportSource::Filter(f) => assert_eq!(f.year, Some(2026)),
            other => panic!("unexpected {other:?}"),
        }
    }

    #[test]
    fn request_rejects_bad_filter() {
        let q = VideoFilterQuery {
            year: Some("x".into()),
            ..Default::default()
        };
        assert!(matches!(
            request(None, Some(q)).source().unwrap_err(),
            ExportRequestError::Filter(_)
        ));
    }

    #[test]
    fn old_page_request_still_parses() {
        let r: ExportRequest = serde_json::from_str(
            r#"{"video_ids":["a"],"project_name":"P","use_original_files":true}"#,
        )
        .unwrap();
        assert!(!r.number_by_date && !r.notes_file && !r.best_only);
        assert!(r.source().is_ok());
    }

    #[test]
    fn export_dir_inside_base_is_ok() {
        let base = temp("ok");
        let dir = resolve_export_dir(&base, "2026_x").unwrap();
        assert!(dir.starts_with(base.canonicalize().unwrap()));
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn export_dir_outside_base_is_400() {
        let base = temp("out");
        for name in ["../escape", "a/b", ".."] {
            let err = resolve_export_dir(&base, name).unwrap_err();
            assert!(matches!(err, AppError::BadRequest(_)), "{name}");
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn export_dir_symlink_out_is_400() {
        let base = temp("link");
        let elsewhere = temp("elsewhere");
        std::os::unix::fs::symlink(&elsewhere, base.join("evil")).unwrap();
        let err = resolve_export_dir(&base, "evil").unwrap_err();
        assert!(matches!(err, AppError::BadRequest(_)));
        std::fs::remove_dir_all(&base).unwrap();
        std::fs::remove_dir_all(&elsewhere).unwrap();
    }

    #[tokio::test]
    async fn copy_never_overwrites_and_keeps_source() {
        let dir = temp("copy");
        let src = dir.join("src.mp4");
        let dest = dir.join("dest.mp4");
        std::fs::write(&src, b"video").unwrap();
        std::fs::write(&dest, b"old").unwrap();

        let err = copy_new(&src, &dest).await.unwrap_err();
        assert!(matches!(err, AppError::Conflict(_)));
        assert_eq!(std::fs::read(&dest).unwrap(), b"old");

        let fresh = dir.join("fresh.mp4");
        copy_new(&src, &fresh).await.unwrap();
        assert_eq!(std::fs::read(&fresh).unwrap(), b"video");
        assert!(src.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn notes_heading_keeps_original_project_name() {
        let day = NaiveDate::from_ymd_opt(2026, 7, 4).unwrap();
        let item = |id: &str, file: &str, best: bool, note: Option<&str>| ExportItem {
            id: id.into(),
            file_name: file.into(),
            title: None,
            day,
            created_date: None,
            duration_ms: None,
            file_size: None,
            best,
            note: note.map(String::from),
            boxes: vec![],
            events: vec!["Fake Camp Week".into()],
            tags: vec![],
        };
        let items = vec![
            item("a", "CLIP_0001.MP4", true, Some("Jumped off the fake dock")),
            item("b", "CLIP_0002.MP4", false, None),
        ];
        let names = vec![
            "001_2026-07-04_CLIP_0001.MP4".to_string(),
            "002_2026-07-04_CLIP_0002.MP4".to_string(),
        ];
        let text = build_notes_text(
            "Sample Lake Trip",
            NaiveDate::from_ymd_opt(2026, 12, 20).unwrap(),
            &items,
            &names,
            vec![(day, "Rainy morning at Sample Lake".into())],
        );
        let expected = "Sample Lake Trip\nExported 2026-12-20, 2 clips\n\n== 2026-07-04 · Fake Camp Week ==\nDay note: Rainy morning at Sample Lake\n\n001_2026-07-04_CLIP_0001.MP4  [Best]\n    Jumped off the fake dock\n\n002_2026-07-04_CLIP_0002.MP4\n";
        assert_eq!(text, expected);
    }

    #[test]
    fn notes_file_name_follows_flag() {
        assert_eq!(notes_file_name(true).as_deref(), Some("notes.txt"));
        assert_eq!(notes_file_name(false), None);
    }
}
