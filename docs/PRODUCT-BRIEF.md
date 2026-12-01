# ScribeTrace: Product Brief & Business Strategy (`v0.2.0`)

**Date:** 2026-12-01 · **Version Target:** `v0.2.0` (Beta — Paper-First Reading & Annotation Trace Studio)  
**Framework:** ECC `product-lens` + Value Proposition Canvas · **License:** Apache-2.0 (100% of Local Desktop, Web Sandbox, CLI, and Open Format)  
**Related:** [BUSINESS.md](BUSINESS.md) · [REQUIREMENTS.md](REQUIREMENTS.md) · [SYSTEM-DESIGN.md](SYSTEM-DESIGN.md) · [DESIGN.md](../DESIGN.md) · [BRAND.md](BRAND.md)

---

## 1. Product Diagnostic (YC-Style Truth Check)

### 1.1 Who Is This Specifically For?
1. **P1 — Graduate Researchers, PhDs, and Postdocs (DOI/PDF-first):** Read dozens of papers across weeks (`First skim` → `Methods audit` → `Paper draft / Rebuttal`). They open arXiv/DOI links daily and want highlights, margin notes, and hand-drawn marks saved directly in plain files they own rather than trapped inside browser tabs or proprietary PDF clouds.
2. **P2 — Zotero 7 + Obsidian Power Users:** Already maintain structured reference libraries in Zotero and synthesis notes in Obsidian, yet lose the temporal history of deleted or revised highlights and struggle with fragile templating plugins.
3. **P3 — Confidential Peer Reviewers & NDA Engineers:** Review unpublished manuscripts that must never touch cloud servers, telemetry pipelines, or mutate source PDFs—requiring workspace isolation and a concrete local purge (`Forget`).
4. **P4 — Research Software Engineers:** Audit and pipe reading logs through scripts, Git, and CI using `scribetrace-cli`.

### 1.2 Quantified Pain & What Failed in `v0.1.0`
- **Market Pain:** Existing PDF readers (Firefox/Chrome native PDF viewers, Preview, Adobe) discard marks or bake them opaquely into PDF binaries; Zotero 7 stores only the *latest* annotation state in SQLite without diff history ([Zotero KB](https://www.zotero.org/support/kb/annotations_in_database)).
- **Self-Audit Failure in `v0.1.0` (User Feedback):**
  1. **Blind Gate on Launch:** `v0.1.0` forced users into a 3-step Zotero local-API setup wizard before they could even read or highlight one paper—acting like an enterprise connector instead of a scholarly reading companion.
  2. **Passive Link Friction:** Clicking a DOI opened a slow HTML landing page instead of resolving directly to the open-access `.pdf`, and no in-app reading/highlighting/freehand ink loop persisted locally on desktop.
  3. **Visual & Navigation Debt:** Default generic `#1d4ed8` buttons (`4` competing blue actions on one screen), inconsistent Back buttons, fixed non-tiling layout assumptions, and an unclear action hierarchy confused first-time users.

### 1.3 `v0.2.0` Product Shift — The 10-Star Local-First Companion
- **Unfrozen Capability:** Unfreeze the **Paper-First Interactive Reading & Annotation Workbench** in both Desktop and Web Sandbox modes.
- **Day-0 Promise:** Paste a DOI/arXiv link or open a local `.pdf` on the very first screen → highlight any phrase cleanly (`Selection` popover), draw smooth freehand ink annotations, jot margin notes → auto-saved into `.scribetrace/` files you own → snapshot named **Milestones** and compare revisions over time, while keeping Zotero 7 & Obsidian as effortless one-click companions.

### 1.4 Explicit Anti-Goals (`v0.2.0`)
- No full reference manager replacement (BibTeX sorting, PDF deduplication, Word citation plugins stay in Zotero).
- No paywall bypassing or copyright scraping (OA resolution strictly uses public metadata APIs: arXiv, OpenAlex OA locations, Unpaywall).
- No mandatory cloud account, telemetry, background filesystem watcher, or open-core paywall on local features.

---

## 2. Business Model & Pre-1.0 Release Governance

### 2.1 Monetization & Sustainability (No Open-Core Pledge)
- **Open-Source Core (Apache-2.0 Forever):** 100% of ScribeTrace Desktop, CLI (`scribetrace-cli`), client-side Web Sandbox (`scribetrace-wasm`), `.scribetrace/` JSONL spec, interactive PDF/text annotation studio, local storage, Obsidian export, and Forget controls remain free under Apache-2.0.
- **Phase 2+ Commercial Cloud Layer (Separate Repository, Planned):**
  - *Managed E2EE Sync & Cloud PDF Vault* (`$4–$5/mo`, 50% academic discount) backed by multi-tenant PostgreSQL (`docs/WEB-ARCHITECTURE.md`).
  - *Lab / Group Plans* (`~$300–$450/yr`) for shared milestone links and reading rooms.
  - Zero feature downgrade to offline/local users.

### 2.2 Pre-1.0 Release Progression (`v0.1.0` → `v0.2.0` → `v1.0.0`)
- **`v0.1.0` (Alpha):** Initial cross-platform baseline proving Zotero bridge, per-device JSONL merge, CLI, and release packaging.
- **`v0.2.0` (Beta — Current Milestone):** Paper-first Day-0 Onboarding, Direct DOI-to-PDF resolution, smooth drag-select highlights + freehand Bézier ink persisted in `.scribetrace/`, 3 curated reading themes (`Light`, `Parchment Sepia`, `Dark Ink`), full Tiling Window layout, unified right-panel 4-tab studio (`Highlights`, `Markdown & Quotes`, `Timeline & Diff`, `Actions & Zotero`), and anti-slop visual system.
- **`v1.0.0` (Future GA):** After stabilization of `v0` storage format, field diary validation (`docs/VALUE-PROPOSITION-AND-IA.md` §5), and formal trademark clearance (`TRADEMARK.md`).

---

## 3. Time-to-Value & Success Targets (`v0.2.0`)

| Metric | `v0.1.0` Baseline | `v0.2.0` Target | Measurement Method |
| --- | --- | --- | --- |
| **Day-0 Time to First Highlight** | Blocked unless Zotero 7 configured | **≤ 30 seconds** (via DOI paste, Sample Paper, or local PDF) | Manual & E2E timing |
| **DOI-to-PDF Direct Resolution** | Opened landing HTML URL | Direct `.pdf` open for arXiv & OpenAlex OA DOIs | Unit + integration test |
| **Annotation Auto-Save Persistence** | Ephemeral UI mock in web; read-only Zotero in desktop | Persisted to `.scribetrace/studio/` + JSONL milestones | Rust + UI roundtrip tests |
| **Tiling Window Floor** | Fixed min layout issues | Usable down to **420 × 500 px** compact tile | Responsive visual check |
| **Zero Dependency Bloat** | 9 Rust crates, 6 JS pkgs | Strictly **≤ 15 Rust crates, ≤ 6 JS pkgs** | `./tools/check-gates.sh` |
