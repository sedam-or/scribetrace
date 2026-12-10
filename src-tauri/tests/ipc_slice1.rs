#![allow(clippy::unwrap_used, clippy::expect_used)] // integration tests are not shipped code
//! Slice 1 acceptance (c): the commands (de)serialise through Tauri's mock context.

use std::sync::Arc;
use tauri::ipc::InvokeBody;
use tauri::test::mock_builder;
use tauri::webview::InvokeRequest;
use zotero_standin::StandIn;

struct TestFolderPicker(std::path::PathBuf);
impl scribetrace_shell::FolderPicker for TestFolderPicker {
    fn pick_folder<'a>(
        &'a self,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = Option<std::path::PathBuf>> + Send + 'a>>
    {
        Box::pin(std::future::ready(Some(self.0.clone())))
    }
}

fn request(cmd: &str, body: serde_json::Value) -> InvokeRequest {
    InvokeRequest {
        cmd: cmd.into(),
        callback: tauri::ipc::CallbackFn(0),
        error: tauri::ipc::CallbackFn(1),
        // WebView2 serves the app from http://tauri.localhost; the other OS use tauri://localhost.
        url: (if cfg!(windows) {
            "http://tauri.localhost"
        } else {
            "tauri://localhost"
        })
        .parse()
        .unwrap(),
        body: InvokeBody::Json(body),
        headers: Default::default(),
        invoke_key: tauri::test::INVOKE_KEY.to_string(),
    }
}

#[test]
fn import_then_read_round_trips_through_ipc() {
    let fixtures =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../tests/fixtures/zotero");
    let server = StandIn::start(fixtures, 0).unwrap();
    let workspace = tempfile::tempdir().unwrap();

    let picker = Arc::new(TestFolderPicker(workspace.path().to_path_buf()));
    let session = scribetrace_shell::Session::with_picker(server.port(), picker);

    let app = scribetrace_shell::register_with_session(mock_builder(), session)
        .build(tauri::generate_context!())
        .unwrap();
    let webview = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap();

    let call = |cmd: &str, body: serde_json::Value| {
        tauri::test::get_ipc_response(&webview, request(cmd, body))
            .map(|r| r.deserialize::<serde_json::Value>().unwrap())
    };

    // SEC-16: Strict capabilities allowlist verification.
    let cap_path =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities/default.json");
    let cap_data: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(cap_path).unwrap()).unwrap();
    let permissions = cap_data["permissions"].as_array().unwrap();
    let perm_strings: Vec<&str> = permissions.iter().map(|p| p.as_str().unwrap()).collect();
    assert_eq!(
        perm_strings,
        vec![
            "allow-choose-folder",
            "allow-get-workspace",
            "allow-list-workspaces",
            "allow-switch-workspace",
            "allow-list-zotero-papers",
            "allow-import-marks",
            "allow-read-history",
            "allow-list-milestones",
            "allow-milestone-diff",
            "allow-rename-milestone",
            "allow-forget-paper",
            "allow-read-note",
            "allow-save-note",
            "allow-export-obsidian",
            "allow-open-external",
            "allow-open-pdf-url",
            "allow-load-studio-paper",
            "allow-save-studio-paper",
            "allow-list-studio-papers",
            "allow-record-studio-milestone",
            "allow-restore-milestone",
            "allow-read-note-status",
            "allow-save-note-status",
            "allow-check-purge-cleanup",
            "allow-cleanup-purged-files"
        ],
        "Capabilities allowlist must strictly match the 25 allowed commands"
    );

    // SEC-18: switch_workspace must reject paths not approved by choose_folder.
    assert!(call("switch_workspace", serde_json::json!({ "path": "/tmp" })).is_err());

    // SEC-16/18: Arbitrary filesystem access is denied.
    assert!(call(
        "plugin:fs|read_file",
        serde_json::json!({"path":"/etc/passwd"})
    )
    .is_err());

    // SEC-16/18 negative test: dialog plugin is not exposed, no dialog capabilities exist.
    assert!(
        call("plugin:dialog|open", serde_json::json!({})).is_err(),
        "plugin:dialog must not exist on the IPC allowlist"
    );
    assert!(
        call("dialog:open", serde_json::json!({})).is_err(),
        "dialog:open must not exist on the IPC allowlist"
    );
    assert!(
        call(
            "plugin:opener|open_url",
            serde_json::json!({"url":"file:///etc/passwd"})
        )
        .is_err(),
        "the webview must not receive the opener plugin permission"
    );

    // SEC-18 negative test: open_workspace accepting a raw path argument was REMOVED.
    assert!(
        call(
            "open_workspace",
            serde_json::json!({"path": workspace.path()})
        )
        .is_err(),
        "open_workspace must not exist on the IPC allowlist"
    );

    // No folder chosen yet: import_marks fails with a typed error contract { "code": "<code>" }.
    let err_resp = tauri::test::get_ipc_response(
        &webview,
        request("import_marks", serde_json::json!({"paperId":"z_6WG6QNHB"})),
    )
    .unwrap_err();
    assert_eq!(
        err_resp["code"], "internal",
        "IPC error must strictly conform to {{ \"code\": \"<code>\" }}"
    );

    // List papers via IPC command list_zotero_papers (SEC-16)
    let papers_val = call("list_zotero_papers", serde_json::json!({})).unwrap();
    let papers_arr = papers_val.as_array().unwrap();
    assert_eq!(
        papers_arr.len(),
        3,
        "Expected 3 papers from stand-in fixtures"
    );
    assert!(papers_arr
        .iter()
        .any(|p| p["id"] == "z_6WG6QNHB" && p["marksCount"] == 2));
    let paper_summary = papers_arr.iter().find(|p| p["id"] == "z_6WG6QNHB").unwrap();
    assert!(paper_summary.get("attachmentKey").is_none());
    assert!(paper_summary.get("attachment_key").is_none());
    assert!(paper_summary.get("pdf_key").is_none());
    assert!(paper_summary["linkAvailability"].is_object());

    // Initially get_workspace returns null/None.
    let initial_ws = call("get_workspace", serde_json::json!({})).unwrap();
    assert!(initial_ws.is_null());

    // choose_folder opens via the port picker (no path argument accepted from UI).
    let chosen = call("choose_folder", serde_json::json!({})).unwrap();
    assert!(chosen.is_object());
    assert!(chosen["path"].is_string());

    // get_workspace now returns the configured folder.
    let active_ws = call("get_workspace", serde_json::json!({})).unwrap();
    assert_eq!(active_ws["path"], chosen["path"]);

    let unresolved = tauri::test::get_ipc_response(
        &webview,
        request("import_marks", serde_json::json!({"paperId":"z_NOPE1234"})),
    )
    .unwrap_err();
    assert_eq!(
        unresolved["code"], "attachment_unresolved",
        "import must resolve a paper attachment from the backend cache"
    );

    let report = call("import_marks", serde_json::json!({"paperId":"z_6WG6QNHB"})).unwrap();
    assert_eq!(report["imported"], 2);

    let history = call("read_history", serde_json::json!({"paperId":"z_6WG6QNHB"})).unwrap();
    let events = history.as_array().unwrap();
    // Two marks, one backend-only metadata snapshot, then the first milestone (R-11).
    assert_eq!(events.len(), 4);
    assert_eq!(events[0]["type"], "mark_import");
    assert_eq!(events[0]["author"], "Me");
    assert_eq!(events[1]["type"], "mark_import");
    assert_eq!(events[2]["type"], "paper_metadata");
    assert_eq!(events[2]["payload"]["pdf_key"], "H3E7BPJW");
    assert_eq!(events[3]["type"], "milestone");
    assert_eq!(events[3]["payload"]["reason"], "import");

    // Studio Workbench persistence + milestone + SSRF-safe PDF URL checks (v0.2.0)
    assert!(call(
        "open_pdf_url",
        serde_json::json!({"url": "http://127.0.0.1/secret.pdf"})
    )
    .is_err());

    let studio_payload = serde_json::json!({
        "state": {
            "paperId": "doi_10_48550_arxiv_1706_03762",
            "title": "Attention Is All You Need",
            "authors": "Vaswani et al.",
            "year": "2017",
            "doi": "10.48550/arXiv.1706.03762",
            "pdfUrl": "https://arxiv.org/pdf/1706.03762.pdf",
            "sourceLabel": "OpenAlex",
            "bodyParagraphs": ["The dominant sequence transduction models..."],
            "highlights": [{
                "id": "hl_1",
                "page": 1,
                "color": "yellow",
                "quote": "dominant sequence transduction models",
                "note": "Core claim",
                "ts": "2026-12-01T00:00:00Z"
            }],
            "strokes": [{
                "id": "stroke_1",
                "color": "#B54A32",
                "width": 2.4,
                "points": [{"x": 10.0, "y": 20.0}, {"x": 45.5, "y": 28.0}]
            }],
            "updatedAt": "2026-12-01T00:00:00Z"
        }
    });
    call("save_studio_paper", studio_payload).unwrap();

    let loaded_studio = call(
        "load_studio_paper",
        serde_json::json!({"paperId": "doi_10_48550_arxiv_1706_03762"}),
    )
    .unwrap();
    assert_eq!(loaded_studio["title"], "Attention Is All You Need");
    assert_eq!(loaded_studio["highlights"].as_array().unwrap().len(), 1);
    assert_eq!(loaded_studio["strokes"].as_array().unwrap().len(), 1);

    let listed_studio = call("list_studio_papers", serde_json::json!({})).unwrap();
    assert_eq!(listed_studio.as_array().unwrap().len(), 1);

    let studio_report = call(
        "record_studio_milestone",
        serde_json::json!({
            "paperId": "doi_10_48550_arxiv_1706_03762",
            "doi": "10.48550/arXiv.1706.03762",
            "label": "First studio pass",
            "marks": [{
                "key": "st_hl_1",
                "kind": "highlight",
                "text": "dominant sequence transduction models",
                "comment": "Core claim",
                "color": "#ffd400",
                "page_index": 1,
                "added": "2026-12-01T00:00:00Z",
                "modified": null
            }]
        }),
    )
    .unwrap();
    assert_eq!(studio_report["imported"], 1);
    assert!(studio_report["milestone"].is_string());
    let first_studio_ms = studio_report["milestone"].as_str().unwrap().to_owned();

    // Add a second highlight + save second milestone, then restore back to first milestone (R-13).
    let mut updated_studio = loaded_studio.clone();
    updated_studio["highlights"]
        .as_array_mut()
        .unwrap()
        .push(serde_json::json!({
            "id": "hl_2",
            "page": 1,
            "color": "green",
            "quote": "self-attention layers",
            "note": "Follow-up",
            "ts": "2026-12-01T00:01:00Z"
        }));
    call(
        "save_studio_paper",
        serde_json::json!({ "state": updated_studio }),
    )
    .unwrap();
    call(
        "record_studio_milestone",
        serde_json::json!({
            "paperId": "doi_10_48550_arxiv_1706_03762",
            "doi": "10.48550/arXiv.1706.03762",
            "label": "Second studio pass",
            "marks": [
                studio_report_mark(),
                {
                    "key": "st_hl_2",
                    "kind": "highlight",
                    "text": "self-attention layers",
                    "comment": "Follow-up",
                    "color": "#2b8a3e",
                    "page_index": 0,
                    "added": "2026-12-01T00:01:00Z",
                    "modified": null
                }
            ]
        }),
    )
    .unwrap();

    let restore_res = call(
        "restore_milestone",
        serde_json::json!({
            "paperId": "doi_10_48550_arxiv_1706_03762",
            "milestoneId": first_studio_ms
        }),
    )
    .unwrap();
    assert_eq!(restore_res["restored"], true);
    assert_eq!(restore_res["restoredMarks"].as_array().unwrap().len(), 1);
    let synced_after_restore = call(
        "load_studio_paper",
        serde_json::json!({"paperId": "doi_10_48550_arxiv_1706_03762"}),
    )
    .unwrap();
    assert_eq!(
        synced_after_restore["highlights"].as_array().unwrap().len(),
        1
    );

    // Note external-edit warning & strict 512 KB cap (R-14).
    let saved_note = call(
        "save_note_status",
        serde_json::json!({
            "paperId": "doi_10_48550_arxiv_1706_03762",
            "content": "Initial note",
            "expectedHash": null
        }),
    )
    .unwrap();
    assert_eq!(saved_note["outsideEdit"], false);

    let note_path = workspace
        .path()
        .join(".scribetrace/notes/doi_10_48550_arxiv_1706_03762.md");
    std::fs::write(&note_path, "Edited by another app").unwrap();
    let note_status = call(
        "read_note_status",
        serde_json::json!({"paperId": "doi_10_48550_arxiv_1706_03762"}),
    )
    .unwrap();
    assert_eq!(note_status["outsideEdit"], true);
    assert_eq!(note_status["content"], "Edited by another app");

    let oversized = "x".repeat(512 * 1024 + 16);
    let too_large_err = tauri::test::get_ipc_response(
        &webview,
        request(
            "save_note_status",
            serde_json::json!({
                "paperId": "doi_10_48550_arxiv_1706_03762",
                "content": oversized,
                "expectedHash": null
            }),
        ),
    )
    .unwrap_err();
    assert_eq!(too_large_err["code"], "too_large");

    // Cross-device synced purge cleanup banner & deletion (R-16).
    let local_device = events[0]["device"].as_str().unwrap();
    let peer_file = workspace
        .path()
        .join(".scribetrace/papers/z_6WG6QNHB/peer-laptop.jsonl");
    let purge_line = serde_json::json!({
        "v": 1,
        "id": "00000000-0000-4000-8000-000000000999",
        "device": "peer-laptop",
        "seq": 1,
        "ts": "2026-12-02T00:00:00Z",
        "author": "Me",
        "type": "purge",
        "payload": {
            "covers": {
                local_device: 4
            }
        }
    });
    std::fs::write(&peer_file, format!("{purge_line}\n")).unwrap();

    let cleanup_status = call(
        "check_purge_cleanup",
        serde_json::json!({"paperId": "z_6WG6QNHB"}),
    )
    .unwrap();
    assert_eq!(cleanup_status["hiddenFiles"], 1);
    let deleted = call(
        "cleanup_purged_files",
        serde_json::json!({"paperId": "z_6WG6QNHB"}),
    )
    .unwrap();
    assert_eq!(deleted, 1);
    assert!(peer_file.exists(), "purge tombstone file must remain");
}

fn studio_report_mark() -> serde_json::Value {
    serde_json::json!({
        "key": "st_hl_1",
        "kind": "highlight",
        "text": "dominant sequence transduction models",
        "comment": "Core claim",
        "color": "#ffd400",
        "page_index": 0,
        "added": "2026-12-01T00:00:00Z",
        "modified": null
    })
}
