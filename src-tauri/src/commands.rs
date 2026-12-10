use std::collections::HashMap;
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::{Arc, Mutex};

use scribetrace_core::adapters::{
    delete_studio_paper, export_to_obsidian, list_studio_papers as core_list_studio_papers,
    read_paper_note, read_paper_note_with_status, read_studio_paper, save_paper_note,
    save_paper_note_with_status, save_studio_paper as core_save_studio_paper, FsDeviceStore,
    FsHistoryStore, NoteReadResult, NoteSaveResult, ObsidianExportReport, PurgeCleanupStatus,
    StudioHighlight, StudioPaperState, SystemClock, UuidGenerator, ZoteroHttp,
};
use scribetrace_core::application::{
    build_external_uri, diff_milestones, effective_paper_metadata, is_allowed_external_uri,
    list_milestones as app_list_milestones, AppError, Clock, DeviceStore, ExternalLinkError,
    ExternalTarget, ForgetPaper, HistoryStore, ImportMarks, ImportReport, PaperItem,
    RecordStudioMilestone, RenameMilestone, RestoreMilestone, RestoreReport, SourceError,
    SourceErrorCode, StoreError, ZoteroSource,
};
use scribetrace_core::domain::{
    marks_at_current_view, DeviceId, DomainError, Event, EventBody, Mark, Milestone, MilestoneDiff,
    PaperId, PaperMetadataPayload,
};
use serde::{Deserialize, Serialize};
use tauri::Runtime;
use tauri_plugin_opener::OpenerExt;

/// Port for folder selection. Production shell uses native OS dialog (rfd);
/// integration tests inject a deterministic picker without UI.
pub trait FolderPicker: Send + Sync {
    fn pick_folder<'a>(&'a self) -> Pin<Box<dyn Future<Output = Option<PathBuf>> + Send + 'a>>;
}

/// Native OS folder dialog picker using the `rfd` crate asynchronously on the main loop.
#[derive(Debug)]
pub struct RfdFolderPicker;

impl FolderPicker for RfdFolderPicker {
    fn pick_folder<'a>(&'a self) -> Pin<Box<dyn Future<Output = Option<PathBuf>> + Send + 'a>> {
        Box::pin(async move {
            let handle = rfd::AsyncFileDialog::new().pick_folder().await;
            handle.map(|h| h.path().to_path_buf())
        })
    }
}

#[derive(Debug, Clone)]
struct CachedPaperSource {
    attachment_key: Option<String>,
    metadata: PaperMetadataPayload,
}

/// The chosen project folder, approved workspaces, app storage directory, Zotero port, picker and current paper cache.
pub struct Session {
    workspace: Mutex<Option<PathBuf>>,
    approved_workspaces: Mutex<Vec<PathBuf>>,
    app_storage_dir: Option<PathBuf>,
    zotero_port: u16,
    picker: Arc<dyn FolderPicker>,
    paper_cache: Mutex<HashMap<String, CachedPaperSource>>,
}

impl std::fmt::Debug for Session {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Session")
            .field("workspace", &self.workspace)
            .field("app_storage_dir", &self.app_storage_dir)
            .field("zotero_port", &self.zotero_port)
            .field(
                "cached_papers",
                &self
                    .paper_cache
                    .lock()
                    .map(|cache| cache.len())
                    .unwrap_or(0),
            )
            .finish()
    }
}

impl Session {
    /// A new session with the given loopback port.
    pub fn new(zotero_port: u16) -> Self {
        Self {
            workspace: Mutex::new(None),
            approved_workspaces: Mutex::new(Vec::new()),
            app_storage_dir: None,
            zotero_port,
            picker: Arc::new(RfdFolderPicker),
            paper_cache: Mutex::new(HashMap::new()),
        }
    }

    /// A session with explicit app storage directory (used for tests).
    pub fn with_app_storage(zotero_port: u16, app_storage_dir: PathBuf) -> Self {
        Self {
            workspace: Mutex::new(None),
            approved_workspaces: Mutex::new(Vec::new()),
            app_storage_dir: Some(app_storage_dir),
            zotero_port,
            picker: Arc::new(RfdFolderPicker),
            paper_cache: Mutex::new(HashMap::new()),
        }
    }

    /// A session with an injected folder picker (used for integration tests).
    pub fn with_picker(zotero_port: u16, picker: Arc<dyn FolderPicker>) -> Self {
        Self {
            workspace: Mutex::new(None),
            approved_workspaces: Mutex::new(Vec::new()),
            app_storage_dir: None,
            zotero_port,
            picker,
            paper_cache: Mutex::new(HashMap::new()),
        }
    }

    /// A session with explicit app storage directory and custom picker.
    pub fn with_app_storage_and_picker(
        zotero_port: u16,
        app_storage_dir: PathBuf,
        picker: Arc<dyn FolderPicker>,
    ) -> Self {
        Self {
            workspace: Mutex::new(None),
            approved_workspaces: Mutex::new(Vec::new()),
            app_storage_dir: Some(app_storage_dir),
            zotero_port,
            picker,
            paper_cache: Mutex::new(HashMap::new()),
        }
    }

    fn approve_and_set_workspace(&self, canonical: PathBuf) -> Result<WorkspaceInfo, CommandError> {
        let info = WorkspaceInfo {
            path: canonical.to_string_lossy().into_owned(),
        };
        let mut approved = self
            .approved_workspaces
            .lock()
            .map_err(|_| CommandError::new(SourceErrorCode::Internal))?;
        if !approved.contains(&canonical) {
            approved.push(canonical.clone());
        }
        *self
            .workspace
            .lock()
            .map_err(|_| CommandError::new(SourceErrorCode::Internal))? = Some(canonical);
        Ok(info)
    }

    fn list_approved_workspaces(&self) -> Result<Vec<WorkspaceInfo>, CommandError> {
        let approved = self
            .approved_workspaces
            .lock()
            .map_err(|_| CommandError::new(SourceErrorCode::Internal))?;
        Ok(approved
            .iter()
            .map(|p| WorkspaceInfo {
                path: p.to_string_lossy().into_owned(),
            })
            .collect())
    }

    fn switch_to_approved_workspace(&self, path: &str) -> Result<WorkspaceInfo, CommandError> {
        let canonical = std::fs::canonicalize(path)
            .map_err(|_| CommandError::new(SourceErrorCode::Internal))?;
        let approved = self
            .approved_workspaces
            .lock()
            .map_err(|_| CommandError::new(SourceErrorCode::Internal))?;
        if !approved.contains(&canonical) {
            return Err(CommandError::new(SourceErrorCode::Internal));
        }
        let info = WorkspaceInfo {
            path: canonical.to_string_lossy().into_owned(),
        };
        *self
            .workspace
            .lock()
            .map_err(|_| CommandError::new(SourceErrorCode::Internal))? = Some(canonical);
        Ok(info)
    }

    fn workspace(&self) -> Result<PathBuf, CommandError> {
        self.workspace_if_configured()?
            .ok_or_else(|| CommandError::new(SourceErrorCode::Internal))
    }

    fn workspace_if_configured(&self) -> Result<Option<PathBuf>, CommandError> {
        let workspace = self
            .workspace
            .lock()
            .map_err(|_| CommandError::new(SourceErrorCode::Internal))?
            .clone();
        Ok(workspace)
    }

    fn cache_papers(&self, papers: &[PaperItem]) -> Result<(), CommandError> {
        let mut cache = self
            .paper_cache
            .lock()
            .map_err(|_| CommandError::new(SourceErrorCode::Internal))?;
        cache.clear();
        for paper in papers {
            cache.insert(
                paper.id.clone(),
                CachedPaperSource {
                    attachment_key: paper.attachment_key.clone(),
                    metadata: PaperMetadataPayload {
                        doi: paper.doi_display.clone(),
                        pdf_key: paper.attachment_key.clone(),
                    },
                },
            );
        }
        Ok(())
    }

    fn cached_paper(&self, paper_id: &str) -> Result<Option<CachedPaperSource>, CommandError> {
        self.paper_cache
            .lock()
            .map(|cache| cache.get(paper_id).cloned())
            .map_err(|_| CommandError::new(SourceErrorCode::Internal))
    }
}

/// Answer of `choose_folder` and `get_workspace`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorkspaceInfo {
    /// Canonical path of the folder.
    pub path: String,
}

/// Typed error returned across the IPC seam (SEC-39).
/// Contains only the machine-readable error code; details are recorded to local process logs.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommandError {
    pub code: SourceErrorCode,
}

/// The result of a confirmed external-link action.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ExternalOpenOutcome {
    Opened,
    Cancelled,
}

fn build_external_uri_from_history_or_cache(
    target: ExternalTarget,
    paper: &PaperId,
    visible_events: &[Event],
    cached: Option<PaperMetadataPayload>,
) -> Result<String, ExternalLinkError> {
    let metadata = if matches!(target, ExternalTarget::Item) {
        empty_paper_metadata()
    } else if visible_events
        .iter()
        .any(|event| matches!(&event.body, EventBody::PaperMetadata(_)))
    {
        effective_paper_metadata(visible_events)
    } else {
        cached.unwrap_or_else(empty_paper_metadata)
    };

    build_external_uri(target, paper, &metadata)
}

fn empty_paper_metadata() -> PaperMetadataPayload {
    PaperMetadataPayload {
        doi: None,
        pdf_key: None,
    }
}

impl CommandError {
    pub fn new(code: SourceErrorCode) -> Self {
        Self { code }
    }
}

impl std::fmt::Display for CommandError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.code.as_str())
    }
}

impl std::error::Error for CommandError {}

impl From<SourceErrorCode> for CommandError {
    fn from(code: SourceErrorCode) -> Self {
        Self { code }
    }
}

impl From<SourceError> for CommandError {
    fn from(e: SourceError) -> Self {
        eprintln!("Zotero source error: {e}");
        Self { code: e.code() }
    }
}

impl From<AppError> for CommandError {
    fn from(e: AppError) -> Self {
        eprintln!("App error: {e}");
        Self { code: e.code() }
    }
}

impl From<StoreError> for CommandError {
    fn from(e: StoreError) -> Self {
        eprintln!("Store error: {e}");
        let code = match e {
            StoreError::TooLarge(_) => SourceErrorCode::TooLarge,
            _ => SourceErrorCode::Internal,
        };
        Self { code }
    }
}

impl From<DomainError> for CommandError {
    fn from(e: DomainError) -> Self {
        eprintln!("Domain error: {e}");
        Self {
            code: SourceErrorCode::Internal,
        }
    }
}

impl From<std::io::Error> for CommandError {
    fn from(e: std::io::Error) -> Self {
        eprintln!("IO error: {e}");
        Self {
            code: SourceErrorCode::Internal,
        }
    }
}

/// Opens the native OS folder chooser dialog. Confined by design: the UI never supplies a path (SEC-18).
#[tauri::command]
pub async fn choose_folder(
    session: tauri::State<'_, Session>,
) -> Result<Option<WorkspaceInfo>, CommandError> {
    let picked = match session.picker.pick_folder().await {
        Some(p) => p,
        None => return Ok(None),
    };
    let canonical = std::fs::canonicalize(&picked).map_err(|e| {
        eprintln!("canonicalize error: {e}");
        CommandError::new(SourceErrorCode::Internal)
    })?;
    if !canonical.is_dir() {
        return Err(CommandError::new(SourceErrorCode::Internal));
    }
    Ok(Some(session.approve_and_set_workspace(canonical)?))
}

/// Returns the currently active workspace info, if any.
#[tauri::command]
pub fn get_workspace(
    session: tauri::State<'_, Session>,
) -> Result<Option<WorkspaceInfo>, CommandError> {
    let lock = session
        .workspace
        .lock()
        .map_err(|_| CommandError::new(SourceErrorCode::Internal))?;
    Ok(lock.as_ref().map(|p| WorkspaceInfo {
        path: p.to_string_lossy().into_owned(),
    }))
}

/// Lists all workspaces previously approved via the native folder chooser in this session.
#[tauri::command]
pub fn list_workspaces(
    session: tauri::State<'_, Session>,
) -> Result<Vec<WorkspaceInfo>, CommandError> {
    session.list_approved_workspaces()
}

/// Switches the active workspace to a path previously approved by `choose_folder` (SEC-18).
#[tauri::command]
pub fn switch_workspace(
    session: tauri::State<'_, Session>,
    path: String,
) -> Result<WorkspaceInfo, CommandError> {
    session.switch_to_approved_workspace(&path)
}

/// Lists available papers from the local Zotero library. Runs only when the user clicks.
#[tauri::command]
pub fn list_zotero_papers(
    session: tauri::State<'_, Session>,
) -> Result<Vec<PaperItem>, CommandError> {
    let zotero = ZoteroHttp::new(session.zotero_port);
    let papers = zotero.list_papers().map_err(CommandError::from)?;
    session.cache_papers(&papers)?;
    Ok(papers)
}

fn open_device_for_paper(
    session: &Session,
    store: &FsHistoryStore,
    paper: &PaperId,
) -> Result<(FsDeviceStore, DeviceId), CommandError> {
    let app_dir = session
        .app_storage_dir
        .clone()
        .unwrap_or_else(FsDeviceStore::default_app_dir);
    let mut dev_store = FsDeviceStore::new(app_dir).map_err(CommandError::from)?;
    let current_id = dev_store
        .get_or_create_device_id()
        .map_err(CommandError::from)?;
    let scan = store
        .inspect_device_file(paper, &current_id)
        .map_err(CommandError::from)?;
    let device = dev_store
        .ensure_safe_device(paper, scan.last_event.as_ref())
        .map_err(CommandError::from)?;
    Ok((dev_store, device))
}

fn sync_device_head(
    dev_store: &mut FsDeviceStore,
    store: &FsHistoryStore,
    paper: &PaperId,
    device: &DeviceId,
) -> Result<(), CommandError> {
    let scan_after = store
        .inspect_device_file(paper, device)
        .map_err(CommandError::from)?;
    if let Some(last_ev) = scan_after.last_event {
        dev_store
            .record_last_event(paper, last_ev.id)
            .map_err(CommandError::from)?;
    }
    Ok(())
}

/// Imports the marks of one paper from Zotero. Runs only when the user clicks.
#[tauri::command]
pub fn import_marks(
    session: tauri::State<'_, Session>,
    paper_id: String,
) -> Result<ImportReport, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id.clone()).map_err(CommandError::from)?;
    let source = session
        .cached_paper(&paper_id)?
        .ok_or_else(|| CommandError::new(SourceErrorCode::AttachmentUnresolved))?;
    let attachment_key = source
        .attachment_key
        .ok_or_else(|| CommandError::new(SourceErrorCode::NoPdf))?;

    let store = FsHistoryStore::new(&workspace);
    let (mut dev_store, device) = open_device_for_paper(&session, &store, &paper)?;

    let zotero = ZoteroHttp::new(session.zotero_port);
    let report = ImportMarks::new(
        &zotero,
        &store,
        &SystemClock,
        &UuidGenerator,
        device.clone(),
    )
    .run_with_metadata(&paper, &attachment_key, source.metadata)
    .map_err(CommandError::from)?;

    sync_device_head(&mut dev_store, &store, &paper, &device)?;

    Ok(report)
}

/// Opens a typed external link only after native confirmation (R-35, SEC-23/24).
/// The UI supplies a target and paper id, never a URL.
#[tauri::command]
pub async fn open_external<R: Runtime>(
    app: tauri::AppHandle<R>,
    window: tauri::WebviewWindow<R>,
    session: tauri::State<'_, Session>,
    target: ExternalTarget,
    paper_id: String,
) -> Result<ExternalOpenOutcome, CommandError> {
    let paper = PaperId::new(paper_id.clone()).map_err(CommandError::from)?;
    let visible = if matches!(target, ExternalTarget::Item) {
        Vec::new()
    } else {
        match session.workspace_if_configured()? {
            Some(workspace) => FsHistoryStore::new(workspace)
                .read(&paper)
                .map_err(CommandError::from)?,
            None => Vec::new(),
        }
    };
    let cached = if matches!(target, ExternalTarget::Item)
        || visible
            .iter()
            .any(|event| matches!(&event.body, EventBody::PaperMetadata(_)))
    {
        None
    } else {
        session
            .cached_paper(&paper_id)?
            .map(|cached| cached.metadata)
    };

    let uri = build_external_uri_from_history_or_cache(target, &paper, &visible, cached)
        .map_err(|error: ExternalLinkError| CommandError::new(error.code()))?;
    if !is_allowed_external_uri(&uri) {
        return Err(CommandError::new(SourceErrorCode::BadAnswer));
    }

    let confirmation = rfd::AsyncMessageDialog::new()
        .set_title("Open external link?")
        .set_description(format!(
            "ScribeTrace will open this destination only after you confirm:\n\n{uri}"
        ))
        .set_level(rfd::MessageLevel::Warning)
        .set_buttons(rfd::MessageButtons::YesNo)
        .set_parent(&window)
        .show()
        .await;

    if confirmation != rfd::MessageDialogResult::Yes {
        return Ok(ExternalOpenOutcome::Cancelled);
    }

    app.opener()
        .open_url(uri, None::<&str>)
        .map_err(|_| CommandError::new(SourceErrorCode::Internal))?;
    Ok(ExternalOpenOutcome::Opened)
}

/// Validates that a resolved DOI/PDF link is a safe public HTTPS destination (no loopback/private hosts,
/// no userinfo, no control characters, and no path traversal).
fn is_safe_public_https_url(uri: &str) -> bool {
    let Some(rest) = uri.strip_prefix("https://") else {
        return false;
    };
    if rest.is_empty()
        || rest
            .bytes()
            .any(|b| b <= 0x20 || b == 0x7f || matches!(b, b'\\' | b'<' | b'>' | b'"'))
    {
        return false;
    }
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return false;
    }
    let host = authority
        .split(':')
        .next()
        .unwrap_or("")
        .trim_end_matches('.')
        .to_ascii_lowercase();
    if host.is_empty()
        || !host.contains('.')
        || host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.starts_with("127.")
        || host.starts_with("10.")
        || host.starts_with("192.168.")
        || host.starts_with("169.254.")
        || host == "0.0.0.0"
        || host.starts_with('[')
    {
        return false;
    }
    if let Some(second_octet) = host
        .strip_prefix("172.")
        .and_then(|tail| tail.split('.').next())
        .and_then(|o| o.parse::<u8>().ok())
    {
        if (16..=31).contains(&second_octet) {
            return false;
        }
    }
    let path = rest.split(['?', '#']).next().unwrap_or("");
    !path.split('/').skip(1).any(|seg| seg == ".." || seg == ".")
}

/// Opens a validated public HTTPS PDF/DOI link directly in the OS browser or PDF handler.
#[tauri::command]
pub async fn open_pdf_url<R: Runtime>(
    app: tauri::AppHandle<R>,
    url: String,
) -> Result<ExternalOpenOutcome, CommandError> {
    if !is_safe_public_https_url(&url) {
        return Err(CommandError::new(SourceErrorCode::BadAnswer));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| CommandError::new(SourceErrorCode::Internal))?;
    Ok(ExternalOpenOutcome::Opened)
}

#[cfg(test)]
mod external_link_tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use scribetrace_core::domain::{DeviceId, FORMAT_VERSION};

    fn paper() -> PaperId {
        PaperId::from_zotero("PAPER001").unwrap()
    }

    fn metadata(doi: Option<&str>, pdf_key: Option<&str>) -> PaperMetadataPayload {
        PaperMetadataPayload {
            doi: doi.map(str::to_owned),
            pdf_key: pdf_key.map(str::to_owned),
        }
    }

    fn metadata_event(value: PaperMetadataPayload) -> Event {
        Event {
            v: FORMAT_VERSION,
            id: "00000000-0000-4000-8000-000000000001".to_owned(),
            device: DeviceId::new("dev-a").unwrap(),
            seq: 1,
            ts: "2026-11-07T00:00:00Z".to_owned(),
            author: "Me".to_owned(),
            body: EventBody::PaperMetadata(value),
        }
    }

    #[test]
    fn visible_null_metadata_takes_precedence_over_cached_source_metadata() {
        let visible = [metadata_event(metadata(None, None))];

        let result = build_external_uri_from_history_or_cache(
            ExternalTarget::Pdf,
            &paper(),
            &visible,
            Some(metadata(Some("10.12345/cached"), Some("PDFKEY01"))),
        );

        assert_eq!(result, Err(ExternalLinkError::NoPdf));
    }

    #[test]
    fn cached_metadata_is_used_when_history_has_no_visible_snapshot() {
        let result = build_external_uri_from_history_or_cache(
            ExternalTarget::Pdf,
            &paper(),
            &[],
            Some(metadata(None, Some("PDFKEY01"))),
        );

        assert_eq!(result.unwrap(), "zotero://open-pdf/library/items/PDFKEY01");
    }

    #[test]
    fn open_outcome_serializes_cancelled_distinctly_from_opened() {
        assert_eq!(
            serde_json::to_value(ExternalOpenOutcome::Cancelled).unwrap(),
            "cancelled"
        );
        assert_eq!(
            serde_json::to_value(ExternalOpenOutcome::Opened).unwrap(),
            "opened"
        );
    }

    #[test]
    fn workspace_switching_requires_prior_approval() {
        let session = Session::new(23119);
        let dir_a = std::env::temp_dir().join(format!("st-ws-a-{}", std::process::id()));
        let dir_b = std::env::temp_dir().join(format!("st-ws-b-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir_a);
        let _ = std::fs::create_dir_all(&dir_b);
        let canon_a = std::fs::canonicalize(&dir_a).unwrap();
        let canon_b = std::fs::canonicalize(&dir_b).unwrap();

        session.approve_and_set_workspace(canon_a.clone()).unwrap();
        assert_eq!(session.list_approved_workspaces().unwrap().len(), 1);

        // Unapproved directory must be rejected (SEC-18).
        let unapproved = session.switch_to_approved_workspace(canon_b.to_str().unwrap());
        assert!(unapproved.is_err());

        // Approving dir_b allows switching back to dir_a.
        session.approve_and_set_workspace(canon_b).unwrap();
        assert_eq!(session.list_approved_workspaces().unwrap().len(), 2);
        let switched = session
            .switch_to_approved_workspace(canon_a.to_str().unwrap())
            .unwrap();
        assert_eq!(switched.path, canon_a.to_string_lossy());

        let _ = std::fs::remove_dir_all(&dir_a);
        let _ = std::fs::remove_dir_all(&dir_b);
    }

    #[test]
    fn public_pdf_url_guard_allows_https_pdfs_and_refuses_unsafe_targets() {
        assert!(is_safe_public_https_url(
            "https://arxiv.org/pdf/1706.03762.pdf"
        ));
        assert!(is_safe_public_https_url(
            "https://openaccess.thecvf.com/content_cvpr_2016/papers/He_paper.pdf"
        ));
        assert!(is_safe_public_https_url(
            "https://doi.org/10.1109/CVPR.2016.90"
        ));

        for bad in [
            "http://arxiv.org/pdf/1706.03762.pdf",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "https://127.0.0.1/paper.pdf",
            "https://localhost/paper.pdf",
            "https://localhost./paper.pdf",
            "https://10.0.0.1/paper.pdf",
            "https://192.168.1.5/paper.pdf",
            "https://172.16.0.2/paper.pdf",
            "https://user@arxiv.org/pdf/1706.03762.pdf",
            "https://arxiv.org/pdf/../secret.pdf",
            "https://arxiv.org/pdf/1706.03762.pdf bad",
        ] {
            assert!(!is_safe_public_https_url(bad), "must reject {bad}");
        }
    }
}

/// Reads the history of one paper across all devices.
#[tauri::command]
pub fn read_history(
    session: tauri::State<'_, Session>,
    paper_id: String,
) -> Result<Vec<Event>, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    FsHistoryStore::new(workspace)
        .read(&paper)
        .map_err(CommandError::from)
}

/// Lists all visible milestones for one paper (R-12).
#[tauri::command]
pub fn list_milestones(
    session: tauri::State<'_, Session>,
    paper_id: String,
) -> Result<Vec<Milestone>, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    let store = FsHistoryStore::new(workspace);
    app_list_milestones(&store, &paper).map_err(CommandError::from)
}

/// Computes the diff between two milestones for one paper (R-12).
#[tauri::command]
pub fn milestone_diff(
    session: tauri::State<'_, Session>,
    paper_id: String,
    from_id: String,
    to_id: String,
) -> Result<MilestoneDiff, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    let store = FsHistoryStore::new(workspace);
    diff_milestones(&store, &paper, &from_id, &to_id).map_err(CommandError::from)
}

/// Renames an existing milestone by appending a `milestone_rename` event (R-11).
#[tauri::command]
pub fn rename_milestone(
    session: tauri::State<'_, Session>,
    paper_id: String,
    milestone_id: String,
    label: Option<String>,
) -> Result<bool, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    let store = FsHistoryStore::new(workspace);
    let (mut dev_store, device) = open_device_for_paper(&session, &store, &paper)?;
    let renamed = RenameMilestone::new(&store, &SystemClock, &UuidGenerator, device.clone())
        .run(&paper, &milestone_id, label)
        .map_err(CommandError::from)?;
    sync_device_head(&mut dev_store, &store, &paper, &device)?;
    Ok(renamed)
}

fn sanitize_studio_mark_key(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | ':' | '-') {
                c
            } else {
                '_'
            }
        })
        .take(118)
        .collect();
    if cleaned.is_empty() {
        "mark_item".to_owned()
    } else {
        cleaned
    }
}

fn map_mark_color_name(color: Option<&str>) -> String {
    match color.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("#ffd400" | "yellow") | None => "yellow".to_owned(),
        Some("#2b8a3e" | "green") => "green".to_owned(),
        Some("#c92a2a" | "red") => "red".to_owned(),
        Some(other) => other.to_owned(),
    }
}

/// Keeps local Studio highlights/strokes synchronized with restored milestone state (R-13).
fn sync_studio_after_restore(
    workspace: &std::path::Path,
    paper: &PaperId,
    restored_marks: &[Mark],
) -> Result<(), CommandError> {
    let Some(mut studio) = read_studio_paper(workspace, paper).map_err(CommandError::from)? else {
        return Ok(());
    };
    let restored_keys: std::collections::HashSet<&str> =
        restored_marks.iter().map(|m| m.key.as_str()).collect();

    studio.highlights.retain(|h| {
        let prefixed = sanitize_studio_mark_key(&format!("st_hl_{}", h.id));
        restored_keys.contains(prefixed.as_str()) || restored_keys.contains(h.id.as_str())
    });
    studio.strokes.retain(|s| {
        let prefixed = sanitize_studio_mark_key(&format!("st_ink_{}", s.id));
        restored_keys.contains(prefixed.as_str()) || restored_keys.contains(s.id.as_str())
    });

    let now = SystemClock.now();
    for mark in restored_marks {
        if mark.kind == "ink" {
            continue;
        }
        let already_present = studio.highlights.iter().any(|h| {
            sanitize_studio_mark_key(&format!("st_hl_{}", h.id)) == mark.key || h.id == mark.key
        });
        if !already_present {
            studio.highlights.push(StudioHighlight {
                id: mark
                    .key
                    .strip_prefix("st_hl_")
                    .unwrap_or(&mark.key)
                    .to_owned(),
                page: mark.page_index.unwrap_or(0).saturating_add(1),
                color: map_mark_color_name(mark.color.as_deref()),
                quote: mark.text.clone().unwrap_or_default(),
                note: mark.comment.clone().unwrap_or_default(),
                ts: mark.added.clone().unwrap_or_else(|| now.clone()),
                paragraph_index: None,
                start_offset: None,
                end_offset: None,
            });
        }
    }

    studio.updated_at = now;
    core_save_studio_paper(workspace, &studio).map_err(CommandError::from)
}

/// Restores the active paper view to `milestone_id` by appending `milestone_restore` (R-13).
#[tauri::command]
pub fn restore_milestone(
    session: tauri::State<'_, Session>,
    paper_id: String,
    milestone_id: String,
) -> Result<RestoreReport, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    let store = FsHistoryStore::new(&workspace);
    let (mut dev_store, device) = open_device_for_paper(&session, &store, &paper)?;
    let report = RestoreMilestone::new(&store, &SystemClock, &UuidGenerator, device.clone())
        .run(&paper, &milestone_id)
        .map_err(CommandError::from)?;
    if report.restored {
        sync_device_head(&mut dev_store, &store, &paper, &device)?;
        sync_studio_after_restore(&workspace, &paper, &report.restored_marks)?;
    }
    Ok(report)
}

/// Erases a paper's local history and studio files, and writes a purge event across devices (R-16).
#[tauri::command]
pub fn forget_paper(
    session: tauri::State<'_, Session>,
    paper_id: String,
) -> Result<usize, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    let store = FsHistoryStore::new(&workspace);
    let (mut dev_store, device) = open_device_for_paper(&session, &store, &paper)?;
    let studio_removed = delete_studio_paper(&workspace, &paper).map_err(CommandError::from)?;
    let history_removed = ForgetPaper::new(&store, &SystemClock, &UuidGenerator, device.clone())
        .run(&paper)
        .map_err(CommandError::from)?;
    sync_device_head(&mut dev_store, &store, &paper, &device)?;
    Ok(history_removed + studio_removed)
}

/// Loads persisted Paper Studio annotations and ink strokes for `paper_id` inside the active workspace.
#[tauri::command]
pub fn load_studio_paper(
    session: tauri::State<'_, Session>,
    paper_id: String,
) -> Result<Option<StudioPaperState>, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    read_studio_paper(&workspace, &paper).map_err(CommandError::from)
}

/// Saves interactive Paper Studio state inside `<workspace>/.scribetrace/studio/` (FR-09).
#[tauri::command]
pub fn save_studio_paper(
    session: tauri::State<'_, Session>,
    state: StudioPaperState,
) -> Result<(), CommandError> {
    let workspace = session.workspace()?;
    core_save_studio_paper(&workspace, &state).map_err(CommandError::from)
}

/// Lists all persisted Paper Studio papers inside the active workspace (FR-12).
#[tauri::command]
pub fn list_studio_papers(
    session: tauri::State<'_, Session>,
) -> Result<Vec<StudioPaperState>, CommandError> {
    let workspace = session.workspace()?;
    core_list_studio_papers(&workspace).map_err(CommandError::from)
}

/// Records native highlights / ink strokes and appends a manual Milestone to immutable `.jsonl` history (FR-13).
#[tauri::command]
pub fn record_studio_milestone(
    session: tauri::State<'_, Session>,
    paper_id: String,
    doi: Option<String>,
    label: Option<String>,
    marks: Vec<Mark>,
) -> Result<ImportReport, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    let store = FsHistoryStore::new(workspace);
    let (mut dev_store, device) = open_device_for_paper(&session, &store, &paper)?;
    let report = RecordStudioMilestone::new(&store, &SystemClock, &UuidGenerator, device.clone())
        .run(&paper, doi.as_deref(), label, marks)
        .map_err(CommandError::from)?;
    sync_device_head(&mut dev_store, &store, &paper, &device)?;
    Ok(report)
}

/// Reads the plain Markdown note for `paper_id` in the active workspace (R-14).
#[tauri::command]
pub fn read_note(
    session: tauri::State<'_, Session>,
    paper_id: String,
) -> Result<String, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    read_paper_note(&workspace, &paper).map_err(CommandError::from)
}

/// Saves the plain Markdown note for `paper_id` in the active workspace (R-14).
#[tauri::command]
pub fn save_note(
    session: tauri::State<'_, Session>,
    paper_id: String,
    content: String,
) -> Result<(), CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    save_paper_note(&workspace, &paper, &content).map_err(CommandError::from)
}

/// Reads the plain Markdown note plus external-edit detection status for `paper_id` (R-14).
#[tauri::command]
pub fn read_note_status(
    session: tauri::State<'_, Session>,
    paper_id: String,
) -> Result<NoteReadResult, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    read_paper_note_with_status(&workspace, &paper).map_err(CommandError::from)
}

/// Saves the Markdown note with strict 512 KB cap and external-edit preservation (R-14).
#[tauri::command]
pub fn save_note_status(
    session: tauri::State<'_, Session>,
    paper_id: String,
    content: String,
    expected_hash: Option<String>,
) -> Result<NoteSaveResult, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    save_paper_note_with_status(&workspace, &paper, &content, expected_hash.as_deref())
        .map_err(CommandError::from)
}

/// Checks whether a synced cross-device `purge` left hidden local `.jsonl` / studio files (R-16).
#[tauri::command]
pub fn check_purge_cleanup(
    session: tauri::State<'_, Session>,
    paper_id: String,
) -> Result<PurgeCleanupStatus, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    FsHistoryStore::new(&workspace)
        .check_purge_cleanup(Some(&workspace), &paper)
        .map_err(CommandError::from)
}

/// Deletes local `.jsonl` / studio files covered by a synced cross-device `purge` (R-16).
#[tauri::command]
pub fn cleanup_purged_files(
    session: tauri::State<'_, Session>,
    paper_id: String,
) -> Result<usize, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    FsHistoryStore::new(&workspace)
        .cleanup_purged_files(Some(&workspace), &paper)
        .map_err(CommandError::from)
}

/// Opens a native folder dialog for the Obsidian vault and writes a one-way export into
/// `<chosen>/ScribeTrace/<paper>.md` (R-17, SEC-18).
#[tauri::command]
pub async fn export_obsidian(
    session: tauri::State<'_, Session>,
    paper_id: String,
    title: String,
) -> Result<Option<ObsidianExportReport>, CommandError> {
    let workspace = session.workspace()?;
    let paper = PaperId::new(paper_id).map_err(CommandError::from)?;
    let picked = match session.picker.pick_folder().await {
        Some(p) => p,
        None => return Ok(None),
    };
    let canonical =
        std::fs::canonicalize(&picked).map_err(|_| CommandError::new(SourceErrorCode::Internal))?;
    if !canonical.is_dir() {
        return Err(CommandError::new(SourceErrorCode::Internal));
    }
    let visible = FsHistoryStore::new(&workspace)
        .read(&paper)
        .map_err(CommandError::from)?;
    let marks = marks_at_current_view(&visible);
    let report = export_to_obsidian(&workspace, &canonical, &paper, &title, &marks)
        .map_err(CommandError::from)?;
    Ok(Some(report))
}
