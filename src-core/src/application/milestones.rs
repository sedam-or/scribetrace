use std::collections::HashMap;

use super::ports::{AppError, Clock, HistoryStore, IdGenerator};
use crate::domain::{
    compute_milestone_diff, milestones, DeviceId, DomainError, Event, EventBody, Milestone,
    MilestoneDiff, MilestoneRenamePayload, PaperId, PurgePayload, FORMAT_VERSION, MAX_LABEL_CHARS,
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
