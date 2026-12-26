# Changelog

All notable changes to ScribeTrace are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased] (Target: v0.2.3)
### Added
- **Walking-Skeleton E2E README Reproducibility (Issue #16):**
  - Updated [`e2e/README.md`](e2e/README.md) with the exact prerequisites checked by `e2e/run-linux.sh`, `e2e/test_walking_skeleton.mjs`, and `.github/workflows/e2e.yml` (`webkitgtk-webdriver`, `xdotool`, `xvfb`, `tauri-driver`), the exact build-and-run command (`pnpm build && cargo build --release -p scribetrace-shell --features custom-protocol && ./e2e/run-linux.sh --release`), and the expected green output from `main` (`d3f4c72`, Run `51539515059`).
- **Zotero Error Wording Review (`en.json` & `id.json`, Issue #5):**
  - Updated `zotero.error.too_large.body` in [`src/strings/en.json`](src/strings/en.json) and [`src/strings/id.json`](src/strings/id.json) to use plainer phrasing (`"at once"`) and give a clear next step (`"Check your Zotero library size or press Check again."`), updating the matching assertion in [`tests-ui/setupMachine.test.tsx`](tests-ui/setupMachine.test.tsx).
- **Windows Manual Validation Report Template (Issue #2):**
  - Added [`docs/validation/REPORT-TEMPLATE-WINDOWS.md`](docs/validation/REPORT-TEMPLATE-WINDOWS.md) covering Windows version, Zotero 7 version, ScribeTrace build name, and pass/fail checklists for [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md) §3 and §4 with no fields for names, emails, or paper titles.
  - Linked the template from the untested note in [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md) §2.
- **Setup Screen Keyboard Accessibility Audit & Upload Focus Ring Fix (Issue #15):**
  - Audited every interactive control across `AppShell`, `SetupView`, `FolderPicker`, and `Button` and added visible `:focus-within` / `:has(:focus-visible)` focus outlines to `.st-pdf-upload-label` in [`src/main.css`](src/main.css) so keyboard-tabbed `"Open local PDF"` and upload buttons render clear focus rings.
  - Added accessible-name and focus-ring CSS assertions for `SetupView` controls in [`tests-ui/setupMachine.test.tsx`](tests-ui/setupMachine.test.tsx).
- **Troubleshooting Guide String Parity Check (Issue #17):**
  - Aligned [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md) §12 row 4 verbatim with `history.skipped_lines` (`"{count} damaged lines were skipped. Your files were not changed."`) in `src/strings/en.json` and marked the two AppImage rows as general symptoms without changing `src/strings/en.json`.
  - Added `USER-GUIDE §12 troubleshooting quotes real en.json messages verbatim` in [`tests-ui/strings.test.ts`](tests-ui/strings.test.ts).
- **No-DOI & No-PDF Zotero Stand-in Fixture (Issue #11):**
  - Added [`tests/fixtures/zotero-no-doi/`](tests/fixtures/zotero-no-doi/items_all.json) containing a synthetic Zotero item (`N0D01PDF`) with no `DOI` field and no PDF attachment while leaving `tests/fixtures/zotero/` and `zotero-standin` loopback binding untouched.
  - Added `test_list_papers_no_doi_and_no_pdf_fixture` in [`src-core/tests/standin_replay_test.rs`](src-core/tests/standin_replay_test.rs) verifying `ZoteroHttp::list_papers` reports `doi_display: None`, `attachment_key: None`, `marks_count: 0`, and `NoDoi`/`NoPdf` link availability.
- **CLI Usage Exit Codes (`scribetrace-cli --help`, GitHub Issue #9):**
  - Added the `exit codes:` section (`0`, `1`, `2`) to `USAGE` in [`src-cli/src/lib.rs`](src-cli/src/lib.rs) matching [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md) §9 (`0  all lines are fine`, `1  damaged lines were found (check)`, `2  usage or read error`).
  - Extended `help_and_version_exit_0` in [`src-cli/tests/cli.rs`](src-cli/tests/cli.rs) to assert all three documented exit codes appear in `--help` output.
- **Truncated JSON Test Vector & CLI Check Coverage (Issue #12):**
  - Added [`spec/vectors/bad/not_json_truncated.jsonl`](spec/vectors/bad/not_json_truncated.jsonl) and registered `"bad/not_json_truncated.jsonl"` (`"expect": "not_json"`) in [`spec/vectors/manifest.json`](spec/vectors/manifest.json) to cover mid-JSON line truncation under `FORMAT.md` §5.
  - Added `check_exits_1_and_names_truncated_json_line` in [`src-cli/tests/cli.rs`](src-cli/tests/cli.rs) verifying `scribetrace-cli check <folder>` exits with `1` and reports `bad 1 [not_json 1]`.
- **CLI Timeline Command, Linux Packaging & Visual Regression Suite (Issue #9):**
  - Added read-only `scribetrace-cli timeline <folder> [--paper <id>]` (`src-cli/src/lib.rs`) printing terminal-safe milestone timestamps, reasons, mark counts, labels, and IDs, paired with golden test coverage (`src-cli/tests/golden/timeline.txt`) and usage/read-only safety assertions (`src-cli/tests/cli.rs`).
  - Added Linux distribution manifests under `packaging/`: `org.scribetrace.app.desktop`, AppStream `org.scribetrace.app.metainfo.xml`, Flatpak `org.scribetrace.app.yml`, and AUR `packaging/aur/PKGBUILD` + `.SRCINFO`, validated automatically by [`tools/packaging.test.mjs`](tools/packaging.test.mjs) inside `pnpm lint`.
  - Added multi-theme (`light`, `sepia`, `dark`) WCAG AA/AAA token contrast & responsive `420x500` / `Full Reader` layout checks in [`tests-ui/visualRegression.test.tsx`](tests-ui/visualRegression.test.tsx), paired with headless Chrome verification on `dist-pages/`.
- **WebAssembly Core Parity (`scribetrace-wasm`) & `.scribetrace.jsonl` Bidirectional Import:**
  - Extended `src-wasm/src/lib.rs` with zero-`unsafe` linear-memory C-ABI exports (`st_input_ptr`, `st_output_ptr`, `st_eval`) and `parse_jsonl_to_state` backed directly by `scribetrace-core` (`classify_line`, `merge_events`, `visible`, `sort_for_display`, `milestones`, `marks_at_current_view`, `compute_milestone_diff`).
  - Added [`tools/build-wasm.mjs`](tools/build-wasm.mjs) (`wasm32-unknown-unknown` release build into lazy-split [`src/rpc/wasm-bytes.generated.ts`](src/rpc/wasm-bytes.generated.ts)) and [`src/rpc/wasm-bridge.ts`](src/rpc/wasm-bridge.ts), wired into `pnpm build:web` and `.github/workflows/deploy-web.yml` with zero extra Cargo/npm dependencies.
  - Updated `createWebLocalStorageRpc` (`src/rpc/web-storage.ts`) to emit spec-valid UUIDs and UTC timestamps (`specUtcNow`), route `milestone_diff` through `diffMilestonesWithWasm`, and added `importJsonlPaper` + **Import `.scribetrace.jsonl`** UI (`WebSandboxView.tsx`, `en.json`, `id.json`) so `.scribetrace.jsonl` archives import seamlessly into Web Studio `localStorage` with full timeline & diff support.
  - Added WASM parity & round-trip import tests in [`tests-ui/wasmParity.test.tsx`](tests-ui/wasmParity.test.tsx).
- **Full Bahasa Indonesia Localization & Live Language Switcher (`src/strings/id.json`, `src/strings.ts`, `AppShell.tsx`):**
  - Added 1:1 Bahasa Indonesia translation ([`src/strings/id.json`](src/strings/id.json)) covering 100% of `en.json` keys and placeholders in calm `BRAND.md` voice, plus reactive `useLocale` / `setLocale` / `getLocale` store persisted to `localStorage` (`scribetrace.locale`) with automatic `navigator.language` detection.
  - Added header `EN | ID` language selector (`data-testid="locale-select"`) in `AppShell.tsx`, wired live re-rendering across `App.tsx` and `MilestoneTimeline.tsx` date formatting, replaced remaining hardcoded ARIA labels (`app.sidebar.resize`, `app.toast.dismiss`), and expanded `tests-ui/strings.test.ts` with 100% key/placeholder parity and `BRAND.md` checks.
- **Milestone Restore (`R-13`, `spec/FORMAT.md` §3/§7):**
  - Enabled typed `MilestoneRestorePayload` (`milestone_restore` with `milestone` + per-device `seen` map) across `src-core` (`event.rs`, `line.rs`, `active_view_events`, `marks_at_current_view`, `RestoreMilestone` use case) and validated against official `spec/vectors/good/milestone_restore.jsonl` plus bad restore vectors (`bad_payload_restore_not_uuid.jsonl`, `bad_payload_restore_zero_seen.jsonl`).
  - Added `before_restore` milestone auto-capture on unsaved changes (enabling append-only *restore-of-restore*), live Studio highlight/stroke rollback (`sync_studio_after_restore` in `commands.rs`, `applyRestoredMarksToStudioPaper`), Tauri `restore_milestone` IPC command, Web Storage & Mock RPC `restoreMilestone`, and the **Restore this milestone** button & confirmation toast (`history.restore.done`) in `MilestoneTimeline.tsx`.
- **Outside Note-Edit Detection & `512 KB` Limit (`R-14`):**
  - Added `MAX_NOTE_BYTES` (`512 * 1024`), deterministic fingerprint tracking (`.sha256`), external revision preservation under `.scribetrace/notes/<paper>.revisions/`, and `StoreError::TooLarge` -> `SourceErrorCode::TooLarge` (`"too_large"`) across `notes_store.rs`, `read_note_status` / `save_note_status` Tauri commands, and Web/Mock adapters.
  - Wired `notes.outside_edit` warning banners, `notes.too_large` (`512 KB`) inline error feedback, and subtle `obsidian.export.oneway` hints in `PaperPage.tsx` and `PaperStudioView.tsx`.
- **Cross-Device Forget Cleanup Banner (`R-16`):**
  - Added `FsHistoryStore::check_purge_cleanup` / `cleanup_purged_files`, `check_purge_cleanup` / `cleanup_purged_files` IPC commands, and the dismissible `forget.banner` (`Delete hidden files` / `Not now` / `Hidden files deleted.`) in `PaperPage.tsx`.
- **Zero-Network Check for Updates & Privacy Summary (`R-22`):**
  - Added `APP_VERSION` (`src/appVersion.ts`), `privacy.summary` in `SetupView.tsx`, and header **Check for updates** (`update.check.action` / `update.check.body`) panel opening `https://github.com/sedam-or/scribetrace/releases` on click with zero background network calls.
  - Activated all 11 remaining `R-13`/`R-14`/`R-16`/`R-22` localization keys from `PENDING_UNUSED_KEYS` in `tests-ui/strings.test.ts` and added unit + Chrome E2E verification (`tests-ui/issue6Features.test.tsx`, `src-tauri/tests/ipc_slice1.rs`).
- **Linux WebKitGTK Idle Memory & CI Diagnostics (`src-tauri/src/lib.rs`, `e2e/lib/process_tree.mjs`, `docs/adr/0014-linux-idle-memory-budget.md`):**
  - Added `configure_linux_webview` on Linux startup to configure `webkit2gtk::CacheModel::DocumentViewer` and disable unused WebKit subsystems (`page_cache`, `webgl`, `webrtc`, `webaudio`, `media*`, `encrypted_media`, `html5_database`, `offline_web_application_cache`, `dns_prefetching`), keeping GPU compositing defaults untouched while cutting `WebKitWebProcess` PSS by `~11 MB` (`112.71 MB` → `101.44 MB` on CI).
  - Added `/proc/<pid>/smaps` top-mapping diagnostics and `measureTreeSoftwareGlMb` in `ProcessTreeMetrics` so `e2e/test_walking_skeleton.mjs` separates Mesa software LLVMpipe (`libLLVM*`, `libgallium*`, `swrast_dri*`, `libz3*`) overhead under `LIBGL_ALWAYS_SOFTWARE=1` while preserving the strict `<= 200 MB` app + WebKitGTK gate and a `<= 250 MB` total raw ceiling.
- **PDF `/ToUnicode` CMap & CID Hex Glyphs (`src/utils/fullPaperExtractor.ts`):** Added `parseToUnicodeCMap` (`beginbfchar` plus scalar and array `beginbfrange`), `resolveFontCMapMappings`, `mergeCMaps`, and UTF-16BE decoding (`decodePdfHexString`, literal CMap lookup in `decodePdfLiteralString`) so modern subset-encoded PDFs (*Identity-H* / custom CMap) extract readable Unicode text cleanly.
- **Two-Column Academic PDF Reading Order (`src/utils/fullPaperExtractor.ts`):** Added text-matrix/cursor positioning (`parsePdfTextSpans` tracking `Tm`, `Td`, `TD`, `T*`, `Tf`, `TL`), right-column vertical margin anchor detection (`detectRightColumnMarginX`), and column-partitioned sorting (`orderPageSpansToLines`, `mergeSameYSpansToLines`) so wide headers read first, followed by the full left column top-to-bottom and then the full right column top-to-bottom.
- **Redundant Local PDF Extraction Skip (`src/components/WebSandboxView.tsx`):** Updated `loadLocalPdfFile` to reuse cached `localStorage` text when an already-loaded local PDF already has `"Full Text"` and `bodyParagraphs.length >= 2`.
- **Unit & Browser E2E Coverage (`tests-ui/fullPaperReader.test.tsx`):** Added unit assertions for `/ToUnicode` CMap `bfchar`/`bfrange` parsing, CID hex decoding, nested citation brackets (`[13]`), and two-column paragraph ordering, verified alongside headless Chrome upload + highlight + `page.reload()` IndexedDB blob restoration (`dist-pages/`).

### Fixed
- **Supply-Chain Advisory Patch (`Cargo.lock`):** Updated `serde_json` from `1.0.154` to `1.0.157` to resolve `RUSTSEC-2026-0649`, `RUSTSEC-2026-0650`, and `RUSTSEC-2026-0659` in `cargo deny` / `cargo audit`.
- **Linux Launcher Arena/JIT Tuning & CI macOS Stability (`src-tauri/desktop.template`, `e2e/`, `.github/workflows/`):** Set `MALLOC_ARENA_MAX=2`, `G_SLICE=always-malloc`, `JSC_useDFGJIT=0`, and `JSC_useFTLJIT=0` (keeping Baseline JIT, Gigacage, and WebAssembly active) across Linux launcher/E2E runners; added explicit `timeout-minutes: 30` and Cargo registry caching (`actions/cache`) on `CI` cross-platform runners to prevent `macos-latest` starvation.
- **Nested Bracket Citations in `TJ` Arrays (`src/utils/fullPaperExtractor.ts`):** Updated the `TJ` array pattern so citation brackets inside PDF text arrays (e.g., `[(Self-attention connects [13] and gated) ... ]TJ`) do not terminate extraction early.

## [0.2.2] - 2026-12-02 (Beta Testing — Full-Paper Reader Mode, Full-Text Extractors & PDF Fix)
### Added
- **Full-Paper Reader & Inspector Controls (`PaperStudioView`, `StudioPaperSurface`):**
  - Added **Full Reader** (`Escape` to exit) mode expanding the paper and PDF surface edge-to-edge across the viewport while hiding outer app headers, Web top controls, and the right inspector.
  - Added **Hide Panel / Inspector** toggle on desktop so the paper takes 100% width even outside fullscreen.
  - Added semantic section heading typography (`h2`/`h3`) and clickable **Sections** TOC jump pills above the reading sheet with zero DOM highlight offset shift.
- **Full-Text Paper Extractors (`src/utils/fullPaperExtractor.ts`, `src/rpc/web-oa-adapter.ts`):**
  - Automatic full paper body extraction from **arXiv HTML** (`https://arxiv.org/html/<id>`, with clean TeX `alttext` math formatting), **Europe PMC JATS XML** (`fullTextXML`), and zero-dependency **Flate PDF text stream decompression** (`DecompressionStream("deflate")`) for local PDFs and PDF-only Open-Access links.
  - Expanded bundled *Attention Is All You Need* sample paper to full multi-section structure (`z_6WG6QNHB`, auto-upgraded on hydrate).

### Fixed
- **Direct arXiv PDF CORS `301` Redirect & `PDF View` Auto-Switch:** Normalized `arxiv.org/pdf/<id>` URLs without `.pdf` suffix to eliminate arXiv `301` redirects missing `Access-Control-Allow-Origin`, enabling direct same-origin `blob:` `<iframe>` multi-page rendering inside `PDF View`; automatically switches to `PDF View` when dropping a local PDF while extracting full selectable text in background; replaced `<object>` dark blank frames with explicit actionable fallback controls when remote hosts block cross-origin embedding; fixed `ResizeObserver` loop warning during fullscreen toggle via `requestAnimationFrame`.

## [0.2.1] - 2026-12-02 (Beta Testing — Zero-Login Free Web Studio & Middleware)
### Added
- **Hosted Free Web Studio (`github.io/scribetrace/app/`):** Updated `.github/workflows/deploy-web.yml` to build `dist-pages/` (`VITE_BASE_PATH=/scribetrace/app/ pnpm build:web`) and link directly from `website/index.html` and `website/docs.html` via `./app/`.
- **Browser-Local Persistent Storage (`src/rpc/web-storage.ts`):** Added `createWebLocalStorageRpc` (`window.localStorage`) + IndexedDB binary PDF cache (`saveWebPdfBlob`, `loadWebPdfBlob`, `deleteWebPdfBlob`) so highlights, ink strokes, Markdown notes, milestones, and dropped local PDFs persist cleanly across reloads without login, paired with a Browser Library paper-switcher bar inside `WebSandboxView`.
- **Zero-PII Aggregate Engagement Middleware (`tools/oa-proxy/worker.mjs`, `src/rpc/web-telemetry.ts`):** Extended the Cloudflare Worker with `POST /events`, `GET /stats`, and `GET /health` using strict JSON key allowlists (`{ event, surface }` only, HTTP `400` on any unexpected fields/PII), KV or memory aggregate counters, cookie-free `credentials: "omit"` delivery inside `src/rpc/web-oa-adapter.ts` (**R-41**), and a hard `__TAURI_INTERNALS__` block keeping Desktop 100% offline.
- **Documentation Updates:** Updated `PRIVACY.md` (§1.4 Web Edition privacy boundary), `docs/REQUIREMENTS.md` (`FR-17`, `NFR-09`), and `docs/SYSTEM-DESIGN.md` with the GitHub Pages + Worker architecture.

## [0.2.0] - 2026-12-02 (Beta Testing — Paper-First Reading & Annotation Studio)
### Added
- **Paper-First Onboarding (`SetupView`):** Direct DOI / arXiv / PDF launch entry bar, **Try with Sample Project** instant studio launch (`SAMPLE_STUDIO_PAPERS`), and compact optional 3-step Zotero 7 companion setup cards.
- **Interactive Reading & Annotation Studio (`PaperStudioView`, `StudioPaperSurface`):**
  - Native Range-offset browser-smooth drag text selection highlighting (Yellow, Green, Red + inline notes) rendered declaratively without DOM HTML injection.
  - High-contrast floating selection & highlight edit popover (WCAG-verified across themes) with copy citation and delete controls.
  - Smooth quadratic-Bézier freehand ink canvas using `0..1000` normalized coordinates that stay aligned across window resizing, with color swatches, stroke width toggle, and undo/clear controls.
  - Unified 4-tab right inspector (`Marks`, `Notes`, `History`, `Paper & Zotero`) with resizable desktop splitter and narrow-window compact switcher.
- **Dual-Layer Open Storage (`studio_store` & `RecordStudioMilestone`):** Live Studio sessions persist atomically to `<workspace>/.scribetrace/studio/<paper-id>.json`, while **Save Milestone** appends spec-compliant `MarkImport`, `PaperMetadata`, and `Milestone` events to `<workspace>/.scribetrace/papers/<paper-id>/<device>.jsonl` and syncs `FsDeviceStore` head state.
- **Direct DOI-to-PDF Opening (`open_pdf_url` + OpenAlex Abstract Reconstruction):** Resolves arXiv (`10.48550/arXiv.*` and `arxiv.org/*`) and OpenAlex open-access DOIs to direct HTTPS `.pdf` URLs (SSRF-hardened host validation in `commands.rs`), embeds local/OA PDF view alongside interactive text mode, and reconstructs OpenAlex `abstract_inverted_index` paragraphs automatically.
- **Editorial Theme System & Tiling Support:** Curated **Archival Light**, **Parchment Sepia**, **Dark Ink**, and **System** themes (`design/tokens.css`, Burnt Terracotta `#b44318` accent, `Newsreader` + `Inter` + `JetBrains Mono`) paired with dynamic tiling breakpoints down to `420x500`.
- **Specification & Engineering Documentation:** Added `docs/PRODUCT-BRIEF.md`, `docs/REQUIREMENTS.md` (`FR-01`..`FR-16`, `NFR-01`..`NFR-08`), `docs/SYSTEM-DESIGN.md`, and `DESIGN.md`.

### Changed
- Deduped Zotero / Studio device resolution & head sync into shared `commands.rs` helpers and hardened `sanitize_studio_state` to scrub BiDi controls and clamp non-finite ink coordinates.
- Renamed top workspace tabs cleanly to **Library** and **Paper Studio** while maintaining all `v0.1.0` Zotero 7, Obsidian, quote preset, CLI, and Forget controls.

## [0.1.0] - 2026-12-01 (Alpha Testing)
### Added
- **Multi-Workspace Support (`SEC-18` compliant):** Approved workspace tracking in `Session` (`list_workspaces`, `switch_workspace`), header Workspace Switcher, and `+ Workspace` action.
- **Day-1 & Habit Hooks (`R-36`–`R-38`):** 1-click **Try with Sample Project** demo mode (`createSampleRpc`), **Paper Search** filter, **On-Focus Zotero Refresh** prompt (`window` focus check with zero background polling), **Quote Format Presets** (`Obsidian Callout`, `Pandoc`, `Plain`), and **Markdown Milestone Diff Summary** copy.
- **Full Desktop Use Cases Wired End-to-End:** `list_milestones`, `milestone_diff`, `rename_milestone`, `forget_paper` (`R-16`), `read_note`/`save_note` (`R-14`), and one-way `export_obsidian` (`R-17`, marker-protected) across `scribetrace-core`, `scribetrace-shell`, and the React UI.
- **Web Sandbox & WASM Foundation (`R-40`–`R-43`, ADR 0016):** `scribetrace-core` feature-gated (`native-adapters`), new `scribetrace-wasm` crate, `WebSandboxView` (local PDF drop with SHA-256 fingerprint, OpenAlex/arXiv OA resolution, closed-access fallback, reflowable notes, `.scribetrace.jsonl` & Markdown export), and `tools/oa-proxy/` Serverless OA Proxy with OA allowlist & anti-SSRF guards.
- **Cross-Platform Release Matrix:** `.github/workflows/release.yml` updated for Linux (`deb`, `AppImage`), macOS (`dmg`, `app`), and Windows (`msi`, `nsis`).

## [0.0.1] - Initial Scaffolding & Slice 4 Foundation
### Added
- Initial project scaffolding and open-source community health files (Apache-2.0).
- Product architecture specifications, threat model, and security-by-design requirements (`docs/`).
- Architectural Decision Records (ADR 0006 through 0013) for staged MVP architecture.
- Continuous integration skeletons (`ci.yml`, `spike4.yml`) with SHA-pinned actions.
- Issue and pull request templates for community contributions.
- Business and brand documents: go-to-market plan, validation protocol, brand voice (`docs/GO-TO-MARKET.md`, `docs/VALIDATION-PROTOCOL.md`, `docs/BRAND.md`).
- Single source of user-facing text (`src/strings/en.json`) and a Linux-first draft user guide (`docs/USER-GUIDE.md`).
- Open history format spec, unstable v0 (`spec/FORMAT.md`), JSON Schema and good/bad sample lines (`spec/`), per ADR 0010.
- `scribetrace-cli` with `check` (per-paper counts, bad lines by reason code, exit 1 if any) and `export` (Markdown, stdout only, untrusted text stripped and escaped); sample project in `spec/sample-project/`; `FsHistoryStore::list_papers`.
- Slice 4: Real import and refresh from local Zotero (127.0.0.1:23119) with GET-only broker defenses (5s timeout, 15 MB limit, no redirects, allowlist path enforcement, Zotero-API-Version: 3 verification), shared SourceErrorCode contract across IPC, list_zotero_papers command, and hostile text protection (R-01, R-02, R-03, R-20).

### Changed
- Decision log now records the pledge (no open core; no account or server), the second-agent review policy and the full-dev roles (decisions o, u, v).

## Release Policy (Pre-1.0 Alpha / Beta)
- Releases follow semantic pre-1.0 tags (`v0.1.0` Alpha → `v0.2.0` Beta) while stabilizing storage format `spec/FORMAT.md` (`unstable v0`) and UX workflows across macOS, Windows, and Linux.
- Claims such as installer footprint, cold memory usage, and five-minute onboarding remain targets until measured across all release targets.
