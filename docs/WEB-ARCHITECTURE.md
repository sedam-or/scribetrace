# ScribeTrace Web Application: Hardened Architecture, Database Design & CWE/CVE Security Model

**Date:** 2026-11-27  
**Status:** Architectural Blueprint (Web Track v2.0 — Separate Security Boundary from Desktop)  
**Related:** [ARCHITECTURE](ARCHITECTURE.md) · [ADR 0016](adr/0016-web-wasm-oa-proxy-and-repo-split.md) · [ADR 0017](adr/0017-hardened-web-architecture-and-database.md) · [SECURITY-REQUIREMENTS](SECURITY-REQUIREMENTS.md)

---

## 1. Mengapa Arsitektur Web HARUS Dipisahkan dari Desktop

Aplikasi **Desktop (Tauri + `scribetrace-core`)** dan aplikasi **Web (Multi-Tenant + Database)** memiliki **threat model dan profil CWE/CVE yang berbeda secara fundamental**:

| Dimensi | Desktop App (Local-First) | Web App (Database + Cloud) |
| :--- | :--- | :--- |
| **Trust Boundary** | Single-user, OS filesystem lokal, loopback `127.0.0.1` saja | Multi-tenant di internet publik, klien tidak dipercaya (*untrusted clients*) |
| **Penyimpanan** | File `.scribetrace/*.jsonl` & `notes/*.md` di disk | **PostgreSQL 16+ (dengan RLS)** + **Object Storage (S3/R2)** |
| **Autentikasi** | Tidak ada akun, tidak ada sesi | Passkey / OAuth2 PKCE + server-side revocable `HttpOnly` cookie session |
| **Serangan Dominan** | Path traversal (`SEC-18`), hostile Zotero text (`R-20`), symlink/clone corruption | **XSS (CWE-79), SQLi (CWE-89), CSRF (CWE-352), IDOR (CWE-639), SSRF (CWE-918), Unrestricted File Upload / PDF Parser CVEs (CWE-434), Rate/DoS (CWE-770)** |
| **Penyimpanan Browser** | N/A | **DILARANG** menyimpan token sesi atau data permanen kritis di `localStorage` |

**Prinsip Kunci:** Desktop tetap 100% tanpa database, tanpa server, dan tanpa TLS di `scribetrace-core`. Backend Web dibangun sebagai service terpisah (Rust **Axum** + **SQLx** + **PostgreSQL**) yang **mengimpor `scribetrace-core::domain` (`default-features = false`)** agar logika *merge*, *purge*, dan *milestone diff* 100% identik tanpa duplikasi.

---

## 2. System Context & Trust Boundaries

```mermaid
flowchart TB
  user([User Browser]) --> web["Web SPA\napp.scribetrace.app\n(Strict CSP, HttpOnly Session)"]
  user --> sandbox["Isolated PDF Sandbox Origin\nfiles.scribetrace-sandbox.app\n(PDF.js Worker, Zero Cookie Access)"]

  web -- "HTTPS + Origin/CSRF check" --> api["Rust Web API (Axum + SQLx)\nImports scribetrace-core::domain"]
  api --> rl["Redis / Rate Limiter\n(Per-IP & Per-User Quota)"]
  api -- "Parameterized SQL + RLS" --> pg[("PostgreSQL 16+\nMandatory Row-Level Security")]
  api -- "Presigned PUT/GET (Short TTL)" --> s3[("Encrypted Object Storage\nS3 / Cloudflare R2\nContent-Addressed SHA-256")]
  api -- "Internal RPC" --> oa["Egress-Isolated OA Fetcher\n(Post-DNS CIDR Block + OA Allowlist)"]
  oa -- "HTTPS GET Only (No Redirects)" --> oaNet["Verified Open-Access Repositories\n(arXiv, PMC, OpenAlex)"]
  sandbox -- "Presigned GET Only" --> s3
```

---

## 3. Database Schema Design (PostgreSQL 16+ dengan Row-Level Security)

Skema database dirancang agar **1:1 kompatibel (*lossless*) dengan format terbuka `.scribetrace/` JSONL**, sehingga pengguna selalu bisa mengekspor seluruh datanya ke Desktop atau melakukan sinkronisasi dua arah di Phase 2.

```sql
-- 1. Users & Auth (Zero plaintext passwords; Argon2id or Passkey/OAuth2)
CREATE TABLE users (
    id              UUID PRIMARY KEY,
    email_hash      BYTEA UNIQUE NOT NULL,
    display_name    TEXT NOT NULL DEFAULT 'Me',
    plan_tier       TEXT NOT NULL DEFAULT 'free' CHECK (plan_tier IN ('free', 'pro', 'lab')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Server-side revocable sessions (mitigates CWE-384 & JWT revocation gaps)
CREATE TABLE sessions (
    id_hash         BYTEA PRIMARY KEY,       -- SHA-256 of opaque random 256-bit cookie token
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at      TIMESTAMPTZ NOT NULL,
    revoked_at      TIMESTAMPTZ,
    user_agent_hash BYTEA,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Workspaces (Multi-workspace isolation: Thesis / NDA / Side Research)
CREATE TABLE workspaces (
    id              UUID PRIMARY KEY,
    owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name            TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
    is_e2ee         BOOLEAN NOT NULL DEFAULT false,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. PDF Objects (Content-addressed deduplication per tenant + magic-byte verified)
CREATE TABLE pdf_objects (
    id              UUID PRIMARY KEY,
    owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sha256_hex      CHAR(64) NOT NULL,
    byte_size       BIGINT NOT NULL CHECK (byte_size > 0 AND byte_size <= 52428800), -- <= 50 MB
    s3_key          TEXT NOT NULL UNIQUE,
    source_kind     TEXT NOT NULL CHECK (source_kind IN ('upload', 'oa_proxy')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (owner_id, sha256_hex)
);

-- 4. Papers inside a Workspace
CREATE TABLE papers (
    id              UUID PRIMARY KEY,
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    paper_key       TEXT NOT NULL,           -- e.g. z_6WG6QNHB or h_<sha256_prefix>
    title           TEXT NOT NULL,
    authors         TEXT,
    pub_year        TEXT,
    doi             TEXT,
    pdf_object_id   UUID REFERENCES pdf_objects(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, paper_key)
);

-- 5. Append-Only History Events (1:1 mirror of .scribetrace/papers/<paper>/<device>.jsonl)
CREATE TABLE history_events (
    id              BIGSERIAL PRIMARY KEY,
    workspace_id    UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    paper_id        UUID NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
    event_id        TEXT NOT NULL,
    device_id       TEXT NOT NULL,
    seq             BIGINT NOT NULL CHECK (seq > 0),
    event_type      TEXT NOT NULL,           -- mark_import | milestone | milestone_rename | purge | paper_metadata
    ts              TIMESTAMPTZ NOT NULL,
    payload         JSONB NOT NULL,          -- validated by scribetrace-core::domain before insert
    UNIQUE (paper_id, device_id, seq),
    UNIQUE (paper_id, event_id)
);

-- 6. Plain Markdown Notes (versioned)
CREATE TABLE paper_notes (
    paper_id        UUID PRIMARY KEY REFERENCES papers(id) ON DELETE CASCADE,
    owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content_md      TEXT NOT NULL CHECK (octet_length(content_md) <= 1048576), -- <= 1 MB
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Mandatory Row-Level Security (RLS) on every tenant table (Mitigates CWE-639 / CWE-284)
ALTER TABLE workspaces     ENABLE ROW LEVEL SECURITY;
ALTER TABLE pdf_objects    ENABLE ROW LEVEL SECURITY;
ALTER TABLE papers         ENABLE ROW LEVEL SECURITY;
ALTER TABLE history_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE paper_notes    ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation_workspaces ON workspaces
    USING (owner_id = current_setting('app.current_user_id', true)::uuid);
CREATE POLICY tenant_isolation_pdfs ON pdf_objects
    USING (owner_id = current_setting('app.current_user_id', true)::uuid);
CREATE POLICY tenant_isolation_papers ON papers
    USING (owner_id = current_setting('app.current_user_id', true)::uuid);
CREATE POLICY tenant_isolation_events ON history_events
    USING (owner_id = current_setting('app.current_user_id', true)::uuid);
CREATE POLICY tenant_isolation_notes ON paper_notes
    USING (owner_id = current_setting('app.current_user_id', true)::uuid);
```

> **Forget History (`R-16`) di Web:** Operasi *Forget* pada paper di Web melakukan `DELETE FROM history_events WHERE paper_id = $1`, menghapus `paper_notes`, lalu menyisipkan event `purge` baru dalam 1 transaksi atomik PostgreSQL, dan menandai `pdf_objects` untuk dihapus dari S3/R2 jika tidak lagi direferensikan.

---

## 4. Web-Specific CWE / CVE Threat & Mitigation Matrix

| CWE / Kelas Risiko | Skenario Serangan di Web | Mitigasi Arsitektural Wajib |
| :--- | :--- | :--- |
| **CWE-79 (Stored / DOM XSS)** | PDF/Zotero berisi payload HTML/JS atau SVG berbahaya; pencurian token di `localStorage`. | 1. Render semua teks mark/note sebagai *inert text* (React escaping, `lint-ui-boundaries` melarang `dangerouslySetInnerHTML`).<br>2. Strict CSP (`script-src 'self'; object-src 'none'` di origin utama).<br>3. **Nol token di `localStorage`** — sesi hanya di cookie `HttpOnly; Secure; SameSite=Lax`. |
| **CWE-434 (Unrestricted File Upload) & PDF.js CVEs** | Pengguna mengunggah file PDF/polyglot berbahaya yang memicu XSS atau exploit parser PDF di browser. | 1. Validasi server-side **magic bytes `%PDF-`** + batas keras **50 MB**.<br>2. Sajikan PDF HANYA dari **origin sandbox terpisah** (`files.scribetrace-sandbox.app`) yang **tidak punya akses cookie sesi** origin utama.<br>3. Render di `PDF.js` dalam isolated Web Worker dengan JS-execution PDF dinonaktifkan (`isEvalSupported: false`). |
| **CWE-89 (SQL Injection)** | Input DOI, judul paper, atau filter pencarian dimanipulasi untuk menyuntikkan SQL. | 100% *compile-time checked parameterized queries* menggunakan Rust **`sqlx`**; nol string concatenation SQL. |
| **CWE-639 / CWE-284 (IDOR & Broken Access Control)** | Penyerang menebak UUID `paper_id` / `workspace_id` milik peneliti lain. | 1. UUIDv4/v7 acak untuk seluruh ID.<br>2. **PostgreSQL Row-Level Security (RLS)** aktif di level engine DB pada setiap transaksi (`SET LOCAL app.current_user_id = ...`), sehingga bug di handler API pun tidak bisa membaca data tenant lain. |
| **CWE-352 (CSRF)** | Situs pihak ketiga memicu `POST /api/papers/{id}/forget` menggunakan cookie korban. | 1. Cookie `SameSite=Lax` + `Secure` + `HttpOnly`.<br>2. Middleware wajib memverifikasi header `Origin` & `Sec-Fetch-Site: same-origin` pada semua metode mutasi (`POST/PUT/PATCH/DELETE`), plus CSRF token untuk aksi destruktif. |
| **CWE-918 (SSRF & DNS Rebinding)** | Penyerang mengirim link OA yang mengarah ke `169.254.169.254` (metadata cloud) atau domain yang me-resolve ke IP privat (`10.0.0.0/8`). | 1. OA Fetcher berjalan di **egress-isolated worker/VPC** tanpa akses ke internal metadata/DB.<br>2. Allowlist ketat domain OA resmi + **resolusi DNS terlebih dahulu lalu validasi IP hasil resolusi** menolak seluruh CIDR privat/loopback/link-local (`127/8`, `10/8`, `172.16/12`, `192.168/16`, `169.254/16`, `::1`, `fc00::/7`).<br>3. `redirect: manual` (tolak redirect ke host non-allowlist). |
| **CWE-287 / CWE-384 (Auth & Session Fixation)** | Sesi dicuri atau dipakai ulang setelah logout. | Opaque 256-bit random session token (hanya hash SHA-256 disimpan di DB), rotasi session ID saat login, *hard expiry* + *revocation* instan di DB. |
| **CWE-770 (DoS / Resource Exhaustion)** | Banjir upload PDF 50 MB atau ribuan permintaan diff / OpenAlex proxy. | Rate-limiting bertingkat di Redis (per IP & per akun), kuota storage per tier (`Free` vs `Pro`), batas timeout upstream 10s, dan batas ukuran baris 1 MB (`MAX_LINE_BYTES`). |

---

## 5. Pemisahan Repositori & Rencana Implementasi Web DB

1. **Repo Publik (`sedam-or/scribetrace`, Apache-2.0):**
   - Desktop App (`src-core`, `src-tauri`, `src-cli`), `src-wasm`, UI (`src/`), Official Website (`website/`), dan Serverless OA Proxy (`tools/oa-proxy/`).
   - Web Sandbox client-side tetap bisa dipakai **tanpa login** sebagai mode evaluasi cepat (*ephemeral* dengan export/import `.scribetrace.jsonl`).
2. **Web Backend Service (`scribetrace-web-api`, terpisah untuk produksi/cloud):**
   - Rust **Axum** + **SQLx** + migrasi PostgreSQL (RLS) + S3/R2 presigned upload + origin sandbox PDF terpisah.
   - Menggunakan crate `scribetrace-core` (`default-features = false`) sebagai dependency untuk validasi event, merge, purge, dan milestone diff.
