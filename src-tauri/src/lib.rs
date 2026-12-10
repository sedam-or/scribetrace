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
            commands::record_studio_milestone,
            commands::restore_milestone,
            commands::read_note_status,
            commands::save_note_status,
            commands::check_purge_cleanup,
            commands::cleanup_purged_files
        ])
}

/// Reduces idle RSS/PSS on Linux by tuning WebKitGTK caches and disabling unused subsystems
/// (WebGL, WebRTC, WebAudio, media pipelines, legacy WebSQL/appcache) without breaking GPU defaults.
#[cfg(target_os = "linux")]
fn configure_linux_webview(app: &mut tauri::App) {
    use tauri::Manager;
    use webkit2gtk::{CacheModel, SettingsExt, WebContextExt, WebViewExt};

    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let _ = window.with_webview(|platform_webview| {
        let webview = platform_webview.inner();
        if let Some(ctx) = webview.context() {
            ctx.set_cache_model(CacheModel::DocumentViewer);
        }
        if let Some(settings) = WebViewExt::settings(&webview) {
            settings.set_enable_page_cache(false);
            settings.set_enable_webgl(false);
            settings.set_enable_webrtc(false);
            settings.set_enable_webaudio(false);
            settings.set_enable_media(false);
            settings.set_enable_media_capabilities(false);
            settings.set_enable_mediasource(false);
            settings.set_enable_media_stream(false);
            settings.set_enable_encrypted_media(false);
            settings.set_enable_html5_database(false);
            settings.set_enable_offline_web_application_cache(false);
            settings.set_enable_dns_prefetching(false);
        }
    });
}

/// Builds the app and runs it until the window closes.
pub fn run(context: tauri::Context) {
    let builder = register(tauri::Builder::default(), ZOTERO_PORT);
    #[cfg(target_os = "linux")]
    let builder = builder.setup(|app| {
        configure_linux_webview(app);
        Ok(())
    });

    let result = builder.run(context);
    if let Err(err) = result {
        eprintln!("ScribeTrace failed to start: {err}");
        std::process::exit(1);
    }
}
