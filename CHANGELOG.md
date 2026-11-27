# Changelog

All notable changes to ScribeTrace are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-11-27
### Added
- **Multi-Workspace Support (`SEC-18` compliant):** Approved workspace tracking in `Session` (`list_workspaces`, `switch_workspace`), header Workspace Switcher, and `+ Workspace` action.
- **Day-1 & Habit Hooks (`R-36`–`R-38`):** 1-click **Try with Sample Project** demo mode (`createSampleRpc`), **Paper Search** filter, **On-Focus Zotero Refresh** prompt (`window` focus check with zero background polling), **Quote Format Presets** (`Obsidian Callout`, `Pandoc`, `Plain`), and **Markdown Milestone Diff Summary** copy.
- **Full Desktop Use Cases Wired End-to-End:** `list_milestones`, `milestone_diff`, `rename_milestone`, `forget_paper` (`R-16`), `read_note`/`save_note` (`R-14`), and one-way `export_obsidian` (`R-17`, marker-protected) across `scribetrace-core`, `scribetrace-shell`, and the React UI.
- **Web Sandbox & WASM Foundation (`R-40`–`R-43`, ADR 0016):** `scribetrace-core` feature-gated (`native-adapters`), new `scribetrace-wasm` crate, `WebSandboxView` (local PDF drop with SHA-256 fingerprint, OpenAlex/arXiv OA resolution, closed-access fallback, reflowable notes, `.scribetrace.jsonl` & Markdown export), and `tools/oa-proxy/` Serverless OA Proxy with OA allowlist & anti-SSRF guards.
- **Cross-Platform Release Matrix:** `.github/workflows/release.yml` updated for Linux (`deb`, `AppImage`), macOS (`dmg`, `app`), and Windows (`msi`, `nsis`).

## [Unreleased]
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

## Release notes draft: 1.0.0 (not released)
Draft for the 1.0.0 release (AppImage first); do not publish until a release exists and the owner has checked the release candidate (decision n).
- **What it is:** a recorder and history viewer for Zotero marks. Import marks, see milestones, compare two, copy a quote with its citation, keep notes, forget a paper's history, export one way to Obsidian.
- **Who it is for:** PhD students and postdocs who use Zotero 7 and write in Markdown or Obsidian.
- **Known limits:** needs Zotero 7 with local access on; no history of changing web pages; PDF and Markdown only; file format is unstable v0; Linux first.
- **Claims to hold back until measured:** installer size, memory, start time, first-mark-in-5-minutes.
