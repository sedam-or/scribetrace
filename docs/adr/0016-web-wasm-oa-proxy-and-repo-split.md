# ADR 0016: Dual-Track Web WASM, Serverless OA Proxy, Opt-In E2EE Sync & Repository Split

- **Status:** Proposed / Accepted for v2.0 planning (2026-11-25)
- **Deciders:** Owner & Architecture review

## Context
ScribeTrace needs:
1. A zero-install **Web Sandbox Viewer** where researchers can drop a PDF or paste a paper URL/DOI/arXiv link and immediately view the PDF, highlight, snapshot figures, and inspect milestone history.
2. A sustainable monetization path (**Managed E2EE Sync, Cloud PDF Vault, Lab Collaboration**) without paywalling the Apache-2.0 local desktop core.
3. Clear code boundaries so existing `src-core` (Rust) and `src/` (React UI) are reused with minimal duplication, and open-source vs proprietary cloud code are cleanly separated.

## Decision

### 1. Code Reuse via `src-core` Feature Gating + WASM + Shared `Rpc` UI
- `scribetrace-core::domain` and `scribetrace-core::application` remain pure Rust with zero OS/filesystem/network dependencies.
- Native Desktop adapters (`std::fs`, `ureq` Zotero HTTP client) move behind Cargo feature `native-adapters` (enabled by `src-tauri` and `src-cli`).
- A thin `src-wasm` crate compiles `src-core` to `wasm32-unknown-unknown` via `wasm-bindgen`, exposing domain/application use cases to the browser.
- The React frontend (`src/`) already depends on an injected `Rpc` interface (`src/rpc/rpc.ts`). Desktop provides `TauriRpc`; Web provides `WebWasmRpc` backed by `src-wasm`, OPFS/IndexedDB, and `PDF.js`.

### 2. Serverless OA Proxy for Web Link-to-PDF Resolution
- Pasting a URL/DOI/arXiv link in the Web Sandbox resolves bibliographic metadata and legal Open-Access PDF locations using **OpenAlex**, **Unpaywall**, and **arXiv API**.
- Because publisher/repository PDF servers often block browser `fetch()` via CORS, a lightweight **Serverless OA Proxy** (edge function) fetches the PDF same-origin for `PDF.js`.
- **Strict Security & Legal Rules:**
  - Never bypass paywalls or send institutional cookies/auth.
  - Enforce an allowlist of verified OA PDF origins/redirects (resolved via OpenAlex/Unpaywall/arXiv) + block private IP ranges (anti-SSRF: `127.0.0.0/8`, `10.0.0.0/8`, `169.254.0.0/16`, `::1`).
  - Enforce strict response size caps (e.g., max 50–100 MB) and `Content-Type: application/pdf` verification.
  - Closed-access papers gracefully fall back to metadata + abstract + manual local PDF drop.

### 3. Opt-In E2EE Cloud Sync Port (Phase 2)
- `src-core::application::ports` adds an optional `SyncPort` trait for pushing/pulling encrypted `.scribetrace/` event chunks.
- Desktop remains **100% offline/loopback-only by default** (zero network calls unless the user explicitly enables E2EE Sync).

### 4. Repository & GitHub Visibility Strategy
To protect Apache-2.0 community trust while securing commercial cloud operations:
- **Public Open-Source Monorepo (`github.com/sedam-or/scribetrace`, Apache-2.0):**
  - `src-core/`, `src-tauri/`, `src-cli/`, `src-wasm/`, `src/` (Shared Desktop & Web Sandbox UI)
  - `spec/` (Open JSONL format & test vectors)
  - `tools/oa-proxy/` (Serverless OA Proxy edge function — public & auditable for trust)
  - `docs/` & `tests/`
- **Private Commercial Repository (e.g., `scribetrace-cloud`, Proprietary):**
  - Cloud Sync Backend Server (E2EE blob & chunk relay API)
  - Auth, Billing / Stripe / Academic Discount Verification
  - Hosted AI Synthesis Orchestrator & Lab/Team Admin Dashboard
  - Infrastructure-as-Code (Terraform/Cloudflare/S3 bucket policies, secrets)
  - *(Optional Phase 2)* Browser Extension wrapper if tied to hosted cloud auth, or keep Clipper Apache-2.0 if it supports local desktop too.
