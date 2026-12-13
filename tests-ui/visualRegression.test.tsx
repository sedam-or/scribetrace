import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { AppShell } from "../src/components/AppShell.tsx";
import { PaperStudioView } from "../src/components/PaperStudioView.tsx";
import { SAMPLE_STUDIO_PAPERS } from "../src/rpc/mock.ts";

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  assert.equal(clean.length, 6, `Expected 6-digit hex color, got ${hex}`);
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(parseHexRgb(hexA));
  const l2 = relativeLuminance(parseHexRgb(hexB));
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

function extractThemeBlock(css: string, selector: string): Record<string, string> {
  const idx = css.indexOf(selector);
  assert.notEqual(idx, -1, `Missing theme block ${selector} in design/tokens.css`);
  const braceStart = css.indexOf("{", idx);
  const braceEnd = css.indexOf("}", braceStart);
  const block = css.slice(braceStart + 1, braceEnd);
  const vars: Record<string, string> = {};
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    vars[m[1]!] = m[2]!.replace(/\/\*[\s\S]*?\*\//g, "").trim();
  }
  return vars;
}

test("Light, Sepia, and Dark themes in design/tokens.css pass WCAG AA contrast budgets", () => {
  const tokensCss = readFileSync(
    resolve(import.meta.dirname, "..", "..", "design", "tokens.css"),
    "utf8",
  );

  for (const selector of ['[data-theme="light"]', '[data-theme="sepia"]', '[data-theme="dark"]']) {
    const vars = extractThemeBlock(tokensCss, selector);
    const surface = vars["--st-color-bg-surface-solid"]!;
    const primaryText = vars["--st-color-text-primary"]!;
    const secondaryText = vars["--st-color-text-secondary"]!;
    const mutedText = vars["--st-color-text-muted"]!;
    const accent = vars["--st-color-primary"]!;

    assert.ok(
      contrastRatio(primaryText, surface) >= 7.0,
      `${selector} text-primary contrast must meet AAA (>= 7.0)`,
    );
    assert.ok(
      contrastRatio(secondaryText, surface) >= 4.5,
      `${selector} text-secondary contrast must meet AA (>= 4.5)`,
    );
    assert.ok(
      contrastRatio(mutedText, surface) >= 4.5,
      `${selector} text-muted contrast must meet AA (>= 4.5)`,
    );
    assert.ok(
      contrastRatio(accent, surface) >= 4.5,
      `${selector} primary accent contrast on surface must meet AA (>= 4.5)`,
    );
  }
});

test("src/main.css retains responsive 420x500 tiling, Full Reader, and inspector collapse rules", () => {
  const mainCss = readFileSync(
    resolve(import.meta.dirname, "..", "..", "src", "main.css"),
    "utf8",
  );
  assert.match(mainCss, /@media\s*\(max-width:\s*760px\)/);
  assert.match(mainCss, /\.st-studio-root\.mobile-inspector-open/);
  assert.match(mainCss, /\.st-studio-root\.desktop-inspector-hidden/);
  assert.match(mainCss, /\.st-hl-popover/);
});

test("AppShell and PaperStudioView render cleanly across Light, Sepia, and Dark theme configs", () => {
  for (const theme of ["light", "sepia", "dark"] as const) {
    const html = renderToStaticMarkup(
      <AppShell navContent={<div>nav</div>} defaultTheme={theme}>
        <PaperStudioView
          paper={SAMPLE_STUDIO_PAPERS.z_6WG6QNHB!}
          onChangePaper={() => {}}
        />
      </AppShell>,
    );
    assert.match(html, new RegExp(`<option value="${theme}" selected=""`));
    assert.match(html, /data-testid="studio-fullscreen-btn"/);
    assert.match(html, /data-testid="studio-toc-strip"/);
  }
});
