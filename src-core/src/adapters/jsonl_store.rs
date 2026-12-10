use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Summary of local device files hidden by a cross-device `purge` tombstone (R-16).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PurgeCleanupStatus {
    pub hidden_count: usize,
    pub hidden_files: usize,
}

use crate::application::{HistoryStore, LogWriter, ReadReport, StoreError};
use crate::domain::{
    classify_line, merge_events, sort_for_display, visible, DeviceId, Event, EventBody, LineClass,
    PaperId, Purge, MAX_LINE_BYTES,
};

/// Per-device JSONL files at `<workspace>/.scribetrace/papers/<paper-id>/<device-id>.jsonl`.
#[derive(Debug, Clone)]
pub struct FsHistoryStore {
    root: PathBuf,
}

enum LineRead {
    Valid(Vec<u8>),
    TooLarge,
    Eof,
}

fn read_line_bounded<R: BufRead>(reader: &mut R, max_bytes: usize) -> std::io::Result<LineRead> {
    let mut buf = Vec::new();
    let mut too_large = false;
    let max_with_newline = max_bytes.saturating_add(1);

    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            if buf.is_empty() {
                return Ok(LineRead::Eof);
            }
            if too_large || buf.len() > max_bytes {
                return Ok(LineRead::TooLarge);
            } else {
                return Ok(LineRead::Valid(buf));
            }
        }

        let newline_pos = available.iter().position(|&b| b == b'\n');
        let take_bytes = match newline_pos {
            Some(pos) => pos + 1,
            None => available.len(),
        };

        if !too_large {
            let space_remaining = max_with_newline.saturating_sub(buf.len());
            if take_bytes <= space_remaining {
                buf.extend_from_slice(&available[..take_bytes]);
                if newline_pos.is_some() {
                    let content_len = if buf.ends_with(b"\n") {
                        buf.len() - 1
                    } else {
                        buf.len()
                    };
                    if content_len > max_bytes {
                        too_large = true;
                        buf.clear();
                    }
                }
            } else {
                too_large = true;
                buf.clear();
            }
        }

        reader.consume(take_bytes);

        if newline_pos.is_some() {
            return if too_large {
                Ok(LineRead::TooLarge)
            } else {
                Ok(LineRead::Valid(buf))
            };
        }
    }
}

/// Result of scanning one history file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileScan {
    pub events: Vec<Event>,
    pub skipped_lines: usize,
    pub bad_lines: HashMap<String, usize>,
    pub other_lines: usize,
    pub last_event: Option<Event>,
    pub max_seq: u64,
    pub ends_with_newline: bool,
}

fn scan_file(path: &Path) -> Result<FileScan, StoreError> {
    let file = match File::open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Ok(FileScan {
                events: Vec::new(),
                skipped_lines: 0,
                bad_lines: HashMap::new(),
                other_lines: 0,
                last_event: None,
                max_seq: 0,
                ends_with_newline: true,
            });
        }
        Err(e) => return Err(e.into()),
    };

    let expected_device = path.file_stem().and_then(|s| s.to_str()).unwrap_or("");

    let mut reader = BufReader::new(file);
    let mut events = Vec::new();
    let mut skipped_lines = 0;
    let mut bad_lines: HashMap<String, usize> = HashMap::new();
    let mut other_lines = 0;
    let mut last_event = None;
    let mut max_seq = 0;
    let mut ends_with_newline = true;

    loop {
        match read_line_bounded(&mut reader, MAX_LINE_BYTES)? {
            LineRead::Eof => break,
            LineRead::TooLarge => {
                skipped_lines += 1;
                *bad_lines.entry("too_long".to_string()).or_insert(0) += 1;
                ends_with_newline = true;
            }
            LineRead::Valid(mut bytes) => {
                if bytes.is_empty() {
                    continue;
                }
                ends_with_newline = bytes.ends_with(b"\n");
                while bytes.ends_with(b"\n") || bytes.ends_with(b"\r") {
                    bytes.pop();
                }
                if bytes.iter().all(|b| b.is_ascii_whitespace()) {
                    continue;
                }
                match classify_line(&bytes) {
                    LineClass::Valid(ev) => {
                        if ev.device.as_str() != expected_device {
                            // spec/FORMAT.md §2: device MUST equal the file name without .jsonl
                            skipped_lines += 1;
                            *bad_lines.entry("bad_value".to_string()).or_insert(0) += 1;
                            if ev.seq > max_seq {
                                max_seq = ev.seq;
                            }
                        } else {
                            if ev.seq > max_seq {
                                max_seq = ev.seq;
                            }
                            last_event = Some((*ev).clone());
                            events.push(*ev);
                        }
                    }
                    LineClass::Other { .. } => {
                        // Envelope is valid. Enforce device == file stem.
                        if let Ok(Value::Object(map)) = serde_json::from_slice::<Value>(&bytes) {
                            let dev_str = map.get("device").and_then(|v| v.as_str()).unwrap_or("");
                            if dev_str != expected_device {
                                skipped_lines += 1;
                                *bad_lines.entry("bad_value".to_string()).or_insert(0) += 1;
                            } else {
                                other_lines += 1;
                            }
                            if let Some(s) = map.get("seq").and_then(|v| v.as_u64()) {
                                if s > max_seq {
                                    max_seq = s;
                                }
                            }
                        } else {
                            other_lines += 1;
                        }
                    }
                    LineClass::Bad(bad) => {
                        skipped_lines += 1;
                        *bad_lines.entry(bad.code().to_string()).or_insert(0) += 1;
                        // Lenient sequence recovery from corrupted line
                        if let Ok(Value::Object(map)) = serde_json::from_slice::<Value>(&bytes) {
                            if let Some(s) = map.get("seq").and_then(|v| v.as_u64()) {
                                if s > max_seq {
                                    max_seq = s;
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    Ok(FileScan {
        events,
        skipped_lines,
        bad_lines,
        other_lines,
        last_event,
        max_seq,
        ends_with_newline,
    })
}

impl FsHistoryStore {
    /// A store rooted at the project folder `workspace`.
    pub fn new(workspace: impl AsRef<Path>) -> Self {
        Self {
            root: workspace.as_ref().join(".scribetrace").join("papers"),
        }
    }

    /// Ids of the papers that have a folder under `.scribetrace/papers/`, sorted.
    /// Names that are not valid ids, and anything that is not a real directory (a symlink
    /// included), are ignored (spec/FORMAT.md section 1).
    pub fn list_papers(&self) -> Result<Vec<PaperId>, StoreError> {
        let entries = match fs::read_dir(&self.root) {
            Ok(e) => e,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(e.into()),
        };
        let mut papers = Vec::new();
        for entry in entries {
            let entry = entry?;
            if !entry.file_type()?.is_dir() {
                continue;
            }
            let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
                continue;
            };
            if let Ok(id) = PaperId::new(name) {
                papers.push(id);
            }
        }
        papers.sort();
        Ok(papers)
    }

    /// Returns the directory path for `paper`.
    pub fn paper_dir(&self, paper: &PaperId) -> PathBuf {
        self.root.join(paper.as_str())
    }

    /// Returns the file path for `paper` and `device`.
    pub fn device_file(&self, paper: &PaperId, device: &DeviceId) -> PathBuf {
        self.paper_dir(paper)
            .join(format!("{}.jsonl", device.as_str()))
    }

    /// Inspects the device file for `paper` and `device`, returning the scan summary.
    pub fn inspect_device_file(
        &self,
        paper: &PaperId,
        device: &DeviceId,
    ) -> Result<FileScan, StoreError> {
        scan_file(&self.device_file(paper, device))
    }

    /// Appends an event using an injectable [`LogWriter`] implementation (Slice 2, R-10).
    pub fn append_with_writer<W: LogWriter>(
        &self,
        paper: &PaperId,
        event: &Event,
        writer: &mut W,
    ) -> Result<(), StoreError> {
        fs::create_dir_all(self.paper_dir(paper))?;

        let mut line =
            serde_json::to_string(event).map_err(|e| StoreError::Encode(e.to_string()))?;
        line.push('\n');

        writer.write_all(line.as_bytes())?;
        writer.sync_data()?;
        Ok(())
    }

    /// Computes covered local `.jsonl` files (containing only purged events, never `purge`
    /// markers themselves) plus stale Studio state files for `paper` (R-16).
    fn find_purge_cleanup_targets(
        &self,
        workspace: Option<&Path>,
        paper: &PaperId,
    ) -> Result<(usize, Vec<PathBuf>), StoreError> {
        let report = self.read_report(paper)?;
        let purges: Vec<Purge> = report
            .merged_events
            .iter()
            .filter_map(|ev| match &ev.body {
                EventBody::Purge(p) => Some(Purge::new(
                    ev.id.clone(),
                    ev.device.clone(),
                    ev.seq,
                    ev.ts.clone(),
                    p.covers.clone(),
                )),
                _ => None,
            })
            .collect();
        if purges.is_empty() || report.hidden_count == 0 {
            return Ok((0, Vec::new()));
        }

        let vis = visible(&report.merged_events, &purges);
        let mut targets = Vec::new();
        let dir = self.paper_dir(paper);
        if let Ok(entries) = fs::read_dir(&dir) {
            let mut paths: Vec<PathBuf> = entries
                .filter_map(Result::ok)
                .map(|e| e.path())
                .filter(|p| p.is_file() && p.extension().is_some_and(|x| x == "jsonl"))
                .collect();
            paths.sort();
            for path in paths {
                let scan = scan_file(&path)?;
                let has_purge = scan
                    .events
                    .iter()
                    .any(|ev| matches!(ev.body, EventBody::Purge(_)));
                let non_purge_count = scan
                    .events
                    .iter()
                    .filter(|ev| !matches!(ev.body, EventBody::Purge(_)))
                    .count();
                if has_purge || non_purge_count == 0 {
                    continue;
                }
                let all_covered = scan.events.iter().all(|ev| {
                    vis.effective_covers
                        .get(&ev.device)
                        .is_some_and(|&cov| cov > 0 && ev.seq <= cov)
                });
                if all_covered {
                    targets.push(path);
                }
            }
        }

        if let Some(ws) = workspace {
            let studio_path = ws
                .join(".scribetrace")
                .join("studio")
                .join(format!("{}.json", paper.as_str()));
            if vis.visible.is_empty() && studio_path.is_file() {
                targets.push(studio_path);
            }
        }

        Ok((report.hidden_count, targets))
    }

    /// Reports how many local files remain covered by a synced cross-device `purge` (R-16).
    pub fn check_purge_cleanup(
        &self,
        workspace: Option<&Path>,
        paper: &PaperId,
    ) -> Result<PurgeCleanupStatus, StoreError> {
        let (hidden_count, targets) = self.find_purge_cleanup_targets(workspace, paper)?;
        Ok(PurgeCleanupStatus {
            hidden_count,
            hidden_files: targets.len(),
        })
    }

    /// Deletes local files wholly covered by a synced cross-device `purge`, leaving the purge
    /// tombstone file intact (R-16).
    pub fn cleanup_purged_files(
        &self,
        workspace: Option<&Path>,
        paper: &PaperId,
    ) -> Result<usize, StoreError> {
        let (_, targets) = self.find_purge_cleanup_targets(workspace, paper)?;
        let mut deleted = 0usize;
        for path in targets {
            if fs::remove_file(&path).is_ok() {
                deleted += 1;
            }
        }
        Ok(deleted)
    }
}

impl HistoryStore for FsHistoryStore {
    fn next_seq(&self, paper: &PaperId, device: &DeviceId) -> Result<u64, StoreError> {
        let scan = self.inspect_device_file(paper, device)?;
        scan.max_seq
            .checked_add(1)
            .ok_or_else(|| StoreError::SequenceOverflow(device.clone()))
    }

    fn append(&self, paper: &PaperId, event: &Event) -> Result<(), StoreError> {
        fs::create_dir_all(self.paper_dir(paper))?;
        let target_file = self.device_file(paper, &event.device);

        // Check if existing file ended without a newline and repair it before appending
        if target_file.exists() {
            let scan = scan_file(&target_file)?;
            if !scan.ends_with_newline {
                let mut repair_file = OpenOptions::new().append(true).open(&target_file)?;
                repair_file.write_all(b"\n")?;
                repair_file.sync_data()?;
            }
        }

        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&target_file)?;

        self.append_with_writer(paper, event, &mut file)
    }

    fn delete_paper_files(&self, paper: &PaperId) -> Result<usize, StoreError> {
        let dir = self.paper_dir(paper);
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
            Err(e) => return Err(e.into()),
        };
        let mut deleted = 0usize;
        for entry in entries {
            let entry = entry?;
            let path = entry.path();
            if path.is_file() && path.extension().and_then(|s| s.to_str()) == Some("jsonl") {
                fs::remove_file(&path)?;
                deleted += 1;
            }
        }
        Ok(deleted)
    }

    fn read(&self, paper: &PaperId) -> Result<Vec<Event>, StoreError> {
        self.read_report(paper).map(|r| r.visible_events)
    }

    fn read_report(&self, paper: &PaperId) -> Result<ReadReport, StoreError> {
        let dir = self.paper_dir(paper);
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Ok(ReadReport {
                    raw_events: Vec::new(),
                    merged_events: Vec::new(),
                    visible_events: Vec::new(),
                    skipped_lines: 0,
                    bad_lines: HashMap::new(),
                    other_lines: 0,
                    files_scanned: 0,
                    hidden_count: 0,
                });
            }
            Err(e) => return Err(e.into()),
        };

        let mut paths: Vec<PathBuf> = entries
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|x| x == "jsonl"))
            .collect();
        paths.sort();

        let mut raw_events = Vec::new();
        let mut skipped_lines = 0;
        let mut bad_lines: HashMap<String, usize> = HashMap::new();
        let mut other_lines = 0;
        let mut files_scanned = 0;

        for path in paths {
            files_scanned += 1;
            let scan = scan_file(&path)?;
            raw_events.extend(scan.events);
            skipped_lines += scan.skipped_lines;
            other_lines += scan.other_lines;
            for (code, count) in scan.bad_lines {
                *bad_lines.entry(code).or_insert(0) += count;
            }
        }

        let merged_events = merge_events(raw_events.clone());

        let purges: Vec<Purge> = merged_events
            .iter()
            .filter_map(|ev| match &ev.body {
                EventBody::Purge(p) => Some(Purge::new(
                    ev.id.clone(),
                    ev.device.clone(),
                    ev.seq,
                    ev.ts.clone(),
                    p.covers.clone(),
                )),
                _ => None,
            })
            .collect();

        let vis = visible(&merged_events, &purges);
        let visible_events = sort_for_display(&vis.visible);

        Ok(ReadReport {
            raw_events,
            merged_events,
            visible_events,
            skipped_lines,
            bad_lines,
            other_lines,
            files_scanned,
            hidden_count: vis.hidden_count,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{Mark, PurgePayload, FORMAT_VERSION};
    use tempfile::tempdir;

    #[test]
    fn cross_device_purge_cleanup_removes_only_wholly_covered_files() {
        let ws = tempdir().expect("temp ws");
        let store = FsHistoryStore::new(ws.path());
        let paper = PaperId::new("z_6WG6QNHB").expect("paper");
        let dev_a = DeviceId::new("dev-a").expect("dev-a");
        let dev_b = DeviceId::new("dev-b").expect("dev-b");

        store
            .append(
                &paper,
                &Event {
                    v: FORMAT_VERSION,
                    id: "00000000-0000-4000-8000-000000000001".into(),
                    device: dev_a.clone(),
                    seq: 1,
                    ts: "2026-12-01T00:00:00Z".into(),
                    author: "Me".into(),
                    body: EventBody::MarkImport(Mark {
                        key: "k1".into(),
                        kind: "highlight".into(),
                        text: Some("Hidden quote".into()),
                        comment: None,
                        color: Some("#ffd400".into()),
                        page_index: Some(0),
                        added: None,
                        modified: None,
                    }),
                },
            )
            .expect("append dev-a");

        // Peer dev-b wrote a purge covering dev-a up to seq 1
        store
            .append(
                &paper,
                &Event {
                    v: FORMAT_VERSION,
                    id: "00000000-0000-4000-8000-000000000002".into(),
                    device: dev_b.clone(),
                    seq: 1,
                    ts: "2026-12-01T00:01:00Z".into(),
                    author: "Me".into(),
                    body: EventBody::Purge(PurgePayload {
                        covers: HashMap::from([(dev_a.clone(), 1)]),
                    }),
                },
            )
            .expect("append purge");

        let status = store
            .check_purge_cleanup(Some(ws.path()), &paper)
            .expect("check");
        assert_eq!(status.hidden_count, 1);
        assert_eq!(status.hidden_files, 1);

        let deleted = store
            .cleanup_purged_files(Some(ws.path()), &paper)
            .expect("cleanup");
        assert_eq!(deleted, 1);
        assert!(!store.device_file(&paper, &dev_a).exists());
        // Purge tombstone file on dev-b remains intact
        assert!(store.device_file(&paper, &dev_b).exists());

        let after = store
            .check_purge_cleanup(Some(ws.path()), &paper)
            .expect("recheck");
        assert_eq!(after.hidden_files, 0);
    }
}
