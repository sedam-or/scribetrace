fn main() {
    // Only these commands exist for the UI; each gets an `allow-*` permission in capabilities/.
    let manifest = tauri_build::AppManifest::new().commands(&[
        "choose_folder",
        "get_workspace",
        "list_workspaces",
        "switch_workspace",
        "list_zotero_papers",
        "import_marks",
        "read_history",
        "list_milestones",
        "milestone_diff",
        "rename_milestone",
        "forget_paper",
        "read_note",
        "save_note",
        "export_obsidian",
        "open_external",
        "open_pdf_url",
        "load_studio_paper",
        "save_studio_paper",
        "list_studio_papers",
        "record_studio_milestone",
        "restore_milestone",
        "read_note_status",
        "save_note_status",
        "check_purge_cleanup",
        "cleanup_purged_files",
    ]);
    if let Err(err) = tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
    {
        eprintln!("tauri-build failed: {err:#}");
        std::process::exit(1);
    }
}
