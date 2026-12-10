import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { App } from "../src/App.tsx";
import { APP_VERSION, RELEASES_URL } from "../src/appVersion.ts";
import { MilestoneTimelineList } from "../src/components/MilestoneTimeline.tsx";
import { PaperPage } from "../src/components/PaperPage.tsx";
import { SetupView } from "../src/components/SetupView.tsx";
import { createMockRpc, FIXTURE_MILESTONES, FIXTURE_PAPERS, SAMPLE_STUDIO_PAPERS } from "../src/rpc/mock.ts";
import { ZoteroError } from "../src/rpc/types.ts";
import { createWebLocalStorageRpc, WEB_STORAGE_KEY, type WebStorageLike } from "../src/rpc/web-storage.ts";
import { buildStudioMarksForMilestone, MAX_NOTE_BYTES } from "../src/utils/studioAnnotations.ts";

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

test("APP_VERSION stays synchronized with package.json and points to GitHub Releases", () => {
  const pkg = JSON.parse(
    readFileSync(resolve(import.meta.dirname, "..", "..", "package.json"), "utf8"),
  ) as { version: string };
  assert.equal(APP_VERSION, pkg.version);
  assert.equal(RELEASES_URL, "https://github.com/sedam-or/scribetrace/releases");
});

test("MilestoneTimelineList, SetupView, PaperPage, and App render R-13/R-17/R-22 UI surfaces", () => {
  const timelineHtml = renderToStaticMarkup(
    <MilestoneTimelineList
      milestones={FIXTURE_MILESTONES}
      activeMilestoneId={null}
      fromId=""
      toId=""
      onOpenCompare={() => {}}
      onFromChange={() => {}}
      onToChange={() => {}}
      onCompare={() => {}}
      onRestoreMilestone={() => {}}
    />,
  );
  assert.match(timelineHtml, /data-testid="restore-milestone-milestone-import"/);
  assert.match(timelineHtml, /Restore this milestone/);

  const setupHtml = renderToStaticMarkup(
    <SetupView
      state={{ kind: "unconfigured" }}
      onChooseFolder={() => {}}
      onConnect={() => {}}
    />,
  );
  assert.match(setupHtml, /data-testid="privacy-summary"/);
  assert.match(setupHtml, /Nothing leaves your computer/);

  const paperHtml = renderToStaticMarkup(
    <PaperPage
      paper={FIXTURE_PAPERS[0]!}
      onOpenExternal={async () => "opened"}
      onShowHistory={() => {}}
      onExportObsidian={async () => null}
    />,
  );
  assert.match(paperHtml, /data-testid="obsidian-oneway-hint"/);

  const appHtml = renderToStaticMarkup(<App rpc={createMockRpc()} />);
  assert.match(appHtml, /data-testid="check-updates-btn"/);
});

test("createWebLocalStorageRpc supports restore-of-restore, note 512 KB cap, and concurrent edits", async () => {
  const storage = new MemoryWebStorage();
  const webRpc = createWebLocalStorageRpc({ storage });

  const initial = await webRpc.loadStudioPaper!("z_6WG6QNHB");
  assert.ok(initial);
  const initialMarks = buildStudioMarksForMilestone(initial);
  const m1 = await webRpc.recordStudioMilestone!("z_6WG6QNHB", initial.doi ?? null, "Pass 1", initialMarks);
  assert.ok(m1.milestone);

  const extra = structuredClone(initial);
  extra.highlights.push({
    id: "hl_extra",
    page: 1,
    color: "green",
    quote: "Multi-head attention allows the model",
    note: "Added later",
    ts: "2026-12-09T00:00:00Z",
  });
  extra.strokes.push({
    id: "stroke_extra",
    color: "#B54A32",
    width: 2.4,
    points: [{ x: 10, y: 10 }, { x: 40, y: 20 }],
  });
  await webRpc.saveStudioPaper!(extra);
  const afterExtraMarks = buildStudioMarksForMilestone(extra);
  await webRpc.recordStudioMilestone!("z_6WG6QNHB", extra.doi ?? null, "Pass 2", afterExtraMarks);

  // Modify unsaved studio marks before restoring -> creates before_restore snapshot
  const unsaved = structuredClone(extra);
  unsaved.highlights.push({
    id: "hl_unsaved",
    page: 1,
    color: "red",
    quote: "Positional encodings",
    note: "Unsaved",
    ts: "2026-12-09T00:02:00Z",
  });
  await webRpc.saveStudioPaper!(unsaved);

  const r1 = await webRpc.restoreMilestone!("z_6WG6QNHB", m1.milestone!);
  assert.equal(r1.restored, true);
  assert.ok(r1.beforeRestoreMilestone);
  const afterR1 = await webRpc.loadStudioPaper!("z_6WG6QNHB");
  assert.equal(afterR1!.highlights.length, initial.highlights.length);
  assert.equal(afterR1!.strokes.length, initial.strokes.length);

  // Restore the before_restore milestone -> recovers all marks including unsaved highlight & stroke
  const r2 = await webRpc.restoreMilestone!("z_6WG6QNHB", r1.beforeRestoreMilestone!);
  assert.equal(r2.restored, true);
  const afterR2 = await webRpc.loadStudioPaper!("z_6WG6QNHB");
  assert.equal(afterR2!.highlights.length, unsaved.highlights.length);
  assert.equal(afterR2!.strokes.length, unsaved.strokes.length);

  // Note size cap & outside-edit detection
  await assert.rejects(
    () => webRpc.saveNoteStatus!("z_6WG6QNHB", "x".repeat(MAX_NOTE_BYTES + 1)),
    (err: unknown) => err instanceof ZoteroError && err.code === "too_large",
  );
  const saved = await webRpc.saveNoteStatus!("z_6WG6QNHB", "Tab A note");
  assert.equal(saved.outsideEdit, false);

  // Simulate Tab B updating localStorage externally
  const raw = JSON.parse(storage.getItem(WEB_STORAGE_KEY)!) as { notesByPaper: Record<string, string> };
  raw.notesByPaper["z_6WG6QNHB"] = "Tab B modified externally";
  storage.setItem(WEB_STORAGE_KEY, JSON.stringify(raw));

  const readStatus = await webRpc.readNoteStatus!("z_6WG6QNHB");
  assert.equal(readStatus.outsideEdit, true);
  assert.equal(readStatus.content, "Tab B modified externally");
});

test("createMockRpc exercises restore, note limit/outside-edit, and purge cleanup status", async () => {
  const rpc = createMockRpc([], {
    noteOutsideEditByPaper: { z_6WG6QNHB: true },
    purgeCleanupByPaper: { z_6WG6QNHB: { hiddenCount: 4, hiddenFiles: 2 } },
  });

  const note = await rpc.readNoteStatus!("z_6WG6QNHB");
  assert.equal(note.outsideEdit, true);
  await assert.rejects(
    () => rpc.saveNoteStatus!("z_6WG6QNHB", "y".repeat(MAX_NOTE_BYTES + 10)),
    (err: unknown) => err instanceof ZoteroError && err.code === "too_large",
  );

  const purgeBefore = await rpc.checkPurgeCleanup!("z_6WG6QNHB");
  assert.deepEqual(purgeBefore, { hiddenCount: 4, hiddenFiles: 2 });
  const deleted = await rpc.cleanupPurgedFiles!("z_6WG6QNHB");
  assert.equal(deleted, 2);
  const purgeAfter = await rpc.checkPurgeCleanup!("z_6WG6QNHB");
  assert.deepEqual(purgeAfter, { hiddenCount: 0, hiddenFiles: 0 });

  const sample = structuredClone(SAMPLE_STUDIO_PAPERS.z_6WG6QNHB!);
  await rpc.saveStudioPaper!(sample);
  const r = await rpc.restoreMilestone!("z_6WG6QNHB", FIXTURE_MILESTONES[0]!.id);
  assert.equal(r.restored, true);
  assert.equal(r.restoredMarks.length, 180);
});
