use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use super::ports::{AppError, Clock, HistoryStore, IdGenerator};
use crate::domain::{
    changed_since_last, compute_milestone_diff, cut_of, marks_at_current_view, milestones,
    DeviceId, DomainError, Event, EventBody, Mark, Milestone, MilestoneDiff, MilestonePayload,
    MilestoneReason, MilestoneRenamePayload, MilestoneRestorePayload, PaperId, PurgePayload,
    FORMAT_VERSION, MAX_LABEL_CHARS,
};

/// Use case: give or change a milestone's name by adding a `milestone_rename` line (R-11).
/// No existing line is edited.
#[derive(Debug)]
pub struct RenameMilestone<'a, S, C, I> {
    store: &'a S,
    clock: &'a C,
    ids: &'a I,
    device: DeviceId,
}

impl<'a, S, C, I> RenameMilestone<'a, S, C, I>
where
    S: HistoryStore,
    C: Clock,
    I: IdGenerator,
{
    /// Wires the use case to its ports.
    pub fn new(store: &'a S, clock: &'a C, ids: &'a I, device: DeviceId) -> Self {
        Self {
            store,
            clock,
            ids,
            device,
        }
    }

    /// Names `milestone_id`. Returns `Ok(false)` and writes nothing when that milestone is
    /// missing or hidden (`spec/FORMAT.md` §7: such a rename has no effect).
    pub fn run(
        &self,
        paper: &PaperId,
        milestone_id: &str,
        label: Option<String>,
    ) -> Result<bool, AppError> {
        if label
            .as_ref()
            .is_some_and(|l| l.chars().count() > MAX_LABEL_CHARS)
        {
            return Err(DomainError::LabelTooLong {
                max: MAX_LABEL_CHARS,
            }
            .into());
        }
        let visible = self.store.read(paper)?;
        if !milestones(&visible).iter().any(|m| m.id == milestone_id) {
            return Ok(false);
        }
        let seq = self.store.next_seq(paper, &self.device)?;
        let event = Event {
            v: FORMAT_VERSION,
            id: self.ids.next_id(),
            device: self.device.clone(),
            seq,
            ts: self.clock.now(),
            author: "Me".to_owned(),
            body: EventBody::MilestoneRename(MilestoneRenamePayload {
                milestone: milestone_id.to_owned(),
                label,
            }),
        };
        self.store.append(paper, &event)?;
        Ok(true)
    }
}

/// Lists a paper's milestones in display order, each with its current name.
pub fn list_milestones<S: HistoryStore>(
    store: &S,
    paper: &PaperId,
) -> Result<Vec<Milestone>, AppError> {
    Ok(milestones(&store.read(paper)?))
}

/// Computes the diff between two milestones for `paper` (R-12).
pub fn diff_milestones<S: HistoryStore>(
    store: &S,
    paper: &PaperId,
    from_id: &str,
    to_id: &str,
) -> Result<MilestoneDiff, AppError> {
    let visible = store.read(paper)?;
    compute_milestone_diff(&visible, from_id, to_id)
        .ok_or_else(|| AppError::MilestoneMissing(format!("{from_id}..{to_id}")))
}

/// Use case: erase a paper's history on this machine and append a purge marker hiding prior
/// events across devices (R-16, ADR 0007).
#[derive(Debug)]
pub struct ForgetPaper<'a, S, C, I> {
    store: &'a S,
    clock: &'a C,
    ids: &'a I,
    device: DeviceId,
}

impl<'a, S, C, I> ForgetPaper<'a, S, C, I>
where
    S: HistoryStore,
    C: Clock,
    I: IdGenerator,
{
    /// Wires the use case to its ports.
    pub fn new(store: &'a S, clock: &'a C, ids: &'a I, device: DeviceId) -> Self {
        Self {
            store,
            clock,
            ids,
            device,
        }
    }

    /// Computes purge coverage from visible events, deletes local device files, and records a
    /// `purge` event so other synced devices hide prior events.
    pub fn run(&self, paper: &PaperId) -> Result<usize, AppError> {
        let visible = self.store.read(paper)?;
        let mut covers: HashMap<DeviceId, u64> = HashMap::new();
        for ev in &visible {
            let entry = covers.entry(ev.device.clone()).or_insert(0);
            if ev.seq > *entry {
                *entry = ev.seq;
            }
        }
        let deleted = self.store.delete_paper_files(paper)?;
        if !covers.is_empty() {
            let seq = self.store.next_seq(paper, &self.device)?;
            let purge_event = Event {
                v: FORMAT_VERSION,
                id: self.ids.next_id(),
                device: self.device.clone(),
                seq,
                ts: self.clock.now(),
                author: "Me".to_owned(),
                body: EventBody::Purge(PurgePayload { covers }),
            };
            self.store.append(paper, &purge_event)?;
        }
        Ok(deleted)
    }
}

/// Outcome of restoring a milestone (R-13).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreReport {
    /// True when the named milestone was found in visible history and restored.
    pub restored: bool,
    /// Optional `before_restore` milestone created immediately prior when unsaved marks existed.
    pub before_restore_milestone: Option<String>,
    /// Active deduplicated marks after applying the restore cut (`spec/FORMAT.md` §7).
    pub restored_marks: Vec<Mark>,
}

/// Use case: restore active paper view back to a past milestone (`spec/FORMAT.md` §7, R-13).
/// Writes a `before_restore` milestone when changes exist since the last milestone, then appends
/// one `milestone_restore` line; existing lines remain untouched.
#[derive(Debug)]
pub struct RestoreMilestone<'a, S, C, I> {
    store: &'a S,
    clock: &'a C,
    ids: &'a I,
    device: DeviceId,
}

impl<'a, S, C, I> RestoreMilestone<'a, S, C, I>
where
    S: HistoryStore,
    C: Clock,
    I: IdGenerator,
{
    /// Wires the use case to its ports.
    pub fn new(store: &'a S, clock: &'a C, ids: &'a I, device: DeviceId) -> Self {
        Self {
            store,
            clock,
            ids,
            device,
        }
    }

    /// Restores `milestone_id`. Returns `restored = false` and writes nothing when missing or purged.
    pub fn run(&self, paper: &PaperId, milestone_id: &str) -> Result<RestoreReport, AppError> {
        let visible = self.store.read(paper)?;
        if !milestones(&visible).iter().any(|m| m.id == milestone_id) {
            return Ok(RestoreReport {
                restored: false,
                before_restore_milestone: None,
                restored_marks: marks_at_current_view(&visible),
            });
        }

        let mut before_restore_milestone = None;
        if changed_since_last(&visible) {
            let seq = self.store.next_seq(paper, &self.device)?;
            let id = self.ids.next_id();
            let ev = Event {
                v: FORMAT_VERSION,
                id: id.clone(),
                device: self.device.clone(),
                seq,
                ts: self.clock.now(),
                author: "Me".to_owned(),
                body: EventBody::Milestone(MilestonePayload {
                    label: None,
                    reason: MilestoneReason::BeforeRestore,
                    upto: cut_of(&visible),
                }),
            };
            self.store.append(paper, &ev)?;
            before_restore_milestone = Some(id);
        }

        let updated_visible = self.store.read(paper)?;
        let seen = cut_of(&updated_visible);
        let restore_seq = self.store.next_seq(paper, &self.device)?;
        let restore_ev = Event {
            v: FORMAT_VERSION,
            id: self.ids.next_id(),
            device: self.device.clone(),
            seq: restore_seq,
            ts: self.clock.now(),
            author: "Me".to_owned(),
            body: EventBody::MilestoneRestore(MilestoneRestorePayload {
                milestone: milestone_id.to_owned(),
                seen,
            }),
        };
        self.store.append(paper, &restore_ev)?;

        let final_visible = self.store.read(paper)?;
        Ok(RestoreReport {
            restored: true,
            before_restore_milestone,
            restored_marks: marks_at_current_view(&final_visible),
        })
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use super::*;
    use crate::application::{LogWriter, ReadReport, StoreError};
    use crate::domain::visible;

    struct MemStore(RefCell<Vec<Event>>);
    struct FixedClock(&'static str);
    struct SeqIds(RefCell<u64>);

    impl HistoryStore for MemStore {
        fn next_seq(&self, _paper: &PaperId, device: &DeviceId) -> Result<u64, StoreError> {
            let max = self
                .0
                .borrow()
                .iter()
                .filter(|e| &e.device == device)
                .map(|e| e.seq)
                .max()
                .unwrap_or(0);
            Ok(max + 1)
        }
        fn append(&self, _paper: &PaperId, event: &Event) -> Result<(), StoreError> {
            self.0.borrow_mut().push(event.clone());
            Ok(())
        }
        fn read_report(&self, _paper: &PaperId) -> Result<ReadReport, StoreError> {
            let raw = self.0.borrow().clone();
            let vis = visible(&raw, &[]);
            Ok(ReadReport {
                raw_events: raw.clone(),
                merged_events: raw,
                visible_events: vis.visible,
                skipped_lines: 0,
                bad_lines: HashMap::new(),
                other_lines: 0,
                files_scanned: 1,
                hidden_count: 0,
            })
        }
    }

    impl Clock for FixedClock {
        fn now(&self) -> String {
            self.0.to_owned()
        }
    }

    impl IdGenerator for SeqIds {
        fn next_id(&self) -> String {
            let mut n = self.0.borrow_mut();
            *n += 1;
            format!("00000000-0000-4000-8000-{:012x}", *n)
        }
    }

    #[allow(dead_code)]
    fn _unused_writer_trait_check<W: LogWriter>(_w: W) {}

    fn mk_mark(key: &str, text: &str) -> Mark {
        Mark {
            key: key.to_owned(),
            kind: "highlight".to_owned(),
            text: Some(text.to_owned()),
            comment: None,
            color: Some("#ffd400".to_owned()),
            page_index: Some(0),
            added: Some("2026-12-01T00:00:00Z".to_owned()),
            modified: None,
        }
    }

    #[test]
    fn restore_of_restore_preserves_append_only_events() {
        let dev = DeviceId::new("dev-a").expect("dev");
        let paper = PaperId::new("z_6WG6QNHB").expect("paper");
        let store = MemStore(RefCell::new(vec![
            Event {
                v: FORMAT_VERSION,
                id: "00000000-0000-4000-8000-0000000000a1".into(),
                device: dev.clone(),
                seq: 1,
                ts: "2026-12-01T00:00:00Z".into(),
                author: "Me".into(),
                body: EventBody::MarkImport(mk_mark("k1", "Alpha")),
            },
            Event {
                v: FORMAT_VERSION,
                id: "00000000-0000-4000-8000-0000000000m1".into(),
                device: dev.clone(),
                seq: 2,
                ts: "2026-12-01T00:01:00Z".into(),
                author: "Me".into(),
                body: EventBody::Milestone(MilestonePayload {
                    label: Some("M1".into()),
                    reason: MilestoneReason::Import,
                    upto: std::collections::BTreeMap::from([(dev.clone(), 1)]),
                }),
            },
            Event {
                v: FORMAT_VERSION,
                id: "00000000-0000-4000-8000-0000000000a2".into(),
                device: dev.clone(),
                seq: 3,
                ts: "2026-12-01T00:02:00Z".into(),
                author: "Me".into(),
                body: EventBody::MarkImport(mk_mark("k2", "Beta")),
            },
        ]));

        let clock = FixedClock("2026-12-01T00:05:00Z");
        let ids = SeqIds(RefCell::new(10));
        let usecase = RestoreMilestone::new(&store, &clock, &ids, dev);

        let missing = usecase.run(&paper, "missing-id").expect("missing check");
        assert!(!missing.restored);
        assert_eq!(store.0.borrow().len(), 3);

        let res1 = usecase
            .run(&paper, "00000000-0000-4000-8000-0000000000m1")
            .expect("restore m1");
        assert!(res1.restored);
        let before_id = res1.before_restore_milestone.expect("before_restore id");
        assert_eq!(res1.restored_marks.len(), 1);
        assert_eq!(res1.restored_marks[0].key, "k1");

        // Restore the before_restore milestone -> undoes the restore cleanly!
        let res2 = usecase.run(&paper, &before_id).expect("undo restore");
        assert!(res2.restored);
        assert_eq!(res2.restored_marks.len(), 2);
        // Existing events stayed untouched; new events were strictly appended.
        assert_eq!(store.0.borrow()[0].seq, 1);
        assert_eq!(store.0.borrow()[2].seq, 3);
    }
}
