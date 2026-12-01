//! Thin IPC gateway. One command per use case; no logic of its own beyond path confinement.
//! The UI can reach only the commands listed in `build.rs` and `capabilities/default.json`.

mod commands;

pub use commands::{CommandError, FolderPicker, RfdFolderPicker, Session, WorkspaceInfo};

/// Zotero's local API port; the only network endpoint the app ever contacts, and only on click.
pub const ZOTERO_PORT: u16 = 23119;

/// Registers the session state and the allowed commands on `builder`.
/// Shared by `run` and by the mock-context tests so both exercise the same wiring.
pub fn register<R: tauri::Runtime>(
    builder: tauri::Builder<R>,
    zotero_port: u16,
) -> tauri::Builder<R> {
    register_with_session(builder, Session::new(zotero_port))
}

/// Registers with a custom Session (used for tests injecting mock pickers).
pub fn register_with_session<R: tauri::Runtime>(
    builder: tauri::Builder<R>,
    session: Session,
) -> tauri::Builder<R> {
    builder
        // All external opens go through open_external; no opener command is exposed to the webview.
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .manage(session)
        .invoke_handler(tauri::generate_handler![
            commands::choose_folder,
            commands::get_workspace,
            commands::list_workspaces,
            commands::switch_workspace,
            commands::list_zotero_papers,
            commands::import_marks,
            commands::read_history,
            commands::list_milestones,
            commands::milestone_diff,
            commands::rename_milestone,
            commands::forget_paper,
            commands::read_note,
            commands::save_note,
            commands::export_obsidian,
            commands::open_external,
            commands::open_pdf_url,
            commands::load_studio_paper,
            commands::save_studio_paper,
            commands::list_studio_papers,
            commands::record_studio_milestone
        ])
}

/// Builds the app and runs it until the window closes.
pub fn run(context: tauri::Context) {
    let result = register(tauri::Builder::default(), ZOTERO_PORT).run(context);
    if let Err(err) = result {
        eprintln!("ScribeTrace failed to start: {err}");
        std::process::exit(1);
    }
}
