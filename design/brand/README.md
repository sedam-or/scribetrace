# ScribeTrace: Brand Philosophy, Mark Geometry & Identity Guide

**Version:** 2.0  
**Related:** [`docs/BRAND.md`](../../docs/BRAND.md) · [`website/styles.css`](../../website/styles.css)

---

## 1. Logo Philosophy & Approach

ScribeTrace is built around a quiet editorial insight grounded in scholarly publishing and archival manuscripts: **readers revisit papers across months, yet digital readers collapse every pass into today's final layer.**

Instead of generic edtech or note-taking clichés (open books, graduation caps, owls, lightbulb sparkles, or glowing neon gradients), the mark is derived directly from three structural ideas in [`docs/BRAND.md`](../../docs/BRAND.md) §6:

1. **The Scholar's Margin Axis (`x = 4..5`):**
   In printed critical editions and codices, a quiet vertical rule separates the canonical body text from a reader's marginalia. ScribeTrace never alters your original PDFs or Zotero library; it works alongside them in the margin.
2. **Three Reading Strata (Chronological Sediment):**
   Three horizontal strata represent sequential reading passes over time (`First skim` → `Synthesis` → `Rebuttal`). Rather than flattening them into a single list icon, the earliest layer sits shortest and palest at the top, deepening in opacity and presence down to the active baseline.
3. **The Active Marginalia Keystone (`x = 3.25..5.75, y = 10.75..13.25`):**
   Anchored at the base of the margin rule beside the active stratum sits a solid geometric square — the milestone keystone that pins what changed between passes without forming an accidental letterform (`E`, `L`) or resembling a sidebar widget.

### Optical Engineering Rules
- **16 × 16 Grid Precision:** Every coordinate in [`mark.svg`](mark.svg) is laid out on a `16 × 16` optically centered grid (`3.25` outer horizontal margins, `2.5` outer vertical margins, scaled integer-cleanly by `×2.25` for logo lockups, `×11` for `176 × 176` README banner badges, and `×28` inside the `512 × 512` application icon), keeping silhouettes crisp down to **16 × 16 px** browser favicons and desktop taskbars.
- **Single-Color Viability:** The mark remains legible in strict monochrome (`fill="currentColor"`), because distinct horizontal widths (`3.5`, `5.5`, `4.75`) plus margin keystone separation preserve hierarchy even without opacity or hue.
- **Zero Gradients & Glows:** No `<feDropShadow>` filters, radial glows, or cyan-slate gradients. Warm archival ink (`#1F1B16`), linen paper (`#FAF7F2` / `#FDFBF7`), dark archival charcoal (`#141311`), and editorial burnt terracotta (`#B44318` / `#E06D44`) unify the repository banners, GitHub Pages site, and brand assets.

---

## 2. Asset Inventory

| Asset | Purpose | Dimensions |
| --- | --- | --- |
| [`mark.svg`](mark.svg) | Standalone single-color inline SVG glyph (`currentColor`) | `16 × 16` viewBox |
| [`app-icon.svg`](app-icon.svg) | Desktop squircle emblem | `512 × 512` |
| [`logo.svg`](logo.svg) / [`logo-dark.svg`](logo-dark.svg) | Horizontal badge + wordmark lockups | `220 × 44` |
| [`banner-light.svg`](banner-light.svg) / [`banner-dark.svg`](banner-dark.svg) | Theme-adaptive GitHub README header banners | `1280 × 320` |

### Theme-Adaptive GitHub README Banner Snippet

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="design/brand/banner-dark.svg">
  <img src="design/brand/banner-light.svg" alt="ScribeTrace — Remember how your reading changed." width="100%">
</picture>
```
