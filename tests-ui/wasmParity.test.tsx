import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { WebSandboxView } from "../src/components/WebSandboxView.tsx";
import { SAMPLE_STUDIO_PAPERS } from "../src/rpc/mock.ts";
import {
  diffMilestonesWithWasm,
  listMilestonesWithWasm,
  parseJsonlWithWasm,
} from "../src/rpc/wasm-bridge.ts";
import { createWebLocalStorageRpc, type WebStorageLike } from "../src/rpc/web-storage.ts";
import { buildStudioJsonlExport, buildStudioMarksForMilestone } from "../src/utils/studioAnnotations.ts";

class MemoryWebStorage implements WebStorageLike {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

test("scribetrace-wasm parses spec vector JSONL and computes exact milestone diff", async () => {
  const goodDir = resolve(import.meta.dirname, "..", "..", "spec", "vectors", "good");
  const mark1 = readFileSync(resolve(goodDir, "mark_import_full.jsonl"), "utf8").trim();
  const ms1 = readFileSync(resolve(goodDir, "milestone.jsonl"), "utf8").trim();
  const restore1 = readFileSync(resolve(goodDir, "milestone_restore.jsonl"), "utf8").trim();
  const ms2 = JSON.stringify({
    v: 1,
    id: "6f1f2c1e-0a4b-4c55-9d3e-2b7a9a0c1d18",
    device: "dev-a",
    seq: 7,
    ts: "2026-11-06T09:15:00Z",
    author: "Me",
    type: "milestone",
    payload: { label: "Second", reason: "refresh", upto: { "dev-a": 4 } },
  });
  const vectorJsonl = [mark1, ms1, restore1, ms2].join("\n");

  const parsed = await parseJsonlWithWasm(vectorJsonl);
  assert.ok(parsed, "WASM instance must initialize in Node/Web");
  assert.equal(parsed.skippedLines, 0);
  assert.equal(parsed.milestones.length, 2);

  const listed = await listMilestonesWithWasm(vectorJsonl);
  assert.ok(listed && listed.length === parsed.milestones.length);

  const diff = await diffMilestonesWithWasm(
    vectorJsonl,
    parsed.milestones[0]!.id,
    parsed.milestones[1]!.id,
  );
  assert.ok(diff);
  assert.equal(diff.from, parsed.milestones[0]!.id);
  assert.equal(diff.to, parsed.milestones[1]!.id);
});

test("Web Studio exports spec-valid .scribetrace.jsonl and imports it into fresh localStorage via WASM", async () => {
  const sample = structuredClone(SAMPLE_STUDIO_PAPERS.z_6WG6QNHB!);
  const exported = buildStudioJsonlExport(sample, "Cross-device Markdown note");

  const parsed = await parseJsonlWithWasm(exported);
  assert.ok(parsed);
  assert.equal(parsed.skippedLines, 0, "Web JSONL export must be 100% spec-valid");
  assert.deepEqual(parsed.notes, ["Cross-device Markdown note"]);
  assert.equal(parsed.doi, sample.doi);

  const storage = new MemoryWebStorage();
  const rpc = createWebLocalStorageRpc({ storage });
  const imported = await rpc.importJsonlPaper!(exported, "attention_paper.scribetrace.jsonl");
  assert.ok(imported);
  assert.equal(imported.paperId, "attention_paper");
  assert.equal(imported.highlights.length, sample.highlights.length);
  assert.equal(await rpc.readNote!("attention_paper"), "Cross-device Markdown note");

  const milestones = await rpc.list_milestones!("attention_paper");
  assert.equal(milestones.length, 1);

  // Record second milestone with an extra highlight and diff via WASM parity path
  const nextPaper = structuredClone(imported);
  nextPaper.highlights.push({
    id: "hl_wasm_2",
    page: 1,
    color: "green",
    quote: "WASM parity highlight",
    note: "Verified",
    ts: "2026-12-12T00:00:00Z",
  });
  await rpc.saveStudioPaper!(nextPaper);
  const m2 = await rpc.recordStudioMilestone!(
    "attention_paper",
    nextPaper.doi ?? null,
    "Second pass",
    buildStudioMarksForMilestone(nextPaper),
  );
  const diff = await rpc.milestone_diff!("attention_paper", milestones[0]!.id, m2.milestone!);
  assert.equal(diff.added.length, 1);
  assert.equal(diff.added[0]!.text, "WASM parity highlight");
});

test("WebSandboxView renders Import .scribetrace.jsonl control when rpc supports importJsonlPaper", () => {
  const rpc = createWebLocalStorageRpc({ storage: new MemoryWebStorage() });
  const html = renderToStaticMarkup(<WebSandboxView rpc={rpc} webStorageMode />);
  assert.match(html, /data-testid="web-import-jsonl-input"/);
  assert.match(html, /Import \.scribetrace\.jsonl/);
});
