//! Milestones as people see them (`spec/FORMAT.md` §7). Pure functions over events: no I/O, no clock.
//! Every input is the visible events of one paper, already sorted for display.

use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};

use super::{DeviceId, Event, EventBody, Mark, MilestoneReason};

/// A milestone with its current name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Milestone {
    /// The `id` of the `milestone` line.
    pub id: String,
    /// Wall-clock time of the milestone line, for display only.
    pub ts: String,
    /// Why the milestone was made.
    pub reason: MilestoneReason,
    /// The current name: the latest rename by display order, else the label it was made with.
    pub label: Option<String>,
    /// The cut that defines the state at this milestone.
    pub upto: BTreeMap<DeviceId, u64>,
}

/// Line diff operation matching the IPC contract.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiffOp {
    Equal,
    Add,
    Remove,
}

/// One line in a note diff.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiffLine {
    pub op: DiffOp,
    pub text: String,
}

/// A mark whose text, comment, color, or page changed between two milestones.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditedMark {
    pub key: String,
    pub before: Mark,
    pub after: Mark,
    pub note_diff: Vec<DiffLine>,
}

/// Difference between two milestones (`from` -> `to`) for one paper.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MilestoneDiff {
    pub from: String,
    pub to: String,
    pub added: Vec<Mark>,
    pub removed: Vec<Mark>,
    pub edited: Vec<EditedMark>,
    pub note_diff: Vec<DiffLine>,
}

/// The cut of a set of events: for each device with events, its highest `seq`.
/// A device with no events is left out, so no entry is ever 0.
pub fn cut_of(display_events: &[Event]) -> BTreeMap<DeviceId, u64> {
    let mut cut: BTreeMap<DeviceId, u64> = BTreeMap::new();
    for ev in display_events {
        let top = cut.entry(ev.device.clone()).or_insert(0);
        if ev.seq > *top {
            *top = ev.seq;
        }
    }
    cut
}

/// Lists the milestones in display order, each with its current name.
/// A rename that names a milestone not in `display_events` has no effect.
pub fn milestones(display_events: &[Event]) -> Vec<Milestone> {
    let mut out: Vec<Milestone> = display_events
        .iter()
        .filter_map(|ev| match &ev.body {
            EventBody::Milestone(p) => Some(Milestone {
                id: ev.id.clone(),
                ts: ev.ts.clone(),
                reason: p.reason,
                label: p.label.clone(),
                upto: p.upto.clone(),
            }),
            _ => None,
        })
        .collect();
    for ev in display_events {
        if let EventBody::MilestoneRename(r) = &ev.body {
            if let Some(m) = out.iter_mut().find(|m| m.id == r.milestone) {
                m.label = r.label.clone();
            }
        }
    }
    out
}

/// True when the history has changed since the last milestone: a mark was imported with a `seq`
/// above that milestone's cut. Before any milestone, any mark counts as a change.
/// Renames, restores, and milestones themselves are not mark additions.
pub fn changed_since_last(display_events: &[Event]) -> bool {
    let active = active_view_events(display_events);
    let cut = milestones(display_events)
        .last()
        .map(|m| m.upto.clone())
        .unwrap_or_default();
    active.iter().any(|ev| {
        matches!(ev.body, EventBody::MarkImport(_))
            && ev.seq > cut.get(&ev.device).copied().unwrap_or(0)
    })
}

/// Projects `display_events` through the latest valid `milestone_restore` in display order
/// (`spec/FORMAT.md` §7). Returns visible events belonging to the target milestone state plus any
/// events written after the restorer looked (`seq > seen[device]`).
pub fn active_view_events(display_events: &[Event]) -> Vec<Event> {
    let all_milestones = milestones(display_events);
    let last_restore = display_events.iter().rev().find_map(|ev| match &ev.body {
        EventBody::MilestoneRestore(payload) => all_milestones
            .iter()
            .find(|m| m.id == payload.milestone)
            .map(|target| (target, payload)),
        _ => None,
    });

    let Some((target, restore)) = last_restore else {
        return display_events.to_vec();
    };

    display_events
        .iter()
        .filter(|ev| {
            let in_target = ev.seq <= target.upto.get(&ev.device).copied().unwrap_or(0);
            let post_restore = ev.seq > restore.seen.get(&ev.device).copied().unwrap_or(0);
            in_target || post_restore
        })
        .cloned()
        .collect()
}

/// Reconstructs the deduplicated marks currently active after applying the latest valid restore
/// (`spec/FORMAT.md` §7), or all visible marks if no restore has occurred.
pub fn marks_at_current_view(display_events: &[Event]) -> Vec<Mark> {
    let active = active_view_events(display_events);
    marks_at_cut(&active, &cut_of(&active))
}

/// Reconstructs the deduplicated marks present at `cut` in display order.
pub fn marks_at_cut(display_events: &[Event], cut: &BTreeMap<DeviceId, u64>) -> Vec<Mark> {
    let mut by_key: HashMap<String, Mark> = HashMap::new();
    for ev in display_events {
        let max_seq = cut.get(&ev.device).copied().unwrap_or(0);
        if ev.seq <= max_seq {
            if let EventBody::MarkImport(mark) = &ev.body {
                by_key.insert(mark.key.clone(), mark.clone());
            }
        }
    }
    let mut marks: Vec<Mark> = by_key.into_values().collect();
    marks.sort_by(|a, b| a.key.cmp(&b.key));
    marks
}

/// Computes an LCS-based line diff between two optional text blocks.
pub fn diff_line_slices(before: Option<&str>, after: Option<&str>) -> Vec<DiffLine> {
    let old_lines: Vec<&str> = before.map(|s| s.lines().collect()).unwrap_or_default();
    let new_lines: Vec<&str> = after.map(|s| s.lines().collect()).unwrap_or_default();
    let n = old_lines.len();
    let m = new_lines.len();
    let mut lcs = vec![vec![0usize; m + 1]; n + 1];

    for i in (0..n).rev() {
        for j in (0..m).rev() {
            lcs[i][j] = if old_lines[i] == new_lines[j] {
                lcs[i + 1][j + 1] + 1
            } else {
                lcs[i + 1][j].max(lcs[i][j + 1])
            };
        }
    }

    let mut out = Vec::new();
    let (mut i, mut j) = (0, 0);
    while i < n && j < m {
        if old_lines[i] == new_lines[j] {
            out.push(DiffLine {
                op: DiffOp::Equal,
                text: old_lines[i].to_owned(),
            });
            i += 1;
            j += 1;
        } else if lcs[i + 1][j] >= lcs[i][j + 1] {
            out.push(DiffLine {
                op: DiffOp::Remove,
                text: old_lines[i].to_owned(),
            });
            i += 1;
        } else {
            out.push(DiffLine {
                op: DiffOp::Add,
                text: new_lines[j].to_owned(),
            });
            j += 1;
        }
    }
    while i < n {
        out.push(DiffLine {
            op: DiffOp::Remove,
            text: old_lines[i].to_owned(),
        });
        i += 1;
    }
    while j < m {
        out.push(DiffLine {
            op: DiffOp::Add,
            text: new_lines[j].to_owned(),
        });
        j += 1;
    }
    out
}

fn mark_changed(before: &Mark, after: &Mark) -> bool {
    before.kind != after.kind
        || before.text != after.text
        || before.comment != after.comment
        || before.color != after.color
        || before.page_index != after.page_index
}

/// Computes the diff between two milestones (`from_id` -> `to_id`), or `None` if either is missing.
pub fn compute_milestone_diff(
    display_events: &[Event],
    from_id: &str,
    to_id: &str,
) -> Option<MilestoneDiff> {
    let list = milestones(display_events);
    let from_m = list.iter().find(|m| m.id == from_id)?;
    let to_m = list.iter().find(|m| m.id == to_id)?;

    let before_marks = marks_at_cut(display_events, &from_m.upto);
    let after_marks = marks_at_cut(display_events, &to_m.upto);

    let before_map: HashMap<&str, &Mark> =
        before_marks.iter().map(|m| (m.key.as_str(), m)).collect();
    let after_map: HashMap<&str, &Mark> = after_marks.iter().map(|m| (m.key.as_str(), m)).collect();

    let mut added = Vec::new();
    let mut edited = Vec::new();
    for mark in &after_marks {
        match before_map.get(mark.key.as_str()) {
            None => added.push(mark.clone()),
            Some(prev) if mark_changed(prev, mark) => {
                let note_diff = diff_line_slices(prev.comment.as_deref(), mark.comment.as_deref());
                edited.push(EditedMark {
                    key: mark.key.clone(),
                    before: (*prev).clone(),
                    after: mark.clone(),
                    note_diff,
                });
            }
            Some(_) => {}
        }
    }

    let mut removed = Vec::new();
    for mark in &before_marks {
        if !after_map.contains_key(mark.key.as_str()) {
            removed.push(mark.clone());
        }
    }

    Some(MilestoneDiff {
        from: from_id.to_owned(),
        to: to_id.to_owned(),
        added,
        removed,
        edited,
        note_diff: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{MilestonePayload, FORMAT_VERSION};

    fn make_mark(key: &str, text: &str, comment: Option<&str>) -> Mark {
        Mark {
            key: key.to_owned(),
            kind: "highlight".to_owned(),
            text: Some(text.to_owned()),
            comment: comment.map(str::to_owned),
            color: Some("#ffd400".to_owned()),
            page_index: Some(1),
            added: Some("2026-11-01T00:00:00Z".to_owned()),
            modified: None,
        }
    }

    #[test]
    fn compute_milestone_diff_tracks_added_removed_and_edited() {
        let dev = DeviceId::new("dev-1").expect("valid device");
        let events = vec![
            Event {
                v: FORMAT_VERSION,
                id: "e1".into(),
                device: dev.clone(),
                seq: 1,
                ts: "2026-11-01T00:00:00Z".into(),
                author: "Me".into(),
                body: EventBody::MarkImport(make_mark("k1", "Alpha", Some("Old note"))),
            },
            Event {
                v: FORMAT_VERSION,
                id: "m1".into(),
                device: dev.clone(),
                seq: 2,
                ts: "2026-11-01T00:01:00Z".into(),
                author: "Me".into(),
                body: EventBody::Milestone(MilestonePayload {
                    label: Some("First".into()),
                    reason: MilestoneReason::Import,
                    upto: BTreeMap::from([(dev.clone(), 1)]),
                }),
            },
            Event {
                v: FORMAT_VERSION,
                id: "e2".into(),
                device: dev.clone(),
                seq: 3,
                ts: "2026-11-02T00:00:00Z".into(),
                author: "Me".into(),
                body: EventBody::MarkImport(make_mark("k1", "Alpha", Some("New note"))),
            },
            Event {
                v: FORMAT_VERSION,
                id: "e3".into(),
                device: dev.clone(),
                seq: 4,
                ts: "2026-11-02T00:00:01Z".into(),
                author: "Me".into(),
                body: EventBody::MarkImport(make_mark("k2", "Beta", None)),
            },
            Event {
                v: FORMAT_VERSION,
                id: "m2".into(),
                device: dev.clone(),
                seq: 5,
                ts: "2026-11-02T00:01:00Z".into(),
                author: "Me".into(),
                body: EventBody::Milestone(MilestonePayload {
                    label: Some("Second".into()),
                    reason: MilestoneReason::Refresh,
                    upto: BTreeMap::from([(dev, 4)]),
                }),
            },
        ];

        let diff = compute_milestone_diff(&events, "m1", "m2").expect("diff exists");
        assert_eq!(diff.added.len(), 1);
        assert_eq!(diff.added[0].key, "k2");
        assert_eq!(diff.edited.len(), 1);
        assert_eq!(diff.edited[0].key, "k1");
        assert!(diff.removed.is_empty());
        assert!(compute_milestone_diff(&events, "m1", "missing").is_none());
    }
}
