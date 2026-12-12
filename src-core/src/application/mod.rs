//! Use cases and the ports they need. Adapters implement the ports.

mod external_links;
mod import;
mod milestones;
mod ports;
mod studio_milestone;

#[cfg(feature = "native-adapters")]
pub(crate) use external_links::is_valid_doi;
#[cfg(feature = "native-adapters")]
pub(crate) use external_links::is_valid_zotero_key;
pub use external_links::{
    build_external_uri, effective_paper_metadata, external_link_availability,
    is_allowed_external_uri, ExternalLinkError, ExternalTarget, LinkAvailabilityCode,
    PaperLinkAvailability,
};
pub use import::{ImportMarks, ImportReport};
pub use milestones::{
    diff_milestones, list_milestones, ForgetPaper, RenameMilestone, RestoreMilestone, RestoreReport,
};
pub use ports::{
    AppError, Clock, DeviceStore, HistoryStore, IdGenerator, LogWriter, PaperItem, ReadReport,
    SourceError, SourceErrorCode, StoreError, ZoteroSource,
};
pub use studio_milestone::RecordStudioMilestone;
