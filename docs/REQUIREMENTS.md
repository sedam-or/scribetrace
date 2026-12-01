# ScribeTrace: Functional & Non-Functional Requirements (`v0.2.0` SRS)

**Date:** 2026-12-01 · **Version:** `v0.2.0` (Supersedes v1.1 draft scope; preserves full `R-01`–`R-43` lineage)  
**Standard:** EARS notation + ECC `product-capability` contract · **Traceability:** [SYSTEM-DESIGN.md](SYSTEM-DESIGN.md) · [DESIGN.md](../DESIGN.md) · [SECURITY-REQUIREMENTS.md](SECURITY-REQUIREMENTS.md)

---

## 1. Capability Restatement (`v0.2.0`)
**For** researchers reading technical papers via DOI, local PDFs, or Zotero 7, **ScribeTrace `v0.2.0`** unifies effortless browser-smooth reading and marking (arbitrary drag-select text highlights, multi-color margin notes, and smooth Bézier freehand ink strokes saved directly to local `.scribetrace/` files) with diachronic milestone diffs, one-click citation formatting, Obsidian export, Zotero sync, and NDA-grade Forget erasure—all inside a responsive tiling-friendly interface with clear onboarding and unambiguous navigation.

---

## 2. Functional Requirements (`FR`)

### 2.1 Onboarding & Multi-Entry Launch
| ID | Requirement (EARS) | Priority | Maps Legacy | Verification |
| --- | --- | --- | --- | --- |
| **FR-01** | WHEN ScribeTrace launches with no active library loaded, the system SHALL present a plain-language onboarding view stating what the app does in 1 sentence plus a 3-step summary (`1. Open Paper → 2. Highlight & Ink → 3. Save History`). | Must | `R-36` | UI test + E2E (`setup-view`) |
| **FR-02** | ON the first screen (`setup-view`), the user SHALL be able to paste a DOI / arXiv URL or load a local `.pdf` immediately—or click 1-click **Try Sample Paper**—without being blocked by Zotero setup. | Must | `R-36`, `R-41` | UI test |
| **FR-03** | ON the same setup surface (and accessible anytime via **Back to setup** / **Zotero Setup**), the system SHALL provide the 3-step local Zotero 7 + `.scribetrace/` workspace folder configuration cards (`setup-step-1..3`). | Must | `R-05` | `e2e/test_walking_skeleton.mjs`, UI test |

### 2.2 Direct DOI-to-PDF Resolution & Viewing
| ID | Requirement (EARS) | Priority | Maps Legacy | Verification |
| --- | --- | --- | --- | --- |
| **FR-04** | WHEN a user opens a paper by DOI (`10.48550/arXiv.*` or publisher DOI) or clicks **Open PDF**, the system SHALL resolve the direct `.pdf` URL (`https://arxiv.org/pdf/<id>.pdf` or OpenAlex OA `best_oa_location.pdf_url` / `primary_location.pdf_url`) before falling back to `https://doi.org/<doi>`. | Must | `R-35`, `R-41` | Unit test (`quotes/oa` tests) |
| **FR-05** | WHEN opening a resolved public HTTPS PDF URL in Desktop mode, the Tauri backend SHALL validate the URL with `is_safe_public_https_url` (HTTPS only, public host, no credentials/traversal/control bytes) and dispatch it directly via the OS handler or preview it inside the built-in Reader Workbench. | Must | SEC-23/24 | Rust unit tests (`commands.rs`) |
| **FR-06** | WHEN opening a local `.pdf` file via file picker, the system SHALL compute a `sha256` content fingerprint (`h_<16hex>`), render the document in the Reader Workbench `<object type="application/pdf">`, and attach its workspace annotation panel alongside the viewer. | Must | `R-40` | UI test |

### 2.3 Interactive Highlighting, Freehand Ink & Auto-Save Studio
| ID | Requirement (EARS) | Priority | Maps Legacy | Verification |
| --- | --- | --- | --- | --- |
| **FR-07** | IN the Paper / Reading Workbench, the user SHALL be able to select arbitrary words or phrases via native browser pointer drag-selection (`window.getSelection()`) without sentence-level lock-in. | Must | `R-43` | UI logic + prototype verified |
| **FR-08** | WHEN text is selected (or an existing highlight is clicked), the system SHALL open a high-contrast floating popover anchored cleanly inside the viewport with 3 color swatches (Yellow, Green, Red), **`+ Note`**, **`Copy Citation`**, and **`Delete`** (when editing existing marks), preserving the user's text selection cleanly on click (`mousedown.preventDefault`). | Must | `R-15`, `R-43` | UI component test |
| **FR-09** | WHEN highlights or highlight margin notes are created, recolored, edited, or deleted, the system SHALL update the live visible state immediately and auto-save to `<workspace>/.scribetrace/studio/<paper-id>.json` (or local fallback in Demo/Web mode) with a clear visible save status indicator (`Saved`). | Must | `R-06`, `R-14` | Rust storage test + UI test |
| **FR-10** | WHEN the user switches to **Freehand Ink (`Coret Bebas`)**, the system SHALL capture smooth pointer paths rendered with quadratic Bézier interpolation across multi-page paper coordinates, supporting 3 ink colors + **Undo** + automatic local persistence. | Must | `mark.kind=ink` | UI component + persistence test |

### 2.4 Workspace, Library & Navigation Hierarchy
| ID | Requirement (EARS) | Priority | Maps Legacy | Verification |
| --- | --- | --- | --- | --- |
| **FR-11** | EVERY screen deeper than Library/Onboarding SHALL provide an explicit, predictable Back control (`← Library`, `← Back to paper`, `← Setup`, and `← Papers` when sidebar is collapsed or tiled). | Must | Navigation UX | UI tests |
| **FR-12** | THE application SHALL support multi-workspace creation via OS-dialog-confined selection (`SEC-18`), workspace switching, search filtering across title/authors/DOI, and persistence of locally added DOI/PDF papers inside `<workspace>/.scribetrace/` so they reload across restarts. | Must | `R-05`, `SEC-18` | Rust integration + UI tests |

### 2.5 History, Milestones, Export, Zotero & Forget Continuity (`v0.1.0` Parity)
| ID | Requirement (EARS) | Priority | Maps Legacy | Verification |
| --- | --- | --- | --- | --- |
| **FR-13** | USERS SHALL be able to click **Save Milestone** inside the Reader's History tab to append visible studio highlights/ink strokes (`MarkImport`) and write a named `Milestone` event directly to append-only per-device `.scribetrace/papers/<id>/<device>.jsonl`. | Must | `R-06`, `R-11` | Rust use-case test |
| **FR-14** | IN the Timeline tab, users SHALL be able to inspect all milestones, rename any milestone inline, compare any `(From, To)` pair (`+Added`, `~Edited`, `-Removed`, note diffs), copy a structured Markdown diff summary, and inspect raw JSONL events. | Must | `R-12`, `R-38` | `milestones.test.ts` + UI test |
| **FR-15** | IN the Markdown & Quotes tab, users SHALL edit per-paper `note.md` with auto/manual save (`R-14`) and copy formatted quotes in **Obsidian Callout**, **Pandoc**, or **Plain** presets (`R-15`, `R-38`). | Must | `R-14`, `R-15` | `v1_features.test.tsx` |
| **FR-16** | IN the Actions & Source tab, users SHALL access **Import/Refresh from Zotero 7** (`R-01..R-04`), **On-Focus Zotero refresh check** (`R-37`), **Open PDF in Zotero / Show in Zotero / Open DOI page** (`R-35`), **Export to Obsidian** (`R-17`), **Download `.scribetrace.jsonl`**, and **Forget this paper's history** (`R-16`). | Must | `R-01..R-17`, `R-35`, `R-37` | Rust & UI test suites |

---

## 3. Non-Functional Requirements (`NFR`)

| ID | Category | Measurable Requirement | Target / Threshold | Verification Method |
| --- | --- | --- | --- | --- |
| **NFR-01** | **Design & Anti-Slop** | All surfaces SHALL implement the unified Archival Editorial visual world in [DESIGN.md](../DESIGN.md) with single primary CTA discipline and **zero** generic AI-slop (`#1d4ed8` SaaS blue defaults, purple gradients, nested cards, competing primary fills). | **3 themes** (`Light`, `Sepia`, `Dark Ink`) persisted cleanly | Visual inspection + CSS audit |
| **NFR-02** | **Contrast & Accessibility** | Body copy, controls, muted captions, and floating popovers SHALL satisfy WCAG 2.2 Level AA across all 3 themes, with full keyboard navigation, ARIA roles/labels, visible focus outlines, and `prefers-reduced-motion` support. | **Contrast ≥ 4.5:1** text / ≥ 3.0:1 UI borders; 0 color-only diff states | Contrast verification + `axe`/test assertions |
| **NFR-03** | **Dynamic Tiling & Responsiveness** | The Tauri window SHALL permit fluid resizing (`resizable: true`, `minWidth: 420`, `minHeight: 500`), offer a keyboard/pointer split-pane resizer (`240px–480px`), collapse cleanly below `760px` into a single-column reading view with slide-over annotation drawer, and produce **zero** horizontal overflow. | Full usability across **420 px – 1440 px+** | Playwright / Resize inspection |
| **NFR-04** | **Privacy & Local-First Trust** | Zero telemetry, zero user accounts, zero background daemons or `setInterval` polling (`lint-ui-boundaries`), zero edits to source PDFs or Zotero SQLite, and author defaulting to `"Me"`. | **0** unsolicited network connections | `pnpm lint` boundary test |
| **NFR-05** | **SSRF, Path & XSS Security** | UI never reads filesystem directly (`SEC-18`); external PDF URLs require public HTTPS non-RFC1918/non-loopback validation; annotation quotes/notes render strictly as inert text without `dangerouslySetInnerHTML`/`innerHTML` injection; studio filenames enforce `[A-Za-z0-9_-]{1,128}`. | **0** lint violations; 100% negative security unit tests pass | `cargo test`, `pnpm lint` |
| **NFR-06** | **Architecture & Dependency Budget** | Preserve clean inward dependencies (`src-core` pure domain/app with zero Tauri/TLS/PDF/notify crates), absent `pdfjs-dist`, bounded direct dependencies, and core test coverage. | **≤ 15 Rust crates, ≤ 6 JS pkgs, ≥ 80% core line cov** | `./tools/check-gates.sh`, `cargo llvm-cov` |
| **NFR-07** | **Crash Safety & Open Format Compatibility** | `spec/FORMAT.md` v1 line envelope and CLI tools (`scribetrace-cli check` / `export`) SHALL remain 100% compatible with existing files and skip corrupt lines without rewriting existing JSONL lines. | **100%** `spec_vectors` + crash-append tests green | `cargo test -p scribetrace-core` |
| **NFR-08** | **Copy & Brand Discipline** | User-facing strings SHALL stay plain, honest, calm, without exclamation marks or disallowed marketing claims (`verifiable history`), verified cleanly by `strings.test.ts`. | **0** disallowed terms; 100% `en.json` key coverage | `pnpm test` (`strings.test.ts`) |


---

## Web Edition & Zero-PII Middleware Addendum (`v0.2.1`)
- **FR-17 (Zero-Login Web Edition Persistence):** Hosted static builds (such as GitHub Pages at `/scribetrace/app/`) persist paper state, highlights, ink strokes, Markdown notes, and milestones in `window.localStorage` (`WEB_STORAGE_KEY`), and cache dropped local PDF binaries in browser `IndexedDB` (`scribetrace-web-pdf-cache`), enabling instant reload recovery without user accounts.
- **NFR-09 (Desktop vs Web Privacy Boundary):** Native Desktop binaries (`__TAURI_INTERNALS__`) keep strict `NFR-04` zero-telemetry behavior (`127.0.0.1:23119` Zotero loopback only). Any engagement metrics on the hosted Web Edition are opt-in via external Worker middleware (`tools/oa-proxy/worker.mjs` `POST /events`), strictly schema-allowlisted (`{ event, surface }` only), cookie-free (`credentials: "omit"`), and reject any PII, paper IDs, DOIs, or text fields with HTTP `400`.
