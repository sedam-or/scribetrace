use std::collections::{HashMap, HashSet};

use super::external_links::is_valid_doi;
use super::import::ImportReport;
use super::ports::{AppError, Clock, HistoryStore, IdGenerator, SourceError};
use crate::domain::{
    cut_of, marks_at_current_view, DeviceId, DomainError, Event, EventBody, Mark, MilestonePayload,
    MilestoneReason, PaperId, PaperMetadataPayload, FORMAT_VERSION, MAX_LABEL_CHARS,
};

/// Use case: record native `ScribeTrace` highlights / ink marks and create one manual `Milestone`
/// in the paper's immutable per-device `.jsonl` history (`spec/FORMAT.md` §3 & §7).
#[derive(Debug)]
pub struct RecordStudioMilestone<'a, S, C, I> {
    store: &'a S,
    clock: &'a C,
    ids: &'a I,
    device: DeviceId,
}

fn mark_changed(prev: &Mark, next: &Mark) -> bool {
    prev.kind != next.kind
        || prev.text != next.text
        || prev.comment != next.comment
        || prev.color != next.color
        || prev.page_index != next.page_index
}

impl<'a, S, C, I> RecordStudioMilestone<'a, S, C, I>
where
    S: HistoryStore,
    C: Clock,
    I: IdGenerator,
{
    #[must_use]
    pub fn new(store: &'a S, clock: &'a C, ids: &'a I, device: DeviceId) -> Self {
        Self {
            store,
            clock,
            ids,
            device,
        }
    }

    /// Validates incoming marks & optional DOI, appends new or edited marks (`MarkImport`),
    /// updates DOI metadata when changed, and records one `Milestone` with `reason: Manual`.
    ///
    /// # Errors
    ///
    /// Returns `DomainError::LabelTooLong` when `label` exceeds `MAX_LABEL_CHARS`,
    /// `AppError::Source(SourceError::BadAnswer)` for invalid DOI or mark payloads,
    /// or underlying `StoreError` failures from `HistoryStore`.
    pub fn run(
        &self,
        paper: &PaperId,
        doi: Option<&str>,
        label: Option<String>,
        marks: Vec<Mark>,
    ) -> Result<ImportReport, AppError> {
        if label
            .as_ref()
            .is_some_and(|l| l.chars().count() > MAX_LABEL_CHARS)
        {
            return Err(DomainError::LabelTooLong {
                max: MAX_LABEL_CHARS,
            }
            .into());
        }
        if let Some(d) = doi {
            if !is_valid_doi(d) {
                return Err(SourceError::BadAnswer("invalid doi".to_owned()).into());
            }
        }
        for mark in &marks {
            if mark.validate().is_err() {
                return Err(SourceError::BadAnswer("invalid mark payload".to_owned()).into());
            }
        }

        let report = self.store.read_report(paper)?;
        let current_marks: HashMap<String, Mark> = marks_at_current_view(&report.visible_events)
            .into_iter()
            .map(|m| (m.key.clone(), m))
            .collect();

        // Keep track of mark keys suppressed by a prior Forget purge (absent from visible_events)
        // without blocking marks that were merely rolled back by a non-destructive restore.
        let visible_mark_keys: HashSet<&str> = report
            .visible_events
            .iter()
            .filter_map(|ev| match &ev.body {
                EventBody::MarkImport(m) => Some(m.key.as_str()),
                _ => None,
            })
            .collect();
        let purged_keys: HashSet<String> = report
            .raw_events
            .iter()
            .filter_map(|ev| match &ev.body {
                EventBody::MarkImport(m) if !visible_mark_keys.contains(m.key.as_str()) => {
                    Some(m.key.clone())
                }
                _ => None,
            })
            .collect();

        let pending_marks: Vec<Mark> = marks
            .into_iter()
            .filter(|m| {
                if purged_keys.contains(&m.key) {
                    return false;
                }
                match current_marks.get(&m.key) {
                    Some(prev) => mark_changed(prev, m),
                    None => true,
                }
            })
            .collect();

        let first = self.store.next_seq(paper, &self.device)?;
        let mut imported = 0;
        for (seq, mark) in (first..).zip(pending_marks) {
            let ev = self.event(seq, EventBody::MarkImport(mark));
            self.store.append(paper, &ev)?;
            imported += 1;
        }

        if let Some(d) = doi {
            self.record_doi_if_changed(paper, d)?;
        }

        let visible = self.store.read(paper)?;
        let milestone_seq = self.store.next_seq(paper, &self.device)?;
        let milestone_ev = self.event(
            milestone_seq,
            EventBody::Milestone(MilestonePayload {
                label,
                reason: MilestoneReason::Manual,
                upto: cut_of(&visible),
            }),
        );
        let milestone_id = milestone_ev.id.clone();
        self.store.append(paper, &milestone_ev)?;

        Ok(ImportReport {
            imported,
            milestone: Some(milestone_id),
        })
    }

    fn record_doi_if_changed(&self, paper: &PaperId, doi: &str) -> Result<(), AppError> {
        let visible = self.store.read(paper)?;
        let existing = visible
            .iter()
            .filter(|ev| ev.device == self.device)
            .filter_map(|ev| match &ev.body {
                EventBody::PaperMetadata(p) => Some((ev.seq, p)),
                _ => None,
            })
            .max_by_key(|(seq, _)| *seq)
            .map(|(_, p)| p.clone());

        if existing.as_ref().and_then(|p| p.doi.as_deref()) == Some(doi) {
            return Ok(());
        }

        let pdf_key = existing.and_then(|p| p.pdf_key);
        let seq = self.store.next_seq(paper, &self.device)?;
        let ev = self.event(
            seq,
            EventBody::PaperMetadata(PaperMetadataPayload {
                doi: Some(doi.to_owned()),
                pdf_key,
            }),
        );
        self.store.append(paper, &ev)?;
        Ok(())
    }

    fn event(&self, seq: u64, body: EventBody) -> Event {
        Event {
            v: FORMAT_VERSION,
            id: self.ids.next_id(),
            device: self.device.clone(),
            seq,
            ts: self.clock.now(),
            author: "Me".to_owned(),
            body,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::adapters::FsHistoryStore;
    use crate::application::{diff_milestones, Clock, IdGenerator};
    use tempfile::tempdir;

    struct FixedClock;
    impl Clock for FixedClock {
        fn now(&self) -> String {
            "2026-12-01T12:00:00Z".to_owned()
        }
    }

    struct CounterIds(std::sync::atomic::AtomicU64);
    impl IdGenerator for CounterIds {
        fn next_id(&self) -> String {
            let n = self.0.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
            format!("00000000-0000-4000-8000-{n:012}")
        }
    }

    fn sample_mark(key: &str, comment: &str, color: &str) -> Mark {
        Mark {
            key: key.to_owned(),
            kind: "highlight".to_owned(),
            text: Some("Attention mechanism".to_owned()),
            comment: Some(comment.to_owned()),
            color: Some(color.to_owned()),
            page_index: Some(0),
            added: Some("2026-12-01T12:00:00Z".to_owned()),
            modified: None,
        }
    }

    #[test]
    fn records_studio_marks_ink_and_tracks_edited_diff_across_milestones() {
        let dir = tempdir().expect("temp dir");
        let store = FsHistoryStore::new(dir.path());
        let clock = FixedClock;
        let ids = CounterIds(std::sync::atomic::AtomicU64::new(0));
        let dev = DeviceId::new("dev-studio").expect("device");
        let paper = PaperId::new("doi_test_1").expect("paper");

        let recorder = RecordStudioMilestone::new(&store, &clock, &ids, dev);

        let r1 = recorder
            .run(
                &paper,
                Some("10.48550/arXiv.1706.03762"),
                Some("First skim".to_owned()),
                vec![sample_mark("hl-1", "Initial note", "#fde047")],
            )
            .expect("first milestone");
        assert_eq!(r1.imported, 1);
        let m1 = r1.milestone.expect("m1 id");

        let r2 = recorder
            .run(
                &paper,
                Some("10.48550/arXiv.1706.03762"),
                Some("Rebuttal".to_owned()),
                vec![
                    sample_mark("hl-1", "Revised note", "#34d399"),
                    Mark {
                        key: "ink-1".to_owned(),
                        kind: "ink".to_owned(),
                        text: Some("Freehand margin stroke".to_owned()),
                        comment: None,
                        color: Some("#b44318".to_owned()),
                        page_index: Some(0),
                        added: None,
                        modified: None,
                    },
                ],
            )
            .expect("second milestone");
        assert_eq!(r2.imported, 2);
        let m2 = r2.milestone.expect("m2 id");

        let diff = diff_milestones(&store, &paper, &m1, &m2).expect("diff");
        assert_eq!(diff.added.len(), 1);
        assert_eq!(diff.added[0].key, "ink-1");
        assert_eq!(diff.edited.len(), 1);
        assert_eq!(diff.edited[0].key, "hl-1");
    }
}
