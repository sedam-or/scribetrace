use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::application::StoreError;
use crate::domain::{Mark, PaperId, MAX_LINE_BYTES};

const OBSIDIAN_MANAGED_MARKER: &str = "<!-- scribetrace:managed -->";

/// Outcome of a one-way export to an Obsidian subfolder (R-17).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ObsidianExportReport {
    pub written: usize,
    pub skipped: usize,
    pub target_path: String,
}

fn notes_dir(workspace_root: &Path) -> std::path::PathBuf {
    workspace_root.join(".scribetrace").join("notes")
}

fn note_file(workspace_root: &Path, paper: &PaperId) -> std::path::PathBuf {
    notes_dir(workspace_root).join(format!("{}.md", paper.as_str()))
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

/// Reads the plain Markdown note for `paper` inside `<workspace>/.scribetrace/notes/` (R-14).
pub fn read_paper_note(workspace_root: &Path, paper: &PaperId) -> Result<String, StoreError> {
    let path = note_file(workspace_root, paper);
    match fs::read_to_string(path) {
        Ok(content) => Ok(content),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(e.into()),
    }
}

/// Saves the plain Markdown note for `paper` inside `<workspace>/.scribetrace/notes/` (R-14).
pub fn save_paper_note(
    workspace_root: &Path,
    paper: &PaperId,
    content: &str,
) -> Result<(), StoreError> {
    if content.len() > MAX_LINE_BYTES {
        return Err(StoreError::Encode("note exceeds 1 MB limit".to_owned()));
    }
    fs::create_dir_all(notes_dir(workspace_root))?;
    let clean = sanitize_plain_text(content);
    fs::write(note_file(workspace_root, paper), clean.as_bytes())?;
    Ok(())
}

/// Exports one paper's notes and marks into `<export_root>/ScribeTrace/<paper>.md` (R-17).
/// Overwrites only files that carry ScribeTrace's managed marker.
pub fn export_to_obsidian(
    workspace_root: &Path,
    export_root: &Path,
    paper: &PaperId,
    title: &str,
    marks: &[Mark],
) -> Result<ObsidianExportReport, StoreError> {
    let subfolder = export_root.join("ScribeTrace");
    fs::create_dir_all(&subfolder)?;
    let target = subfolder.join(format!("{}.md", paper.as_str()));
    let target_path = target.to_string_lossy().into_owned();

    if target.exists() {
        let existing = fs::read_to_string(&target)?;
        if !existing.starts_with(OBSIDIAN_MANAGED_MARKER) {
            return Ok(ObsidianExportReport {
                written: 0,
                skipped: 1,
                target_path,
            });
        }
    }

    let note = read_paper_note(workspace_root, paper)?;
    let clean_title = sanitize_plain_text(title);
    let mut md = format!("{OBSIDIAN_MANAGED_MARKER}\n# {clean_title}\n\n");
    md.push_str(&format!("- Paper ID: `{}`\n\n", paper.as_str()));

    if !note.trim().is_empty() {
        md.push_str("## Notes\n\n");
        md.push_str(note.trim());
        md.push_str("\n\n");
    }

    md.push_str("## Marks\n\n");
    if marks.is_empty() {
        md.push_str("_No marks recorded yet._\n");
    } else {
        for mark in marks {
            let page = mark
                .page_index
                .map(|p| format!("p. {}", p + 1))
                .unwrap_or_else(|| "p. ?".to_owned());
            let quote = mark
                .text
                .as_deref()
                .map(sanitize_plain_text)
                .unwrap_or_else(|| mark.kind.clone());
            md.push_str(&format!("> {quote}\n> — {page}\n"));
            if let Some(comment) = &mark.comment {
                let clean_comment = sanitize_plain_text(comment);
                if !clean_comment.trim().is_empty() {
                    md.push_str(&format!("\n{}\n", clean_comment.trim()));
                }
            }
            md.push('\n');
        }
    }

    fs::write(&target, md.as_bytes())?;
    Ok(ObsidianExportReport {
        written: 1,
        skipped: 0,
        target_path,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn notes_roundtrip_and_obsidian_respects_user_edits() {
        let ws = tempdir().expect("temp ws");
        let obsidian = tempdir().expect("temp obsidian");
        let paper = PaperId::new("z_6WG6QNHB").expect("valid paper");

        assert_eq!(read_paper_note(ws.path(), &paper).expect("read empty"), "");
        save_paper_note(ws.path(), &paper, "My synthesis note").expect("save note");
        assert_eq!(
            read_paper_note(ws.path(), &paper).expect("read saved"),
            "My synthesis note"
        );

        let report1 = export_to_obsidian(ws.path(), obsidian.path(), &paper, "Attention", &[])
            .expect("export");
        assert_eq!(report1.written, 1);
        assert_eq!(report1.skipped, 0);

        // Simulate user editing exported Obsidian file by removing the managed marker.
        fs::write(&report1.target_path, "# My custom Obsidian note\n").expect("user edit");
        let report2 =
            export_to_obsidian(ws.path(), obsidian.path(), &paper, "Attention", &[]).expect("skip");
        assert_eq!(report2.written, 0);
        assert_eq!(report2.skipped, 1);
    }
}
