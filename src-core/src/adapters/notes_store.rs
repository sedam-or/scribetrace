use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::application::StoreError;
use crate::domain::{Mark, PaperId};

/// Maximum allowed Markdown note size per R-14 (`512 KB`).
pub const MAX_NOTE_BYTES: usize = 512 * 1024;

const OBSIDIAN_MANAGED_MARKER: &str = "<!-- scribetrace:managed -->";

/// Note read result including outside-edit detection and content fingerprint (R-14).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteReadResult {
    pub content: String,
    pub outside_edit: bool,
    pub hash: String,
}

/// Note save result reporting the updated fingerprint and whether an outside revision was kept.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSaveResult {
    pub hash: String,
    pub outside_edit: bool,
}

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

fn note_file(workspace_root: &Path, paper: &PaperId) -> PathBuf {
    notes_dir(workspace_root).join(format!("{}.md", paper.as_str()))
}

fn note_hash_file(workspace_root: &Path, paper: &PaperId) -> PathBuf {
    notes_dir(workspace_root).join(format!("{}.sha256", paper.as_str()))
}

fn note_revisions_dir(workspace_root: &Path, paper: &PaperId) -> PathBuf {
    notes_dir(workspace_root).join(format!("{}.revisions", paper.as_str()))
}

/// Computes a deterministic zero-dependency fingerprint (`len + two orthogonal 64-bit hashes`).
fn note_fingerprint(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut h1: u64 = 0xcbf29ce484222325;
    let mut h2: u64 = 0x100000001b3;
    for &b in bytes {
        h1 ^= u64::from(b);
        h1 = h1.wrapping_mul(0x100000001b3);
        h2 = h2.wrapping_mul(0x9e3779b97f4a7c15) ^ u64::from(b);
    }
    let mut out = String::with_capacity(48);
    let _ = write!(&mut out, "{}:{h1:016x}:{h2:016x}", bytes.len());
    out
}

fn archive_external_revision(
    workspace_root: &Path,
    paper: &PaperId,
    content: &str,
) -> Result<(), StoreError> {
    let rev_dir = note_revisions_dir(workspace_root, paper);
    fs::create_dir_all(&rev_dir)?;
    let existing_count = fs::read_dir(&rev_dir)
        .map(|it| it.filter_map(Result::ok).count())
        .unwrap_or(0);
    let target = rev_dir.join(format!("outside-{:04}.md", existing_count + 1));
    fs::write(target, content.as_bytes())?;
    Ok(())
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

/// Reads the note alongside outside-edit detection against ScribeTrace's last recorded hash (R-14).
/// When an external edit is detected, an archival copy is preserved under `.scribetrace/notes/<paper>.revisions/`.
pub fn read_paper_note_with_status(
    workspace_root: &Path,
    paper: &PaperId,
) -> Result<NoteReadResult, StoreError> {
    let md_path = note_file(workspace_root, paper);
    let exists = md_path.exists();
    let content = read_paper_note(workspace_root, paper)?;
    let disk_hash = note_fingerprint(&content);
    let hash_path = note_hash_file(workspace_root, paper);
    let stored_hash = fs::read_to_string(&hash_path)
        .ok()
        .map(|s| s.trim().to_owned());

    let outside_edit = match (&stored_hash, exists) {
        (Some(prev), true) if prev != &disk_hash => {
            archive_external_revision(workspace_root, paper, &content)?;
            fs::write(&hash_path, disk_hash.as_bytes())?;
            true
        }
        (None, true) => {
            fs::create_dir_all(notes_dir(workspace_root))?;
            fs::write(&hash_path, disk_hash.as_bytes())?;
            false
        }
        _ => false,
    };

    Ok(NoteReadResult {
        content,
        outside_edit,
        hash: disk_hash,
    })
}

/// Saves the plain Markdown note for `paper` inside `<workspace>/.scribetrace/notes/` (R-14).
pub fn save_paper_note(
    workspace_root: &Path,
    paper: &PaperId,
    content: &str,
) -> Result<(), StoreError> {
    save_paper_note_with_status(workspace_root, paper, content, None).map(|_| ())
}

/// Saves the Markdown note with strict `MAX_NOTE_BYTES` (512 KB) enforcement and external-edit preservation.
pub fn save_paper_note_with_status(
    workspace_root: &Path,
    paper: &PaperId,
    content: &str,
    expected_hash: Option<&str>,
) -> Result<NoteSaveResult, StoreError> {
    if content.len() > MAX_NOTE_BYTES {
        return Err(StoreError::TooLarge("note exceeds 512 KB limit".to_owned()));
    }
    let clean = sanitize_plain_text(content);
    if clean.len() > MAX_NOTE_BYTES {
        return Err(StoreError::TooLarge("note exceeds 512 KB limit".to_owned()));
    }

    fs::create_dir_all(notes_dir(workspace_root))?;
    let md_path = note_file(workspace_root, paper);
    let hash_path = note_hash_file(workspace_root, paper);

    let mut outside_edit = false;
    if md_path.exists() {
        let disk_content = fs::read_to_string(&md_path)?;
        let disk_hash = note_fingerprint(&disk_content);
        let recorded_hash = fs::read_to_string(&hash_path)
            .ok()
            .map(|s| s.trim().to_owned());
        let conflict = expected_hash.is_some_and(|exp| exp != disk_hash)
            || (expected_hash.is_none() && recorded_hash.is_some_and(|rec| rec != disk_hash));
        if conflict {
            archive_external_revision(workspace_root, paper, &disk_content)?;
            outside_edit = true;
        }
    }

    let next_hash = note_fingerprint(&clean);
    fs::write(&md_path, clean.as_bytes())?;
    fs::write(&hash_path, next_hash.as_bytes())?;

    Ok(NoteSaveResult {
        hash: next_hash,
        outside_edit,
    })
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

    #[test]
    fn notes_detect_outside_edit_preserve_revisions_and_enforce_512kb_cap() {
        let ws = tempdir().expect("temp ws");
        let paper = PaperId::new("z_6WG6QNHB").expect("valid paper");

        let s1 = save_paper_note_with_status(ws.path(), &paper, "First draft", None)
            .expect("initial save");
        assert!(!s1.outside_edit);

        // External tool edits note.md on disk without updating .sha256
        let md_path = ws.path().join(".scribetrace/notes/z_6WG6QNHB.md");
        fs::write(&md_path, "External Obsidian revision").expect("external write");

        let r1 = read_paper_note_with_status(ws.path(), &paper).expect("read after external edit");
        assert!(r1.outside_edit);
        assert_eq!(r1.content, "External Obsidian revision");

        // Another external write before user clicks save -> old copy preserved in .revisions/
        fs::write(&md_path, "Second external revision").expect("external write 2");
        let s2 = save_paper_note_with_status(
            ws.path(),
            &paper,
            "ScribeTrace merged note",
            Some(&r1.hash),
        )
        .expect("save despite external edit");
        assert!(s2.outside_edit);
        let revs: Vec<_> = fs::read_dir(ws.path().join(".scribetrace/notes/z_6WG6QNHB.revisions"))
            .expect("revisions dir")
            .filter_map(Result::ok)
            .collect();
        assert_eq!(revs.len(), 2);

        // Exceeding 512 KB returns StoreError::TooLarge cleanly
        let huge = "a".repeat(MAX_NOTE_BYTES + 1);
        let err = save_paper_note_with_status(ws.path(), &paper, &huge, Some(&s2.hash))
            .expect_err("must reject over 512 KB");
        assert!(matches!(err, StoreError::TooLarge(_)));
    }
}
