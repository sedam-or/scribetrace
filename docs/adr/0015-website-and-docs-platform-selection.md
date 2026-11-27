# ADR 0015: Selection of Astro Starlight for Website & Documentation Platform

**Status:** Accepted  
**Date:** 2026-11-06  
**Deciders:** DevOps Engineer, Product Manager, Lead Architect  
**Related Documents:** [WEBSITE-PLAN.md](../website/WEBSITE-PLAN.md), [ARCHITECTURE.md](../ARCHITECTURE.md), [SECURITY-REQUIREMENTS.md](../SECURITY-REQUIREMENTS.md) (SEC-30, SEC-31, SEC-32)

## Context
ScribeTrace requires an official web and technical documentation platform hosted on the maintainer's VPS (`https://scribetrace.app`). The web platform must serve two distinct user personas:
1. Academic researchers evaluating the app, seeking a lightweight landing page, download CTA, feature breakdown, and competitive comparisons against Zotero and Obsidian.
2. Developers, power users, and contributors requiring in-depth, versioned technical documentation (Diátaxis structure, JSONL specification, W3C Web Annotation composite selectors, keyboard shortcuts, and CLI reference) with robust offline-capable search and full bilingual parity in English (`en`) and Indonesian (`id`).

Crucially, the toolchain must mirror ScribeTrace's core architectural ethos: zero telemetry, minimal dependencies, open-source licensing, and sub-second performance without external cloud SaaS dependencies (e.g. Algolia DocSearch).

## Evaluated Options
- **A. Astro + Starlight:** Islands architecture (zero client-side JS baseline for text), built-in client-side WebAssembly search via Pagefind, native first-class bilingual routing (`/en/`, `/id/`), native Shiki syntax highlighting, and MIT license.
- **B. Docusaurus v3:** Mature React SPA documentation framework, but ships 150–300 KB client runtime hydration bundle and defaults to external Algolia cloud search.
- **C. VitePress:** Fast Vue 3 static generator, but requires heavier manual wiring for bilingual parity and search indexing.
- **D. MkDocs Material:** Python/Jinja2 static documentation system with excellent docs UX, but copyleft commercial licensing constraints (GPL-3.0 with Material Insiders paywall) and poor ergonomics for custom marketing landing pages.

## Decision: Option A (Astro Starlight)
We adopt **Astro with the Starlight documentation framework** as the unified static site generator for `scribetrace.app`, structured as an in-tree `website/` directory within the primary repository.

### Key Drivers
1. **Built-in Offline Multilingual Search via Pagefind:** Pagefind is a Rust-based, WebAssembly-compiled static search engine integrated into Starlight. It fragments search indexes into static 20–40 KB shards fetched on-demand, providing instant client-side search across English and Indonesian without transmitting user queries to any third-party SaaS.
2. **Zero-JavaScript Baseline:** Documentation and marketing content render as pure static HTML and CSS with 0 KB JavaScript sent to the client. Interactive UI elements (OS download detector island, version switcher, comparison matrices) hydrate isolated client islands on demand.
3. **Unified Docs & Marketing Surface:** Starlight operates as an Astro integration, allowing custom marketing routes (`/`, `/features`, `/compare`, `/download`) and Diátaxis documentation (`/docs/*`) to coexist within a single coherent project layout and token system.
4. **Permissive Open-Source Licensing:** Astro and Starlight are licensed under the MIT License, aligning with open-source redistribution requirements.
5. **Monorepo Directory Layout (`website/`):** Housing the site in `website/` ensures that file format specs, architecture documentation, and website copy are versioned and updated atomically within the same pull requests.

## Consequences
- **Positive:** Sub-second TTFB and page navigation; zero external SaaS search or analytics dependencies; strict bilingual EN/ID parity; lightweight CI build times (~3.5 s for 500 pages); zero client tracking.
- **Negative:** Starlight is newer than Docusaurus (released in 2023 vs 2018), requiring team familiarity with Astro's component and islands syntax.
- **Security & Hosting:** Static output deploys via atomic symlink rotation over restricted SSH to the maintainer's VPS, served by a hardened Caddy reverse proxy meeting SEC-31 (Mozilla Observatory A+) and RFC 9116 `security.txt` (SEC-32).
