# ADR 0017: Hardened Web Architecture with PostgreSQL (RLS) & Separate Security Boundary

- **Status:** Accepted (2026-11-27)
- **Deciders:** Owner & Architecture review
- **Supersedes (for Web Persistence):** Ephemeral/localStorage-only web persistence assumptions in earlier drafts

## Context
The Desktop application is a single-user local-first binary communicating only with local Zotero (`127.0.0.1`) and local `.scribetrace/` files. Deploying a public Web version introduces fundamentally different CWE/CVE classes (XSS/CWE-79, SQLi/CWE-89, CSRF/CWE-352, IDOR/CWE-639, SSRF/CWE-918, Unrestricted File Upload & PDF parser exploits/CWE-434, DoS/CWE-770). Furthermore, browser `localStorage` is unsuitable for durable cross-session/cross-device research data and is unsafe for authentication tokens.

## Decision
1. **Strict Separation of Security Boundaries:** Desktop (`scribetrace-core` + `src-tauri`) remains 100% zero-database, zero-server, and zero-TLS. The Web Application uses a dedicated backend (`Axum` + `SQLx` + `PostgreSQL 16+` + `S3/R2`) that imports only `scribetrace-core::domain` (`default-features = false`) for identical merge/diff/purge semantics.
2. **PostgreSQL with Mandatory Row-Level Security (RLS):** Every multi-tenant table (`workspaces`, `papers`, `pdf_objects`, `history_events`, `paper_notes`) enforces RLS at the database engine level (`app.current_user_id`), eliminating cross-tenant IDOR (CWE-639). `history_events` mirrors `.scribetrace/` JSONL 1:1 for lossless export/sync.
3. **Isolated Sandbox Origin for PDFs:** Uploaded or OA-fetched PDFs are verified for `%PDF-` magic bytes and size (<= 50 MB), stored encrypted in S3/R2, and served strictly from a separate cookie-less sandbox origin (`files.scribetrace-sandbox.app`) to neutralize PDF/SVG XSS (CWE-79 / CWE-434).
4. **Session & CSRF Hardening:** Authentication uses server-side revocable opaque session cookies (`HttpOnly; Secure; SameSite=Lax`, hashed in PostgreSQL), strict `Origin`/`Sec-Fetch-Site` verification, and zero tokens in `localStorage`.
5. **Egress-Isolated OA Fetcher:** Open-Access PDF fetching enforces post-DNS private CIDR blocking (anti-DNS-rebinding SSRF, CWE-918), OA host allowlisting, and redirect refusal.
