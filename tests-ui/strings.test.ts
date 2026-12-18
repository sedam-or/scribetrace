import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import rawStrings from "../src/strings/en.json" with { type: "json" };
import idStrings from "../src/strings/id.json" with { type: "json" };
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppShell } from "../src/components/AppShell.tsx";
import { getLocale, setLocale, t } from "../src/strings.ts";

test("t() returns plain strings correctly", () => {
  assert.equal(t("app.name"), "ScribeTrace");
  assert.equal(t("papers.import.action"), "Import marks");
});

test("t() interpolates parameters", () => {
  const setting = t("zotero.setting_name");
  assert.equal(
    t("setup.step1.action", { zotero_setting: setting }),
    'In Zotero, open Settings, then Advanced, and tick "Allow other applications on this computer to communicate with Zotero".',
  );
  assert.equal(t("setup.connected", { count: 4 }), "Connected, 4 papers.");
});

test("t() throws if a placeholder is missing", () => {
  assert.throws(() => {
    t("setup.connected");
  }, /Missing required placeholder/);
});

test("en.json contains no disallowed marketing phrases per BRAND.md", () => {
  const jsonStr = JSON.stringify(rawStrings);
  assert.doesNotMatch(jsonStr, /verifiable history/i);
  assert.doesNotMatch(jsonStr, /Honest Privacy Invariant/i);
  assert.doesNotMatch(jsonStr, /blockchain|tamper-proof/i);
});

test("en.json all entries are non-empty strings with valid placeholders", () => {
  const entries = Object.entries(rawStrings).filter(([k]) => k !== "_meta");
  assert.ok(entries.length > 50, "en.json should have comprehensive entries");

  for (const [key, value] of entries) {
    assert.equal(typeof value, "string", `Key ${key} must be a string`);
    if (typeof value !== "string") continue;
    assert.ok(value.length > 0, `Key ${key} cannot be empty`);
    // Assert balanced curly braces for placeholders
    const openBraces = (value.match(/\{/g) || []).length;
    const closeBraces = (value.match(/\}/g) || []).length;
    assert.equal(openBraces, closeBraces, `Key ${key} has unbalanced placeholder braces: ${value}`);
  }
});

test("all t() calls in src/ reference valid keys in en.json", () => {
  const keys = new Set(Object.keys(rawStrings).filter((k) => k !== "_meta"));

  function* walk(dir: string): Generator<string> {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) yield* walk(p);
      else if (/\.(ts|tsx)$/.test(name) && !p.includes("strings.ts")) yield p;
    }
  }

  const calledKeys: string[] = [];
  for (const file of walk("src")) {
    const text = readFileSync(file, "utf8");
    const matches = text.matchAll(/\bt\(["']([^"']+)["']/g);
    for (const m of matches) {
      if (m[1]) {
        calledKeys.push(m[1]);
      }
    }
  }

  assert.ok(calledKeys.length > 0, "Expected some t() calls in src");
  for (const key of calledKeys) {
    assert.ok(keys.has(key), `Key "${key}" called in src is missing in en.json`);
  }
});

/**
 * Keys reserved for slices 4-14 that are not yet referenced in src/.
 * Invariant requested by architect & PM:
 * 1. Fails if any key in en.json is unused AND not in PENDING_UNUSED_KEYS.
 * 2. Fails if any key in PENDING_UNUSED_KEYS is actually used in src/ (forcing the list to shrink as slices land).
 * When all slices are built, this set becomes empty and the test enforces 100% coverage.
 */
const PENDING_UNUSED_KEYS: ReadonlySet<string> = new Set([
  "app.independent",
  "papers.import.progress",
  "papers.import.done",
  "papers.import.none",
  "papers.refresh.action",
  "papers.refresh.unchanged",
  "history.milestone.created",
  "history.origin.zotero",
  "history.skipped_lines",
  "quote.copy.no_key",
  "quote.copy.missing_author",
  // The real paper title is displayed as the heading, so a separate field label is unnecessary.
  "paper.title",
  // The history link now uses `history.timeline.open` for the milestone timeline.
  "paper.history.action",
  // Removed with the in-webview dialog; Tauri alone confirms native links.
  "link.confirm.title",
  "link.confirm.body",
  "link.confirm.cancel",
  "link.confirm.open",
  "obsidian.export.choose",
  "obsidian.export.refused",
]);

test("every en.json key is either used in src/ or declared in PENDING_UNUSED_KEYS", () => {
  const allKeys = Object.keys(rawStrings).filter((k) => k !== "_meta");

  function* walk(dir: string): Generator<string> {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) yield* walk(p);
      else if (/\.(ts|tsx)$/.test(name) && !p.includes("strings.ts")) yield p;
    }
  }

  const usedKeys = new Set<string>();
  for (const file of walk("src")) {
    const text = readFileSync(file, "utf8");
    for (const k of allKeys) {
      if (text.includes(`"${k}"`) || text.includes(`'${k}'`)) {
        usedKeys.add(k);
      }
    }
  }

  // 1. Any key in en.json must be used or in PENDING
  const unannouncedUnused: string[] = [];
  for (const k of allKeys) {
    if (!usedKeys.has(k) && !PENDING_UNUSED_KEYS.has(k)) {
      unannouncedUnused.push(k);
    }
  }
  assert.deepEqual(
    unannouncedUnused,
    [],
    `Found unused en.json keys that are not listed in PENDING_UNUSED_KEYS: ${unannouncedUnused.join(", ")}`,
  );

  // 2. Any key in PENDING must NOT be used (forces the list to shrink)
  const obsoletePending: string[] = [];
  for (const k of PENDING_UNUSED_KEYS) {
    if (usedKeys.has(k)) {
      obsoletePending.push(k);
    }
  }
  assert.deepEqual(
    obsoletePending,
    [],
    `Keys in PENDING_UNUSED_KEYS are now used in src/ and must be removed from PENDING: ${obsoletePending.join(", ")}`,
  );
});

test("id.json has 100% key and placeholder parity with en.json and passes BRAND.md rules", () => {
  const enEntries = Object.entries(rawStrings).filter(([k]) => k !== "_meta") as Array<[string, string]>;
  const idMap = idStrings as Record<string, unknown>;
  const enKeys = new Set(enEntries.map(([k]) => k));
  const idKeys = Object.keys(idMap).filter((k) => k !== "_meta");

  const missingInId = enEntries.map(([k]) => k).filter((k) => !(k in idMap));
  const extraInId = idKeys.filter((k) => !enKeys.has(k));
  assert.deepEqual(missingInId, [], `Missing keys in id.json: ${missingInId.join(", ")}`);
  assert.deepEqual(extraInId, [], `Unexpected extra keys in id.json: ${extraInId.join(", ")}`);

  const extractPlaceholders = (s: string) =>
    Array.from(s.matchAll(/\{([a-zA-Z0-9_]+)\}/g), (m) => m[1]!).sort();

  for (const [key, enVal] of enEntries) {
    const idVal = idMap[key];
    assert.equal(typeof idVal, "string", `id.json key "${key}" must be a string`);
    if (typeof idVal !== "string") continue;
    assert.ok(idVal.length > 0, `id.json key "${key}" cannot be empty`);
    assert.deepEqual(
      extractPlaceholders(idVal),
      extractPlaceholders(enVal),
      `Placeholder mismatch for key "${key}" between en.json and id.json`,
    );
  }

  const idJsonStr = JSON.stringify(idStrings);
  assert.doesNotMatch(idJsonStr, /verifiable history|tamper-proof|blockchain/i);
});

test("setLocale switches t() between EN and ID immediately and AppShell exposes locale selector", () => {
  const original = getLocale();
  try {
    setLocale("id");
    assert.equal(t("papers.import.action"), "Impor mark");
    assert.equal(t("setup.connected", { count: 3 }), "Terhubung, 3 makalah.");
    const idHtml = renderToStaticMarkup(
      createElement(AppShell, { navContent: createElement("div"), children: createElement("div") }),
    );
    assert.match(idHtml, /data-testid="locale-select"/);
    assert.match(idHtml, /Ingat bagaimana pemahaman bacaan Anda berkembang\./);

    setLocale("en");
    assert.equal(t("papers.import.action"), "Import marks");
  } finally {
    setLocale(original);
  }
});

test("USER-GUIDE §12 troubleshooting quotes real en.json messages verbatim", () => {
  const guide = readFileSync("docs/USER-GUIDE.md", "utf8");
  const sectionMatch = guide.match(/## 12\. Troubleshooting\r?\n([\s\S]*?)(?:\r?\n\r?\nReport problems|$)/);
  assert.ok(sectionMatch?.[1], "Missing §12 Troubleshooting section in docs/USER-GUIDE.md");

  const enValues = new Set(
    Object.entries(rawStrings)
      .filter(([k, v]) => k !== "_meta" && typeof v === "string")
      .map(([, v]) => v as string),
  );

  const rows = sectionMatch[1]
    .split(/\r?\n/)
    .filter((line) => line.startsWith("|"))
    .slice(2);
  assert.ok(rows.length >= 4, "Expected troubleshooting rows in docs/USER-GUIDE.md §12");

  for (const row of rows) {
    const col1 = (row.split("|")[1] ?? "").trim();
    const quoted = col1.match(/^"(.+)"$/);
    if (quoted?.[1]) {
      assert.ok(
        enValues.has(quoted[1]),
        `Troubleshooting row "${quoted[1]}" does not appear verbatim in src/strings/en.json`,
      );
    } else {
      assert.match(col1, /general symptom/i, `Unquoted row must state it is a general symptom: ${col1}`);
    }
  }
});
