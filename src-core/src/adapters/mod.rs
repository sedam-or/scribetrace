//! I/O adapters for the application ports.

mod device_storage;
mod jsonl_store;
mod notes_store;
mod studio_store;
mod system;
mod zotero_http;

pub use device_storage::FsDeviceStore;
pub use jsonl_store::{FileScan, FsHistoryStore, PurgeCleanupStatus};
pub use notes_store::{
    export_to_obsidian, read_paper_note, read_paper_note_with_status, save_paper_note,
    save_paper_note_with_status, NoteReadResult, NoteSaveResult, ObsidianExportReport,
    MAX_NOTE_BYTES,
};
pub use studio_store::{
    delete_studio_paper, list_studio_papers, read_studio_paper, save_studio_paper, StudioHighlight,
    StudioPaperState, StudioStroke, StudioStrokePoint,
};
pub use system::{SystemClock, UuidGenerator};
pub use zotero_http::{parse_marks, parse_papers, parse_papers_from_items, ZoteroHttp};
