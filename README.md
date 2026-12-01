<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="design/brand/banner-dark.svg">
  <img src="design/brand/banner-light.svg" alt="ScribeTrace — Remember how your reading changed." width="100%">
</picture>

[![CI](https://github.com/sedam-or/scribetrace/actions/workflows/ci.yml/badge.svg)](https://github.com/sedam-or/scribetrace/actions/workflows/ci.yml)
[![Pages](https://github.com/sedam-or/scribetrace/actions/workflows/deploy-web.yml/badge.svg)](https://sedam-or.github.io/scribetrace/)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-b44318.svg)](LICENSE)
[![Release: v0.1.0 Alpha](https://img.shields.io/badge/release-v0.1.0%20alpha-orange.svg)](https://github.com/sedam-or/scribetrace/releases)
[![Rust](https://img.shields.io/badge/Rust-workspace-1f1b16.svg)](Cargo.toml)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-1f1b16.svg)](src-tauri/Cargo.toml)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-15803d.svg)](CONTRIBUTING.md)

**A local-first reading history companion you actually own.**
You read a paper in stages; readers only keep today. ScribeTrace works beside
Zotero 7 and Obsidian, storing every revision of your marks and notes in open
`.scribetrace/` files you own.

`ZOTERO 7 → IMPORT → MILESTONE → DIFF → FORGET → OBSIDIAN`

[Website & Docs](https://sedam-or.github.io/scribetrace/) · [Releases (v0.1.0 Alpha)](https://github.com/sedam-or/scribetrace/releases) · [Format Spec](spec/FORMAT.md) · [Changelog](CHANGELOG.md)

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
| Capture | One-click import and refresh from Zotero 7 local API (`127.0.0.1:23119`), or bundled Sample Project |
| History | Named milestones, arbitrary two-cut diffs (`added` / `edited` / `removed`), Markdown diff copy |
| Citations | Instant copy presets for Obsidian Callout, Pandoc (`[@key, p. X]`), and Plain format |
| Notes & Export | Per-paper Markdown notes and non-destructive one-way export to an Obsidian `ScribeTrace/` folder |
| Workspaces | Isolated `.scribetrace/` project folders with OS-dialog-verified switching (`SEC-18`) |
| Erase (`Forget`) | Local log removal with explicit confirmation and cross-device deterministic purge tombstone |
| CLI | Read-only `scribetrace-cli check` and `scribetrace-cli export` backed by the same Rust core |

## Quick start

### Desktop Alpha (`v0.1.0`)

1. Download the `v0.1.0` alpha pre-release for **macOS** (`.dmg`), **Windows**
   (`.msi` / `.exe`), or **Linux** (`.deb` / `.AppImage`) from
   [GitHub Releases](https://github.com/sedam-or/scribetrace/releases) and verify
   against the published `SHA256SUMS` file.
2. Open **Zotero 7** → **Settings → Advanced** and tick *"Allow other applications on this computer to communicate with Zotero"*.
3. Open ScribeTrace, pick a project folder (or click **Try with Sample Project**), press **Connect**, and import your first marks.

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

- **97 Rust workspace tests** across `scribetrace-core`, `scribetrace-shell`, `scribetrace-cli`, `scribetrace-wasm`, and spec test vectors
- **48 frontend unit tests** + **4 boundary linter tests** verifying copy hygiene, quote presets, setup transitions, and RPC isolation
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

- [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md) — staged requirements (`R-01`–`R-43`)
- [`docs/DECISION-LOG.md`](docs/DECISION-LOG.md) — architectural and product decisions
- [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) — developer environment setup
- [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md) — Linux-first manual user guide
- [`docs/BUSINESS.md`](docs/BUSINESS.md) & [`docs/GO-TO-MARKET.md`](docs/GO-TO-MARKET.md) — positioning, pledges, and market strategy
- [`docs/CI-CD.md`](docs/CI-CD.md) — release pipeline and verification rules
- [`PRIVACY.md`](PRIVACY.md) — local-first privacy commitment
- [`TRADEMARK.md`](TRADEMARK.md) — independent compatibility statement for Zotero and Obsidian
- [`CHANGELOG.md`](CHANGELOG.md) — version history (`v0.1.0` Alpha onward)

</details>

## Status and roadmap

ScribeTrace is **pre-1.0 (Alpha Testing — `v0.1.0`)**:

- **Now (`v0.1.0` Alpha):** Local-first Desktop app (macOS, Windows, Linux) + `scribetrace-cli` for Zotero 7 milestone capture, diffs, multi-workspace isolation, forget controls, and one-way Obsidian export. The `.scribetrace/` file format is marked **unstable v0** until refined through alpha feedback.
- **Planned (Architecture only):** A database-backed Web edition (`PostgreSQL`, server-enforced tenancy, SSRF-hardened OpenAlex/arXiv proxy, encrypted Cloud Sync) documented in [`docs/WEB-ARCHITECTURE.md`](docs/WEB-ARCHITECTURE.md). No cloud server or web storage account exists today.
- **No open-core pledge:** Every core feature of the desktop application remains Apache-2.0 open source.

## Contributing

Contributions are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md), [`COMMIT-PROTOCOL.md`](COMMIT-PROTOCOL.md) (DCO `git commit -s` is required), and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) before opening a pull request.

## Security

Please report security issues privately using the contacts in [`SECURITY.md`](SECURITY.md) rather than opening a public issue.

## License

Licensed under [Apache-2.0](LICENSE) · See [`NOTICE`](NOTICE) and [`TRADEMARK.md`](TRADEMARK.md).
