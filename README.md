<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="design/brand/banner-dark.svg">
  <img src="design/brand/banner-light.svg" alt="ScribeTrace — Remember how your reading changed." width="100%">
</picture>

[![CI](https://github.com/sedam-or/scribetrace/actions/workflows/ci.yml/badge.svg)](https://github.com/sedam-or/scribetrace/actions/workflows/ci.yml)
[![Pages](https://github.com/sedam-or/scribetrace/actions/workflows/deploy-web.yml/badge.svg)](https://sedam-or.github.io/scribetrace/)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-b44318.svg)](LICENSE)
[![Release: v0.2.2 Beta](https://img.shields.io/badge/release-v0.2.2%20beta-b44318.svg)](https://github.com/sedam-or/scribetrace/releases)
[![Rust](https://img.shields.io/badge/Rust-workspace-1f1b16.svg)](Cargo.toml)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-1f1b16.svg)](src-tauri/Cargo.toml)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-15803d.svg)](CONTRIBUTING.md)

**A local-first reading studio & history companion you actually own.**
Paste any DOI, arXiv link, or local PDF to read, highlight sentences, and draw freehand ink notes — or sync beside Zotero 7 and Obsidian — saving every pass in open `.scribetrace/` files you own.

`DOI / PDF OR ZOTERO 7 → HIGHLIGHT & INK → MILESTONE → DIFF → OBSIDIAN / FORGET`

[Free Web Studio (`github.io`)](https://sedam-or.github.io/scribetrace/app/) · [Website & Docs](https://sedam-or.github.io/scribetrace/) · [Releases (v0.2.2 Beta)](https://github.com/sedam-or/scribetrace/releases) · [Design System](DESIGN.md) · [Format Spec](spec/FORMAT.md) · [Changelog](CHANGELOG.md)

> *ScribeTrace is an independent project, not affiliated with or endorsed by Zotero or Obsidian.*

</div>

---

## Why ScribeTrace

Most reading tools silently overwrite the past. You highlight a paper during a
first skim, revise your thinking during methods review, and return months later
for a rebuttal — yet your PDF reader only shows today's final state.

- **History of every pass** — Every import and refresh records an append-only
  snapshot. Name milestones (`First skim`, `Methods`, `Rebuttal`) and inspect
  exact `+ added`, `~ edited`, and `- removed` marks between any two cuts.
- **Companion, not a replacement** — Keep reading in Zotero and writing in
  Obsidian. ScribeTrace never modifies your source PDFs and never writes into
  Zotero's database.
- **Conflict-free open files** — History lives in a `.scribetrace/` directory
  beside your project as per-device `.jsonl` logs and plain Markdown notes,
  readable without the app and safe to sync with Syncthing, Dropbox, or Git.
- **Workspace isolation and Forget control** — Separate thesis chapters,
  reading groups, and confidential NDA reviews into distinct workspaces. Use
  **Forget** to remove a paper's local history and record a cross-device purge
  marker.
- **Calm, zero-telemetry architecture** — No accounts, no background daemon,
  and no network requests beyond opt-in GET calls to Zotero on localhost
  (`127.0.0.1:23119`).

## What you get

| Area | Highlights |
| --- | --- |
| Paper Studio (`v0.2.0`) | Open a DOI, arXiv link, or local PDF straight from onboarding; highlight natively (`Selection` popover in Yellow/Green/Red + inline note) and draw normalized Bézier freehand ink |
| Direct PDF Access | Resolves arXiv & OpenAlex open-access DOIs straight to `.pdf` URLs with SSRF-hardened host guards (`open_pdf_url`) + OpenAlex abstract reconstruction |
| Editorial Themes & Tiling | **Archival Light**, **Parchment Sepia**, **Dark Ink**, and **System** themes (`DESIGN.md`); responsive tiling down to `420x500` |
| Zotero 7 Companion | One-click import and refresh from Zotero 7 local API (`127.0.0.1:23119`), plus bundled Sample Project |
| History & Milestones | Named milestones saved to append-only per-device `.jsonl`, arbitrary two-cut diffs (`added` / `edited` / `removed`), Markdown diff copy |
| Citations & Notes | Instant copy presets (`Obsidian Callout`, `Pandoc`, `Plain`), persistent paper Markdown notes, one-way Obsidian `ScribeTrace/` export |
| Workspaces & Erase (`Forget`) | Isolated `.scribetrace/` folders with OS-dialog-verified switching (`SEC-18`) and deterministic purge tombstones |
| CLI | Read-only `scribetrace-cli check` and `scribetrace-cli export` backed by `scribetrace-core` |

## Quick start

### Free Web Studio (`v0.2.2`, Zero Login)

Open **[sedam-or.github.io/scribetrace/app/](https://sedam-or.github.io/scribetrace/app/)** directly in any browser — highlights, freehand ink strokes, Markdown notes, and dropped local PDFs stay saved in your browser (`localStorage` + IndexedDB) without creating an account, with full-paper reading mode (`Full Reader`), section outline jump pills, automatic full-text extraction for arXiv/EuropePMC/PDF, and native multi-page PDF viewing. Export `.scribetrace.jsonl` or Markdown anytime.

### Desktop Beta (`v0.2.2`)

1. Download the `v0.2.2` beta pre-release for **macOS** (`.dmg`), **Windows**
   (`.msi` / `.exe`), or **Linux** (`.deb` / `.AppImage`) from
   [GitHub Releases](https://github.com/sedam-or/scribetrace/releases) and verify
   against the published `SHA256SUMS` file.
2. Paste any **DOI / arXiv link**, open a **local `.pdf`**, or click **Try with Sample Project** on first launch to begin highlighting and sketching right away.
3. *(Optional)* To sync an existing Zotero 7 library, open **Zotero 7 → Settings → Advanced**, tick *"Allow other applications on this computer to communicate with Zotero"*, choose a workspace folder, and press **Connect**.

### CLI (`scribetrace-cli`)

```bash
cargo install --git https://github.com/sedam-or/scribetrace scribetrace-cli
scribetrace-cli check ./my-project
scribetrace-cli export ./my-project --paper z_6WG6QNHB > summary.md
```

### Build and verify from source

Requires Rust, Node.js 22, `pnpm`, and WebKitGTK system libraries on Linux.

```bash
git clone https://github.com/sedam-or/scribetrace.git
cd scribetrace
pnpm install --frozen-lockfile

pnpm lint                     # UI boundary & HTML/path rules
pnpm test                     # Frontend component, setup machine & copy tests
pnpm build                    # TypeScript check + Vite bundle

cargo fmt --all --check       # Rust formatting
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
./tools/check-gates.sh        # Core dependency & binary bloat budget gates
```

## How it fits together

```text
Local Zotero 7 (127.0.0.1:23119 · GET-only · explicit user action)
    │  5s timeout · 15 MB body cap · redirect refusal · API v3 check
    ▼
Desktop Shell (src-tauri · Tauri v2 + Rust)
    ├── React 19 + TypeScript UI (zero fs/network; inert text rendering)
    ├── Session & SEC-18 OS-Dialog Path Boundaries
    ├── Read-Only Obsidian One-Way Exporter (ScribeTrace/ subfolder)
    └── scribetrace-core (pure Rust domain library — zero Tauri/PDF/TLS)
          ├── Append-only per-device JSONL merge & diff engine
          ├── Deterministic cross-device Forget / purge semantics
          └── Shared by scribetrace-cli & scribetrace-wasm
                │
                ▼
      <workspace>/.scribetrace/
          ├── papers/<paper_key>/<device-uuid>.jsonl
          └── notes/<paper_key>.md
```

## Engineering discipline

Quality and security gates run cleanly on every pull request and push to `main`:

- **111 Rust workspace tests** across `scribetrace-core`, `scribetrace-shell`, `scribetrace-cli`, `scribetrace-wasm`, and spec test vectors
- **54 frontend unit tests** + **4 boundary linter tests** verifying copy hygiene, quote presets, setup transitions, native Paper Studio offsets/milestones, and RPC isolation
- **Dependency & core purity gates (`./tools/check-gates.sh`)** enforcing that `scribetrace-core` stays free of Tauri, TLS stacks, filesystem watchers, and PDF parsers (`>= 80%` line coverage enforced via `cargo-llvm-cov`)
- **Supply-chain & DCO checks** via `cargo-deny`, `cargo-audit`, SHA-pinned GitHub Actions, and mandatory `Signed-off-by` commits
- **Hostile text defense** rendering imported highlight strings and Markdown notes strictly as inert text to prevent HTML, script, or BiDi control injection

## Technology stack

| Layer | Choice |
| --- | --- |
| Core Engine | Rust workspace (`scribetrace-core`, zero runtime side effects) |
| Desktop Shell | Tauri v2 (`scribetrace-shell`) · OS native folder picker & IPC boundaries |
| CLI | Rust (`scribetrace-cli`) |
| Frontend UI | React 19 · TypeScript · Vite (`dist/`) |
| Storage Format | Open append-only `.jsonl` logs + Markdown notes (`spec/FORMAT.md`, unstable v0) |
| Local Zotero Bridge | Loopback HTTP (`127.0.0.1:23119`, GET-only, no redirects, explicit actions) |
| Quality Gates | `clippy -D warnings`, `cargo-deny`, `cargo-audit`, `cargo-llvm-cov`, `check-gates.sh` |

## Documentation

- [Documentation site & User Guide](https://sedam-or.github.io/scribetrace/docs.html) — interactive EN / ID web documentation
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — component boundaries, IPC contracts, and lightness budgets
- [`spec/FORMAT.md`](spec/FORMAT.md) — open `.scribetrace/` JSONL event envelope and purge specification
- [`docs/WEB-ARCHITECTURE.md`](docs/WEB-ARCHITECTURE.md) — security-isolated architecture plan for the future Web & DB edition
- [`docs/SECURITY-REQUIREMENTS.md`](docs/SECURITY-REQUIREMENTS.md) & [`docs/THREAT-MODEL.md`](docs/THREAT-MODEL.md) — STRIDE analysis and browser/FS trust boundaries
- [`docs/BRAND.md`](docs/BRAND.md) & [`design/brand/README.md`](design/brand/README.md) — voice, mark geometry, and naming rules

<details>
<summary><strong>Full documentation map</strong></summary>

- [`docs/PRODUCT-BRIEF.md`](docs/PRODUCT-BRIEF.md) — product strategy & pre-1.0 roadmap
- [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md) — functional & non-functional requirements (`FR-01`–`FR-16`, `NFR-01`–`NFR-08`)
- [`docs/SYSTEM-DESIGN.md`](docs/SYSTEM-DESIGN.md) — dual-layer `.scribetrace/studio/` & JSONL architecture
- [`DESIGN.md`](DESIGN.md) — editorial design system, themes, and tiling layout contract
- [`docs/DECISION-LOG.md`](docs/DECISION-LOG.md) — architectural and product decisions
- [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) — developer environment setup
- [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md) — Linux-first manual user guide
- [`docs/BUSINESS.md`](docs/BUSINESS.md) & [`docs/GO-TO-MARKET.md`](docs/GO-TO-MARKET.md) — positioning, pledges, and market strategy
- [`docs/CI-CD.md`](docs/CI-CD.md) — release pipeline and verification rules
- [`PRIVACY.md`](PRIVACY.md) — local-first privacy commitment
- [`TRADEMARK.md`](TRADEMARK.md) — independent compatibility statement for Zotero and Obsidian
- [`CHANGELOG.md`](CHANGELOG.md) — version history (`v0.1.0` Alpha → `v0.2.2` Beta)

</details>

## Status and roadmap

ScribeTrace is **pre-1.0 (Beta Testing — `v0.2.2`)**:

- **Now (`v0.2.2` Beta):** Local-first Desktop app (macOS, Windows, Linux) + interactive **Paper Studio** (full-screen **Full Reader** mode, clickable section outline TOC, full arXiv HTML / Europe PMC XML / Flate PDF text extraction, native multi-page `blob:` PDF viewer, native text highlights, Bézier freehand ink, dual-layer `.scribetrace/` studio + milestone JSONL storage, Archival Light / Parchment Sepia / Dark Ink themes, dynamic tiling) + **Free Browser Web Studio** (`github.io/scribetrace/app/` backed by `localStorage` & IndexedDB with optional Zero-PII engagement middleware in `tools/oa-proxy/`) + Zotero 7 bridge + Obsidian export + `scribetrace-cli`. The `.scribetrace/` file format remains **unstable v0** until refined through beta feedback.
- **Planned (Architecture only):** Multi-user server-synced Web edition (`PostgreSQL`, server-enforced tenancy, encrypted Cloud Sync) documented in [`docs/WEB-ARCHITECTURE.md`](docs/WEB-ARCHITECTURE.md). No cloud account or user database exists today.
- **No open-core pledge:** Every core feature of the desktop application remains Apache-2.0 open source.

## Contributing

Contributions are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md), [`COMMIT-PROTOCOL.md`](COMMIT-PROTOCOL.md) (DCO `git commit -s` is required), and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) before opening a pull request.

## Security

Please report security issues privately using the contacts in [`SECURITY.md`](SECURITY.md) rather than opening a public issue.

## License

Licensed under [Apache-2.0](LICENSE) · See [`NOTICE`](NOTICE) and [`TRADEMARK.md`](TRADEMARK.md).
