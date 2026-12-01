import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { App } from "../src/App.tsx";
import { WebSandboxView } from "../src/components/WebSandboxView.tsx";
import { SAMPLE_STUDIO_PAPERS } from "../src/rpc/mock.ts";
import type { StudioPaperState } from "../src/rpc/types.ts";
import { postWebEngagementPayload } from "../src/rpc/web-oa-adapter.ts";
import { createWebLocalStorageRpc, WEB_STORAGE_KEY, type WebStorageLike } from "../src/rpc/web-storage.ts";
import {
  buildAnonymousEngagementPayload,
  createWebEngagementTracker,
  detectWebSurface,
  resolveEngagementEventsUrl,
} from "../src/rpc/web-telemetry.ts";
import { buildStudioMarksForMilestone } from "../src/utils/studioAnnotations.ts";
import { isWebEditionLocation } from "../src/utils/webRoute.ts";

function makeMemoryStorage(throwOnSet = false): WebStorageLike & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (throwOnSet) throw new Error("QuotaExceededError");
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

test("isWebEditionLocation recognizes root /app, subpath /scribetrace/app/, and ?mode=web", () => {
  assert.equal(isWebEditionLocation("/app", ""), true);
  assert.equal(isWebEditionLocation("/app/", ""), true);
  assert.equal(isWebEditionLocation("/scribetrace/app/", ""), true);
  assert.equal(isWebEditionLocation("/scribetrace/app/index.html", ""), true);
  assert.equal(isWebEditionLocation("/scribetrace/", "?mode=web"), true);
  assert.equal(isWebEditionLocation("/scribetrace/", ""), false);
  assert.equal(isWebEditionLocation("/scribetrace/docs.html", ""), false);
});

test("createWebLocalStorageRpc persists studio papers, highlights, ink strokes, notes, milestones, and diffs", async () => {
  const storage = makeMemoryStorage();
  const rpc1 = createWebLocalStorageRpc({ storage });

  assert.equal(rpc1.getActivePaperId(), "z_6WG6QNHB");
  const initialPapers = await rpc1.listStudioPapers?.();
  assert.equal(initialPapers?.length, 1);

  const customPaper: StudioPaperState = {
    paperId: "doi_10_1145_custom",
    title: "Persisted Web Paper",
    authors: "Ada Lovelace",
    year: "2026",
    doi: "10.1145/custom",
    pdfUrl: "https://arxiv.org/pdf/1706.03762.pdf",
    sourceLabel: "arXiv Direct PDF",
    bodyParagraphs: ["First paragraph about persistent browser annotations."],
    highlights: [
      {
        id: "hl_1",
        page: 1,
        color: "yellow",
        quote: "persistent browser annotations",
        note: "Key point",
        ts: "2026-12-02T01:00:00Z",
        paragraphIndex: 0,
        startOffset: 22,
        endOffset: 52,
      },
    ],
    strokes: [
      {
        id: "st_1",
        color: "#B54A32",
        width: 2.4,
        points: [
          { x: 120, y: 200 },
          { x: 340, y: 260 },
        ],
      },
    ],
    updatedAt: "2026-12-02T01:01:00Z",
  };

  await rpc1.saveStudioPaper?.(customPaper);
  await rpc1.saveNote?.(customPaper.paperId, "Synthesis markdown note");
  const m1 = await rpc1.recordStudioMilestone?.(
    customPaper.paperId,
    customPaper.doi ?? null,
    "Pass 1",
    buildStudioMarksForMilestone(customPaper),
  );
  assert.equal(m1?.imported, 2);

  // Add second highlight + save Pass 2 milestone
  const updatedPaper: StudioPaperState = {
    ...customPaper,
    highlights: [
      ...customPaper.highlights,
      {
        id: "hl_2",
        page: 1,
        color: "green",
        quote: "First paragraph",
        note: "",
        ts: "2026-12-02T01:02:00Z",
        paragraphIndex: 0,
        startOffset: 0,
        endOffset: 15,
      },
    ],
    updatedAt: "2026-12-02T01:02:00Z",
  };
  await rpc1.saveStudioPaper?.(updatedPaper);
  const m2 = await rpc1.recordStudioMilestone?.(
    customPaper.paperId,
    customPaper.doi ?? null,
    "Pass 2",
    buildStudioMarksForMilestone(updatedPaper),
  );
  await rpc1.renameMilestone?.(customPaper.paperId, m2!.milestone!, "Methods Review");

  // Rehydrate from raw localStorage snapshot (simulating browser page reload)
  const rpc2 = createWebLocalStorageRpc({ storage });
  assert.equal(rpc2.getActivePaperId(), customPaper.paperId);
  const loaded = await rpc2.loadStudioPaper?.(customPaper.paperId);
  assert.equal(loaded?.title, "Persisted Web Paper");
  assert.equal(loaded?.highlights.length, 2);
  assert.equal(loaded?.strokes.length, 1);
  assert.equal(await rpc2.readNote?.(customPaper.paperId), "Synthesis markdown note");

  const milestones = await rpc2.list_milestones?.(customPaper.paperId);
  assert.equal(milestones?.length, 2);
  assert.equal(milestones?.[1]?.label, "Methods Review");

  const diff = await rpc2.milestone_diff?.(customPaper.paperId, m1!.milestone!, m2!.milestone!);
  assert.equal(diff?.added.length, 1);
  assert.equal(diff?.removed.length, 0);

  // Forget paper and verify reload does not resurrect it
  await rpc2.forgetPaper?.(customPaper.paperId);
  const rpc3 = createWebLocalStorageRpc({ storage });
  assert.equal(await rpc3.loadStudioPaper?.(customPaper.paperId), null);
});

test("createWebLocalStorageRpc tolerates corrupt JSON and signals quota exceeded safely", async () => {
  const corruptStorage = makeMemoryStorage();
  corruptStorage.setItem(WEB_STORAGE_KEY, "{not valid json");
  const recovered = createWebLocalStorageRpc({ storage: corruptStorage });
  assert.equal(recovered.getActivePaperId(), "z_6WG6QNHB");

  const fullStorage = makeMemoryStorage(true);
  const quotaRpc = createWebLocalStorageRpc({ storage: fullStorage });
  await quotaRpc.saveStudioPaper?.(SAMPLE_STUDIO_PAPERS.z_6WG6QNHB!);
  assert.equal(quotaRpc.isQuotaExceeded(), true);
});

test("createWebEngagementTracker enforces zero-PII payload, URL safety, deduplication, and Tauri suppression", async () => {
  assert.equal(resolveEngagementEventsUrl("http://tracker.example.com"), null);
  assert.equal(
    resolveEngagementEventsUrl("https://scribetrace-mw.workers.dev"),
    "https://scribetrace-mw.workers.dev/events",
  );
  assert.equal(detectWebSurface("sedam-or.github.io"), "github_pages");

  const payload = JSON.parse(buildAnonymousEngagementPayload("highlight_saved", "github_pages")!) as Record<string, unknown>;
  assert.deepEqual(Object.keys(payload).sort(), ["event", "surface"]);

  const sent: Array<{ url: string; body: string }> = [];
  const sessionStorage = makeMemoryStorage();
  let clock = 10_000;
  const tracker = createWebEngagementTracker({
    endpointUrl: "https://scribetrace-mw.workers.dev",
    sessionStorage,
    now: () => clock,
    hostname: "sedam-or.github.io",
    transport: async (url, body) => {
      sent.push({ url, body });
      return true;
    },
  });

  assert.equal(tracker.isEnabled(), true);
  assert.equal(await tracker.track("web_session_start"), true);
  assert.equal(await tracker.track("web_session_start"), false);
  assert.equal(await tracker.track("ink_saved"), true);
  assert.equal(await tracker.track("ink_saved"), false);
  clock += 4_000;
  assert.equal(await tracker.track("ink_saved"), true);
  assert.equal(sent.length, 3);

  // Verify Tauri Desktop suppression guard inside both tracker and postWebEngagementPayload
  const origWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { __TAURI_INTERNALS__: {} };
  try {
    const desktopTracker = createWebEngagementTracker({
      endpointUrl: "https://scribetrace-mw.workers.dev",
      transport: async () => {
        throw new Error("must not call transport in Tauri");
      },
    });
    assert.equal(desktopTracker.isEnabled(), false);
    assert.equal(await desktopTracker.track("paper_opened"), false);
    assert.equal(
      await postWebEngagementPayload("https://scribetrace-mw.workers.dev/events", '{"event":"paper_opened"}'),
      false,
    );
  } finally {
    if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = origWindow;
  }
});

test("postWebEngagementPayload uses omit credentials and keepalive without throwing on failure", async () => {
  let capturedInit: RequestInit | undefined;
  const ok = await postWebEngagementPayload(
    "https://scribetrace-mw.workers.dev/events",
    JSON.stringify({ event: "paper_opened", surface: "github_pages" }),
    async (_input, init) => {
      capturedInit = init;
      return new Response(JSON.stringify({ ok: true }), { status: 202 });
    },
  );
  assert.equal(ok, true);
  assert.equal(capturedInit?.credentials, "omit");
  assert.equal(capturedInit?.keepalive, true);
  assert.equal(capturedInit?.method, "POST");

  const failing = await postWebEngagementPayload(
    "https://scribetrace-mw.workers.dev/events",
    "{}",
    async () => {
      throw new Error("offline");
    },
  );
  assert.equal(failing, false);
});

test("WebSandboxView and App render Web Edition storage & engagement badges without + Workspace picker", () => {
  const html = renderToStaticMarkup(
    <WebSandboxView webStorageMode={true} engagementEnabled={true} />,
  );
  assert.match(html, /data-testid="web-storage-badge"/);
  assert.match(html, /data-testid="web-engagement-badge"/);

  const storage = makeMemoryStorage();
  const webRpc = createWebLocalStorageRpc({ storage });
  const appHtml = renderToStaticMarkup(
    <App rpc={webRpc} initialTrack="web" webStorageMode={true} engagementEnabled={true} />,
  );
  assert.match(appHtml, /data-testid="web-desktop-download-link"/);
  assert.doesNotMatch(appHtml, /data-testid="add-workspace-btn"/);
});
