# ScribeTrace: Business Requirements & Strategy (v2.0)

**Date:** 2026-11-25 · **Status:** updated strategic baseline (Hybrid Local-First + Dual-Track Desktop & Web) · **Replaces:** v1.1  
**Product name:** ScribeTrace (codename clickme) · **Folder:** `.scribetrace/` · **CLI:** `scribetrace-cli` (the app binary is `scribetrace`)  
Facts carry a URL and check date; anything not backed by a page we read is marked **unverified** (†).

## 1. Positioning
**One line:** *ScribeTrace remembers how your reading of a paper changed. It works beside Zotero and Obsidian—and directly in the browser—keeping everything in open files you own.*
**Position:** Zotero's thinking layer & synthesis bridge, history as the signature, open `.scribetrace/` files as the moat. It is a **companion, not a replacement**: no reference management lock-in, no mandatory cloud account for local/client-side features, no telemetry.
**Core pillars:** PDF + Markdown; milestone reading history is the signature; Desktop Companion (Zotero + Obsidian) + Web Sandbox Viewer (Upload PDF / OA Link); open annotation format (`.scribetrace/`); cross-platform (macOS, Windows, Linux) + browser; Apache-2.0 core.

## 2. Name and trademark caveat
Palimpsest was rejected because its bare name is taken on crates.io, npm, PyPI and as a GitHub account (checked 2026-11-05, [NAMING](NAMING.md) §1). **ScribeTrace** was chosen from three screened candidates (`GlossTrace` and `ChronoMargin` remain backups).

| Check (2026-11-05 & re-checked 2026-11-25) | Result |
|---|---|
| GitHub user/org `scribetrace`, crates.io, npm, PyPI, Homebrew, Flathub, winget, domains `.app` `.org` `.dev` | No exact `scribetrace` software package on crates.io/npm/PyPI at check time (note similar/adjacent names: `scribe`, `tracing-scribe`, `scubatrace`, `scripttrace`; mobile audio app **ScribeTrac** on Google Play; writing tracker **ScribeTrack**; Destiny 2 **Scribetrace Shell**) |
| **USPTO, EUIPO, WIPO trademark databases** | **Unchecked.** Must be searched manually before commercial Cloud launch or trademark filing. Consider keeping `GlossTrace` as fallback if legal counsel flags collision with `ScribeTrac`/`ScribeTrack`. |

## 3. Problem and who has it
A researcher who lives in Zotero, writes in Obsidian or plain Markdown and returns to a paper months later cannot answer *"how did my reading of this paper change?"* Zotero stores annotations in its database, not in the PDF ([Zotero KB](https://www.zotero.org/support/kb/annotations_in_database), checked 2026-11-05); its documentation says nothing about an edit history of marks.
- **P1, researcher / PhD / postdoc** (main user): wants instant Day-1 Zotero → Obsidian quote/export workflows, automatic milestone timelines of marks and notes, and files they own.
- **P2, peer reviewer:** confidential manuscripts; needs the **forget** control, strict offline/local mode, nothing modified in the original PDF.
- **P3, web-first reader / browser user:** wants to drop a PDF or paste an arXiv/DOI link in a browser to read, highlight, snapshot figures, and trace reading milestones with zero installation.
- **P4, power user / research software engineer:** wants an open, documented, scriptable `.scribetrace/` JSONL format and CLI.

## 4. Competition & Pricing Benchmarks (checked 2026-11-25)
| Tool | Licence | Free Core | Paid / Cloud Monetization |
|---|---|---|---|
| **ScribeTrace** | Apache-2.0 (core) + Proprietary Cloud (Phase 2) | Desktop Companion + CLI + Web Sandbox (WASM + OPFS + OA Proxy) | **Opt-in Managed E2EE Sync ($4–$5/mo, 50% academic)**, Cloud PDF Storage, Browser Clipper, Lab Collaboration (~$300–$450/yr) |
| **Obsidian** | Proprietary (free app) | Unlimited local Markdown vaults | Obsidian Sync ($4–$8/mo annual), Publish ($8/mo), Catalyst ($25), Commercial ($50/yr optional) |
| **Zotero** | AGPL-3.0 | Desktop app, Connector, Web Library, 300 MB storage | Zotero Storage (2 GB $20/yr, 6 GB $60/yr, Unlimited $120/yr), Lab ($450/yr up to 15 users) |
| **Joplin** | AGPL-3.0 | Desktop/mobile apps + WebDAV/Dropbox sync | Joplin Cloud (€2.40–€4.79/mo annual; Teams €6.69/user/mo; 50% edu discount) |
| **Readwise Reader** | Proprietary | 30-day trial only | Reader $7.99/mo or Full $9.99/mo annual (50% academic discount) |
| **Paperpile** | Proprietary | 30-day trial only | Regular $8.30/mo ($4.15 academic) / Expert $11.50/mo ($5.75 academic), annual |

## 5. Business Model & Open-Source Strategy (Hybrid Local-First)
- **Licence:** **Apache-2.0** for the entire local/client-side core (`src-core`, `src-tauri`, `src-cli`, `src/` Web Sandbox UI, `scribetrace-wasm`, Serverless OA Proxy, and `.scribetrace/` format spec). **Never paywall local features** (open-core paywalls fail under Apache-2.0 and break Zotero/Obsidian user expectations).
- **Commercial Layer (Private Repo, Phase 2+):** Monetize **convenience, infrastructure, and team collaboration**, never user lock-in:
  1. **Managed E2EE Sync & Cloud PDF Vault ($4–$5/mo, 50% academic discount):** Zero-config encrypted sync of `.scribetrace/` logs and PDFs across Desktop, Web, and Tablet/iPad.
  2. **Lab / Research Group Plans (~$300–$450/yr per lab):** Shared reading rooms, shareable milestone evolution links for PIs/students, consolidated grant invoicing.
  3. **Browser Clipper Sync & Hosted AI Synthesis (Phase 2+):** Campus/EZproxy PDF capture via browser extension and hosted cross-paper synthesis (BYOK stays free in core).
- **Grant & Sponsor Support:** Eligible for GitHub Sponsors, Open Collective, and public-interest grants (e.g., NLnet) for the Apache-2.0 open format and local core.

## 6. Roadmap (Staged Dual-Track)
| Stage | Content | Priority |
|---|---|---|
| **v1.0 Track A (Desktop)** | Cross-platform (macOS, Windows, Linux) Zotero 7 Companion: Sample Demo Mode, Recently Annotated filter, On-Focus Refresh prompt, customizable Quote templates, Obsidian export, Forget (`R-16`), `scribetrace-cli`. | Must |
| **v1.0 Track B (Web Sandbox)** | Free client-side Web App (`src/` + `src-core` WASM + OPFS + `PDF.js`): Drag-and-drop PDF (with PDF fingerprint matching), Paste DOI/arXiv/OA link via OpenAlex/Unpaywall + Serverless OA Proxy, Area/Figure Snapshot, Milestone Timeline & Diff, Markdown/Obsidian export. | Must |
| **Frozen / Deferred** | Standalone Desktop PDF Reader (Stage 2 in v1.1) — frozen; PDF reading stays in Zotero on desktop and in the shared `PDF.js` Web Sandbox. | Deferred |
| **Phase 2 (Monetization)** | Opt-in Managed E2EE Sync Adapter, Cloud PDF Storage, Browser Extension (campus/EZproxy PDF capture), Shareable Milestone Links, Lab Collaboration. | Should |
| **Later** | Citation-grounded AI synthesis (BYOK + Hosted), EPUB/HTML, iOS/iPadOS paid companion app (AnkiMobile pattern), W3C JSON-LD export. | Could |

## 7. Key Risks & Mitigations
| Risk | Ref | Mitigation |
|---|---|---|
| Cold-start & Day-1 churn ("no history on Day 1") | Product | Sample Demo Library on launch + instant Zotero→Obsidian bridge & Web PDF/OA link viewer as Day-1 hooks |
| Manual Refresh habit friction | Product | On-Focus quick check to Zotero (`127.0.0.1:23119`) with prompt banner (zero background daemon) |
| Zotero local API breaks or omits marks | ST-02 | Keep Web Sandbox independent of Zotero; maintain Zotero stand-in contract tests |
| CORS / Paywall blocking on Web link paste | Web | Serverless OA Proxy (strict OpenAlex/Unpaywall/arXiv OA allowlist + SSRF guard) + Metadata fallback for closed-access PDFs; Phase 2 Browser Extension |
| Brand collision (`ScribeTrac` / `ScribeTrack`) | ST-14 | Manual USPTO/EUIPO/WIPO search before commercial launch; retain `GlossTrace` as clean fallback |
| Scope split between Desktop & Web | Engineering | Share 100% of domain logic (`src-core` native & WASM) and React UI (`src/` behind `Rpc` interface) |
