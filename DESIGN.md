# ScribeTrace: Design System (`DESIGN.md` — `v0.2.0`)

**Visual World:** Editorial Scholar's Desk & Archival Paper  
**Mode:** Primarily **Operate** (Daily Paper Studio & Reading Workbench) paired with **Read** (Documentation & Longform Paper Typography)  
**Skills Applied:** `unslop` · `taste-skill` · `impeccable` · `ui-ux-pro-max` · ECC `design-system` & `frontend-design-direction`  
**Single Source of CSS Tokens:** [`design/tokens.css`](design/tokens.css) · [`design/brand/README.md`](design/brand/README.md)

---

## 1. Anti-Slop Floor & Visual Rules

Every screen in ScribeTrace `v0.2.0` MUST satisfy these hard craft rules:
1. **No Generic SaaS Blue or Neon AI Slop:** Banned `#1d4ed8` / indigo / cyan / purple gradients and glowing drop shadows. Warm editorial **Burnt Terracotta (`#B44318`)** serves as the single intentional brand accent.
2. **No Competing Primary CTAs:** At most **1** solid primary button (`--st-color-primary`) per viewport/panel header (`Open Paper` on Onboarding, `Save Milestone` in History tab, `Save` inside confirm state). Secondary workflows use soft-accent (`btn-accent`: subtle tinted fill + accent text/border) or restrained hairline borders (`btn-secondary`).
3. **Cards Never Contain Nested Cards:** Separate sections using crisp `1px solid var(--st-color-border-subtle)` dividers or tonal surface elevation rather than piling bordered card inside bordered card.
4. **Browser Surfaces Are Designed:** Selection highlight (`::selection`), caret color (`caret-color`), thin palette-matched scrollbars, tab/focus rings (`2px solid var(--st-color-focus-ring)`), and monospace tabular numerals match the active theme cleanly.
5. **High-Contrast Floating Popovers:** Popovers render inside the themed `.st-app` root with explicit inverted/high-contrast surface tokens (`#1f1b16` ink backing `#fdfbf7` text in Light/Sepia; `#efe9de` backing `#141311` in Dark) so text never fades into background tint.

---

## 2. Three Curated Editorial Color Palettes (`WCAG 2.2 AA/AAA`)

| Semantic Token | Archival Light (`light`) | Reading Parchment (`sepia`) | Dark Ink (`dark`) | Usage |
| --- | --- | --- | --- | --- |
| `--st-color-bg-canvas` | `#f4efe6` (Warm Linen) | `#e7dcc8` (Aged Vellum) | `#12110f` (Lampblack Ink) | App backdrop & reading frame canvas |
| `--st-color-bg-surface-solid` | `#fdfbf7` (Cream Paper) | `#f8f2e6` (Warm Parchment) | `#1f1d1a` (Warm Charcoal) | Primary reading paper & panel cards |
| `--st-color-bg-subtle` | `#ece5d8` | `#e2d5bd` | `#1b1916` | Segmented tracks, code wells, pills |
| `--st-color-text-primary` | `#1f1b16` (**15.4:1**) | `#292017` (**12.8:1**) | `#efe9de` (**14.2:1**) | Headings, paper body prose, primary labels |
| `--st-color-text-secondary` | `#524a40` (**7.6:1**) | `#5a4a39` (**6.9:1**) | `#b8b0a3` (**8.4:1**) | Descriptions, author metadata, subheaders |
| `--st-color-primary` | `#b44318` (**5.34:1** w/ `#fdfbf7`) | `#9a3412` (**6.8:1** w/ `#faf5eb`) | `#e06d44` (**6.4:1** w/ `#141311`) | Primary CTA, active indicators, brand seal |
| `--st-mark-added` | `#157347` | `#166534` | `#4cc38a` | `+ Added` diff state & Saved indicator |
| `--st-mark-edited` | `#a15207` | `#92400e` | `#fbbf24` | `~ Edited` diff & modified mark state |
| `--st-mark-removed` | `#b42318` | `#991b1b` | `#f87171` | `- Removed` diff & Forget destructive control |

### Annotation Highlight Swatches (Readable in All 3 Themes)
- **Yellow (`#fde047`):** `rgba(250, 204, 21, 0.42)` (Light) · `0.36` (Sepia) · `0.28` (Dark)
- **Green (`#34d399`):** `rgba(52, 211, 153, 0.34)` (Light) · `0.26` (Sepia) · `0.24` (Dark)
- **Red (`#f87171`):** `rgba(248, 113, 113, 0.34)` (Light) · `0.24` (Sepia) · `0.26` (Dark)

---

## 3. Typography & Spatial Scale

- **Reading Prose & Paper Titles (`--st-font-serif`):** `"Newsreader", "Charter", "Georgia", serif` — optimal measure `65ch–72ch`, comfortable reading line-height `1.72` on `16px–16.5px` paper body.
- **Application Chrome (`--st-font-sans`):** System UI sans (`-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif`) — crisp tight `12.5px–14px` control labels with `1.125–1.2` step ratios.
- **Data, DOIs & Timelines (`--st-font-mono`):** `ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, monospace` with `font-variant-numeric: tabular-nums`.
- **Spacing Rhythm (`4px` grid):** `4 / 8 / 12 / 16 / 20 / 24 / 32px`; tight `8px` spacing inside control groups, generous `20–24px` separation between content blocks.

---

## 4. Layout & Tiling Window Contracts

| Viewport / Window Width | Mode | Behavior |
| --- | --- | --- |
| **`>= 960px`** | **Full Desktop** | Header (`48–52px` translucent editorial bar) + Paper Reading Workbench + Draggable `240px–480px` 4-Tab Right Studio (`[role="separator"]` keyboard arrow + pointer resize) OR Library List + Paper Inspector. |
| **`760px – 959px`** | **Half-Tile** | Tagline hides automatically (`display: none`); workspace bar wraps gracefully without overflow; split pane scales proportionally (`240px–340px` margin studio). |
| **`420px – 759px`** | **Compact / Tiled** | Single-pane focus (`width: 100%`). Reading surface stays completely unobstructed; right Studio panel converts into a full-height slide-over drawer with explicit **`✕`** close + **`Panel (N)`** toggle; Library → Paper navigation adds an explicit **`← Papers / ← Pustaka`** back bar. |

---

## 5. Interactive State Matrix (`frontend-design-direction` Contract)

| State | Trigger | Visible Feedback & Safe Next Action |
| --- | --- | --- |
| **Empty / First Run** | No paper opened yet | Onboarding view explains app + single prominent DOI/arXiv paste input + **Try Sample Paper** + **Open Local PDF** + Zotero 3-step cards underneath. |
| **Loading / Resolving** | Pasting publisher DOI or connecting Zotero | Primary CTA shows resolving state without layout shift (`Resolving PDF...`), keeping cancel/back controls active. |
| **Partial (Closed Access / Unlinked)** | Publisher DOI has no OA `.pdf`, or Zotero paper lacks PDF key | Shows full paper metadata + clear diagnostic reason inline + **Drop Local PDF** / **Open DOI Landing Page** safe alternatives. |
| **Saved / Confirmation** | Highlight created, ink stroke drawn, note typed, milestone saved | Header pill pulses subtly (`● Saved`) without modal popups; Obsidian export/copy triggers dismissible `ToastNotice`. |
| **Error** | Network refused, Zotero off (`403`), corrupt folder | Inline `role="alert"` `ErrorBanner` stating exact cause + specific Zotero setting name + **Check again** / **Back to setup**. |
| **Destructive Confirmation** | Clicking **Forget this paper's history** | Inline `alertdialog` box naming paper & warning about external sync/Git copies + explicit Cancel / Confirm buttons. |
