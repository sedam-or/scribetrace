# ScribeTrace: System Design (`v0.2.0`)

**Date:** 2026-12-01 · **Version Target:** `v0.2.0`  
**Related:** [ARCHITECTURE.md](ARCHITECTURE.md) · [REQUIREMENTS.md](REQUIREMENTS.md) · [DESIGN.md](../DESIGN.md) · [FORMAT.md](../spec/FORMAT.md)

---

## 1. High-Level Architecture Overview

ScribeTrace `v0.2.0` unifies **Paper-First Interactive Reading & Annotation** with **Append-Only Diachronic History (`scribetrace-core`)** behind a strict typed `Rpc` boundary (`src/rpc/rpc.ts`). Zero UI components hold direct filesystem paths, HTTP/fetch logic (isolated exclusively inside `src/rpc/web-oa-adapter.ts`), or raw `@tauri-apps/*` imports (isolated inside `src/rpc/tauri-adapter.ts`).

```text
User (Desktop Tauri v2 Window / Browser Workbench)
  │
  ▼
React 19 Presentation & Studio Layer (src/)
  ├── Onboarding & Library Entry (SetupView + Paper Library)
  │     └── Instant DOI/arXiv paste, Sample Project, Local PDF drop, Optional Zotero 7 setup
  ├── Paper-First Reader & Annotation Workbench (PaperStudioView + WebSandboxView)
  │     ├── Direct DOI → PDF Resolver (src/rpc/web-oa-adapter.ts → OpenAlex / arXiv)
  │     ├── Embedded PDF Frame (<object type="application/pdf">) + Annotated Paper Text Layer
  │     ├── Native Drag-Select Highlighting (Selection/Range → Popover → <mark>)
  │     └── Freehand Quadratic Bézier Ink Canvas (PointerEvents + DPR Canvas + Undo)
  └── Unified 4-Tab Right Studio Panel (Resizable Split / Compact Drawer)
        ├── [1] Coretan (Highlights, Ink Count, Margin Notes, Jump-to-Mark, Copy Citation)
        ├── [2] Catatan (Plain Markdown note.md Editor + Quote Format Presets)
        ├── [3] Riwayat (Milestone Timeline, Rename, 2-Cut Diff, Copy Diff, Save Milestone, Raw JSONL)
        └── [4] Aksi & Zotero (Workspace Switcher, Zotero Import/Open, Obsidian Export, JSONL, Forget)
  │
  ▼  Typed Rpc Seam (tauriRpc | Sample/Mock Rpc + localStorage fallback when no disk folder picked)
Tauri Shell Gateway (src-tauri/src/commands.rs)
  ├── SEC-18 OS Folder Confinement (choose_folder, switch_workspace, export_obsidian)
  ├── SSRF-Guarded External Openers (open_external w/ confirm; open_pdf_url public HTTPS check)
  ├── Studio State Adapter (load_studio_paper, save_studio_paper, list_workspace_papers)
  └── Milestone Recorder (record_studio_milestone -> scribetrace-core MarkImport + Milestone)
  │
  ▼
Workspace Storage on Disk (<workspace>/.scribetrace/)
  ├── papers/<paper-id>/<device-id>.jsonl   # Immutable append-only reading trace & milestones
  ├── notes/<paper-id>.md                   # Plain-text Markdown notes
  └── studio/<paper-id>.json                # Mutable working layer (live text spans, highlights, ink paths)
```

---

## 2. Core Data Flows & State Ownership

### 2.1 Dual-Layer Persistence Model (Live Studio State + Immutable History Log)
Why two coordinated artifacts inside `.scribetrace/` instead of rewriting `.jsonl` files or flooding `.jsonl` on every pen stroke?
1. **Working Studio Layer (`<workspace>/.scribetrace/studio/<paper-id>.json`):**
   - Stores fast, mutable interactive edits: paper title/authors/year/DOI/resolvedPdfUrl, structured annotated paragraphs or text-quote offsets, live highlight list (`id`, `quote`, `color`, `note`, `page`, `ts`), and vector ink strokes (`id`, `color`, `width`, `points: [{x, y}]`).
   - Protected by strict `PaperId` validation (`[A-Za-z0-9_-]{1,128}`), `1 MiB` (`MAX_LINE_BYTES`) size bound, control/BiDi text sanitization, and SEC-18 approved workspace root confinement inside Rust (`scribetrace-core::adapters::studio_store`).
   - Zero `unsafe`, zero new crates (uses existing `serde` + `serde_json` + `std::fs`).
2. **Canonical History Trace (`<workspace>/.scribetrace/papers/<paper-id>/<device-id>.jsonl`):**
   - Completely unchanged `spec/FORMAT.md` v1 envelope.
   - Whenever the user clicks **Save Milestone** (or creates marks on Zotero import), `record_studio_milestone` in Rust reads the paper's live studio highlights and ink strokes, appends any unseen marks (`MarkImport` with `kind: "highlight"` or `kind: "ink"`, valid `#rrggbb` color), updates `PaperMetadataPayload { doi, pdf_key }`, and creates a `Milestone` event (`reason: "manual"`).
   - Consequently, **native ScribeTrace annotations participate 100% in Milestone Diffs, Obsidian Export, `scribetrace-cli check`, `scribetrace-cli export`, and `ForgetPaper` purge.**

### 2.2 Day-0 Demo / No-Folder Fallback Storage
- When the user explores **Sample Project** or pastes a DOI before selecting a disk folder, edits are stored seamlessly in browser `localStorage` keyed by workspace + paper id (`scribetrace.v2.studio.<ws>`), clearly decoupled behind `Rpc` fallback logic while `Folder` workspaces write straight to disk.

### 2.3 Direct DOI-to-PDF Resolution Pipeline
1. User pastes any identifier (`10.48550/arXiv.1706.03762`, `https://arxiv.org/abs/1706.03762`, `10.1109/...`, `https://doi.org/...`) or clicks **Open PDF** / clickable DOI chip on an existing paper.
2. `parsePaperIdentifier` in `src/rpc/web-oa-adapter.ts` short-circuits arXiv DOIs and links immediately to `https://arxiv.org/pdf/<id>.pdf` (`0` external lookup wait).
3. Publisher DOIs query OpenAlex Works API (`https://api.openalex.org/works/https://doi.org/<doi>`) extracting `best_oa_location.pdf_url`, `primary_location.pdf_url`, `locations[].pdf_url`, or `open_access.oa_url`.
4. **Closed-Access Graceful Handling:** If no OA `.pdf` exists, returns paper metadata (`title`, `authors`, `year`, `doi`) + canonical `https://doi.org/<doi>` fallback so user still receives the paper record, can drop their local PDF, and never hits a broken dead end.
5. **Security Enforcement (`src-tauri/src/commands.rs`):** `open_pdf_url(url)` strictly verifies `is_safe_public_https_url` (HTTPS only, public FQDN, refuses `localhost`, `127.*`, `10.*`, `172.16-31.*`, `192.168.*`, `169.254.*`, `[::1]`, `@` userinfo, spaces/control chars, `.` / `..` segments) before delegating to `tauri-plugin-opener`.

### 2.4 Window Tiling & Responsive State Transitions
- `src-tauri/tauri.conf.json`: `"width": 1160, "height": 760, "minWidth": 420, "minHeight": 500, "resizable": true`.
- Runtime width breakpoints tracked via `ResizeObserver` / `window.innerWidth`:
  - **`>= 960px` (Desktop Full):** Dual or triple-region split workspace; resizable margin studio (`260px–480px`) docked beside paper reading surface; optional collapsible sidebar (`st-nav-pane`) when in Library view.
  - **`760px – 959px` (Half-Tile Screen):** Compact top bar (`st-header-tagline` hidden); split pane adapts cleanly down to `260px` studio panel + fluid reader pane.
  - **`< 760px` (Compact / Quarter-Tile / Vertical Split):** Primary reading canvas takes `100%` width; annotation/history panel switches cleanly into an anchored overlay drawer toggled from topbar **`Panel (N)`** button, plus explicit **`← Back`** breadcrumb controls on all nested views.

---

## 3. Component & IPC Contract Summary (`v0.2.0`)

| Command / Seam | Direction | Arguments | Returns | Security Rule |
| --- | --- | --- | --- | --- |
| `choose_folder` / `list_workspaces` / `switch_workspace` | UI -> Tauri | OS dialog / approved path | `WorkspaceInfo` | `SEC-18` (OS picker confinement) |
| `list_workspace_papers` | UI -> Tauri | — | `WorkspacePaperEntry[]` | Scans `.scribetrace/` inside active workspace only |
| `load_studio_paper` / `save_studio_paper` | UI -> Tauri | `StudioPaperState` | `Option<StudioPaperState>` | Validated `PaperId`, `<= 1 MiB`, atomic file write |
| `record_studio_milestone` | UI -> Tauri | `paperId`, `label`, `doi`, `marks[]` | `MilestoneRecordReport` | Appends `MarkImport` + `Milestone` per-device JSONL |
| `open_pdf_url` | UI -> Tauri | `url: string` | `ExternalOpenOutcome` | `is_safe_public_https_url` allowlist guard |
| `open_external` | UI -> Tauri | `target`, `paperId` | `ExternalOpenOutcome` | `SEC-23/24` (Zotero/DOI native confirmation) |
| `list_zotero_papers` / `import_marks` | UI -> Tauri | `paperId` | `PaperItem[]` / `ImportReport` | `127.0.0.1:23119` GET-only, no redirect, 15MB cap |
| `read_note` / `save_note` / `export_obsidian` / `forget_paper` | UI -> Tauri | `paperId`, content | note / report / count | Marker-safe Obsidian write; clock-free Purge tombstone |


---

## Hosted Web Edition & Edge Middleware Architecture (`v0.2.1`)
```
  GitHub Pages (`github.io/scribetrace/`)
   ├── `/`      -> Marketing & Docs (`website/`)
   └── `/app/`  -> Web Studio SPA (`dist/` built with `VITE_BASE_PATH=/scribetrace/app/`)
                     ├── Persistence: `WebLocalStorageRpc` (`localStorage`) + IndexedDB PDF Blob Cache
                     ├── OA Metadata: Browser -> `api.openalex.org` / `arxiv.org`
                     └── Optional Serverless Middleware (`tools/oa-proxy/worker.mjs`, Cloudflare Workers Free Tier)
                           ├── `GET /?url=...` -> Allowlisted OA PDF CORS Proxy (50 MB cap, anti-SSRF)
                           ├── `POST /events`  -> Zero-PII Aggregate Counter (`{ event, surface }` -> KV/memory)
                           └── `GET /stats`    -> Aggregate daily & total counts (read-only)
```
All network primitives remain strictly isolated inside `src/rpc/web-oa-adapter.ts` per **R-41** and `tools/lint-ui-boundaries.mjs`.
