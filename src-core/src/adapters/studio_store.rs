use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::application::StoreError;
use crate::domain::{PaperId, MAX_LINE_BYTES};

/// Highlight annotation persisted inside the live Paper Studio state (`<workspace>/.scribetrace/studio/`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioHighlight {
    pub id: String,
    pub page: u32,
    pub color: String,
    pub quote: String,
    pub note: String,
    pub ts: String,
    #[serde(default)]
    pub paragraph_index: Option<u32>,
    #[serde(default)]
    pub start_offset: Option<u32>,
    #[serde(default)]
    pub end_offset: Option<u32>,
}

/// Coordinates for one freehand ink point (`f64` pixels relative to paper sheet origin).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct StudioStrokePoint {
    pub x: f64,
    pub y: f64,
}

/// Smooth freehand ink stroke captured in the Paper Studio.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StudioStroke {
    pub id: String,
    pub color: String,
    pub width: f64,
    pub points: Vec<StudioStrokePoint>,
}

/// Complete mutable working state for one paper in `<workspace>/.scribetrace/studio/<paper_id>.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioPaperState {
    pub paper_id: String,
    pub title: String,
    pub authors: Option<String>,
    pub year: Option<String>,
    pub doi: Option<String>,
    pub pdf_url: Option<String>,
    pub source_label: Option<String>,
    pub body_paragraphs: Vec<String>,
    pub highlights: Vec<StudioHighlight>,
    pub strokes: Vec<StudioStroke>,
    pub updated_at: String,
}

fn studio_dir(workspace_root: &Path) -> PathBuf {
    workspace_root.join(".scribetrace").join("studio")
}

fn studio_file(workspace_root: &Path, paper: &PaperId) -> PathBuf {
    studio_dir(workspace_root).join(format!("{}.json", paper.as_str()))
}

fn sanitize_plain_text(input: &str) -> String {
    input
        .chars()
        .filter(|&c| {
            let is_ctrl = c.is_control() && c != '\n' && c != '\t';
            let is_bidi = matches!(
                c,
                '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' | '\u{200E}' | '\u{200F}'
            );
            !is_ctrl && !is_bidi
        })
        .collect()
}

fn sanitize_stroke_coord(value: f64) -> Option<f64> {
    if value.is_finite() {
        Some(value.clamp(0.0, 1000.0))
    } else {
        None
    }
}

fn sanitize_studio_state(state: &StudioPaperState) -> StudioPaperState {
    StudioPaperState {
        paper_id: state.paper_id.clone(),
        title: sanitize_plain_text(&state.title),
        authors: state.authors.as_deref().map(sanitize_plain_text),
        year: state.year.as_deref().map(sanitize_plain_text),
        doi: state.doi.as_deref().map(sanitize_plain_text),
        pdf_url: state.pdf_url.as_deref().map(sanitize_plain_text),
        source_label: state.source_label.as_deref().map(sanitize_plain_text),
        body_paragraphs: state
            .body_paragraphs
            .iter()
            .map(|p| sanitize_plain_text(p))
            .collect(),
        highlights: state
            .highlights
            .iter()
            .map(|h| StudioHighlight {
                id: sanitize_plain_text(&h.id),
                page: h.page,
                color: sanitize_plain_text(&h.color),
                quote: sanitize_plain_text(&h.quote),
                note: sanitize_plain_text(&h.note),
                ts: sanitize_plain_text(&h.ts),
                paragraph_index: h.paragraph_index,
                start_offset: h.start_offset,
                end_offset: h.end_offset,
            })
            .collect(),
        strokes: state
            .strokes
            .iter()
            .map(|s| StudioStroke {
                id: sanitize_plain_text(&s.id),
                color: sanitize_plain_text(&s.color),
                width: if s.width.is_finite() {
                    s.width.clamp(0.5, 24.0)
                } else {
                    2.4
                },
                points: s
                    .points
                    .iter()
                    .filter_map(|pt| {
                        Some(StudioStrokePoint {
                            x: sanitize_stroke_coord(pt.x)?,
                            y: sanitize_stroke_coord(pt.y)?,
                        })
                    })
                    .collect(),
            })
            .collect(),
        updated_at: sanitize_plain_text(&state.updated_at),
    }
}

/// Loads persisted Paper Studio state if present, reading at most `MAX_LINE_BYTES` + 1 byte.
///
/// # Errors
///
/// Returns `StoreError::Io` on unreadable files other than `NotFound`, or `StoreError::Encode`
/// when the serialized JSON exceeds `MAX_LINE_BYTES` or fails to deserialize.
pub fn read_studio_paper(
    workspace_root: &Path,
    paper: &PaperId,
) -> Result<Option<StudioPaperState>, StoreError> {
    let path = studio_file(workspace_root, paper);
    let file = match File::open(&path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    let mut buf = Vec::new();
    file.take((MAX_LINE_BYTES as u64).saturating_add(1))
        .read_to_end(&mut buf)?;
    if buf.len() > MAX_LINE_BYTES {
        return Err(StoreError::Encode(
            "studio state exceeds 1 MB limit".to_owned(),
        ));
    }
    let parsed: StudioPaperState =
        serde_json::from_slice(&buf).map_err(|e| StoreError::Encode(e.to_string()))?;
    Ok(Some(parsed))
}

/// Atomically persists Paper Studio state inside `<workspace>/.scribetrace/studio/`.
///
/// # Errors
///
/// Returns `StoreError::Encode` if `paper_id` is invalid or serialized JSON exceeds `MAX_LINE_BYTES`,
/// or `StoreError::Io` if creating directories, writing `.tmp`, or renaming fails.
pub fn save_studio_paper(
    workspace_root: &Path,
    state: &StudioPaperState,
) -> Result<(), StoreError> {
    let paper = PaperId::new(&state.paper_id).map_err(|e| StoreError::Encode(e.to_string()))?;
    let clean = sanitize_studio_state(state);
    let bytes = serde_json::to_vec_pretty(&clean).map_err(|e| StoreError::Encode(e.to_string()))?;
    if bytes.len() > MAX_LINE_BYTES {
        return Err(StoreError::Encode(
            "studio state exceeds 1 MB limit".to_owned(),
        ));
    }

    let dir = studio_dir(workspace_root);
    fs::create_dir_all(&dir)?;
    let target = studio_file(workspace_root, &paper);
    let tmp = dir.join(format!(".{}.json.tmp", paper.as_str()));
    fs::write(&tmp, &bytes)?;
    fs::rename(&tmp, &target)?;
    Ok(())
}

/// Removes persisted Paper Studio file on `forget_paper`, if present.
///
/// # Errors
///
/// Returns `StoreError::Io` if the file exists and cannot be removed.
pub fn delete_studio_paper(workspace_root: &Path, paper: &PaperId) -> Result<usize, StoreError> {
    let path = studio_file(workspace_root, paper);
    match fs::remove_file(path) {
        Ok(()) => Ok(1),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(0),
        Err(e) => Err(e.into()),
    }
}

/// Lists all valid persisted studio papers in `<workspace>/.scribetrace/studio/`.
///
/// # Errors
///
/// Returns `StoreError::Io` when the studio directory exists but cannot be traversed.
pub fn list_studio_papers(workspace_root: &Path) -> Result<Vec<StudioPaperState>, StoreError> {
    let dir = studio_dir(workspace_root);
    let entries = match fs::read_dir(&dir) {
        Ok(rd) => rd,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.into()),
    };

    let mut out = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        if stem.starts_with('.') {
            continue;
        }
        let Ok(paper_id) = PaperId::new(stem) else {
            continue;
        };
        if let Ok(Some(state)) = read_studio_paper(workspace_root, &paper_id) {
            out.push(state);
        }
    }
    out.sort_by(|a, b| {
        b.updated_at
            .cmp(&a.updated_at)
            .then_with(|| a.paper_id.cmp(&b.paper_id))
    });
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn sample_state(paper_id: &str) -> StudioPaperState {
        StudioPaperState {
            paper_id: paper_id.to_owned(),
            title: "Attention Is All You Need".to_owned(),
            authors: Some("Vaswani et al.".to_owned()),
            year: Some("2017".to_owned()),
            doi: Some("10.48550/arXiv.1706.03762".to_owned()),
            pdf_url: Some("https://arxiv.org/pdf/1706.03762.pdf".to_owned()),
            source_label: Some("arXiv Direct PDF".to_owned()),
            body_paragraphs: vec!["We propose the Transformer.".to_owned()],
            highlights: vec![StudioHighlight {
                id: "hl-1".to_owned(),
                page: 1,
                color: "yellow".to_owned(),
                quote: "We propose the Transformer.".to_owned(),
                note: "Core thesis\u{202E}clean".to_owned(),
                ts: "2026-12-01T12:00:00Z".to_owned(),
                paragraph_index: Some(0),
                start_offset: Some(0),
                end_offset: Some(27),
            }],
            strokes: vec![StudioStroke {
                id: "st-1\u{202E}".to_owned(),
                color: "#b44318\u{200F}".to_owned(),
                width: 2.5,
                points: vec![
                    StudioStrokePoint { x: 10.0, y: 20.0 },
                    StudioStrokePoint {
                        x: f64::NAN,
                        y: 30.0,
                    },
                ],
            }],
            updated_at: "2026-12-01T12:00:00Z".to_owned(),
        }
    }

    #[test]
    fn studio_paper_roundtrips_sanitizes_lists_and_deletes() {
        let dir = tempdir().expect("temp dir");
        let paper = PaperId::new("doi_1706_03762").expect("paper id");
        assert_eq!(read_studio_paper(dir.path(), &paper).expect("empty"), None);

        let state = sample_state("doi_1706_03762");
        save_studio_paper(dir.path(), &state).expect("save");

        let loaded = read_studio_paper(dir.path(), &paper)
            .expect("read")
            .expect("present");
        assert_eq!(loaded.title, "Attention Is All You Need");
        assert_eq!(loaded.highlights[0].note, "Core thesisclean");
        assert_eq!(loaded.strokes.len(), 1);
        assert_eq!(loaded.strokes[0].id, "st-1");
        assert_eq!(loaded.strokes[0].color, "#b44318");
        assert_eq!(loaded.strokes[0].points.len(), 1);

        let listed = list_studio_papers(dir.path()).expect("list");
        assert_eq!(listed.len(), 1);

        assert_eq!(delete_studio_paper(dir.path(), &paper).expect("delete"), 1);
        assert_eq!(read_studio_paper(dir.path(), &paper).expect("gone"), None);
    }

    #[test]
    fn rejects_invalid_paper_id_traversal() {
        let dir = tempdir().expect("temp dir");
        let bad = sample_state("../evil");
        assert!(save_studio_paper(dir.path(), &bad).is_err());
    }
}
