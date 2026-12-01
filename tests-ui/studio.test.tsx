import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { PaperStudioView } from "../src/components/PaperStudioView.tsx";
import { SetupView } from "../src/components/SetupView.tsx";
import {
  createMockRpc,
  FIXTURE_PAPERS,
  SAMPLE_STUDIO_PAPERS,
} from "../src/rpc/mock.ts";
import type { StudioHighlight } from "../src/rpc/types.ts";
import {
  normalizePaperId,
  parsePaperIdentifier,
  reconstructOpenAlexAbstract,
} from "../src/rpc/web-oa-adapter.ts";
import {
  buildStudioJsonlExport,
  buildStudioMarksForMilestone,
  splitParagraphSegments,
} from "../src/utils/studioAnnotations.ts";

test("all bundled sample highlights align to exact paragraph character bounds", () => {
  for (const paper of Object.values(SAMPLE_STUDIO_PAPERS)) {
    for (const hl of paper.highlights) {
      if (
        typeof hl.paragraphIndex === "number" &&
        typeof hl.startOffset === "number" &&
        typeof hl.endOffset === "number"
      ) {
        const para = paper.bodyParagraphs[hl.paragraphIndex];
        assert.ok(para, `Missing paragraph ${hl.paragraphIndex} in ${paper.paperId}`);
        assert.equal(
          para.slice(hl.startOffset, hl.endOffset),
          hl.quote,
          `Offset mismatch for "${hl.quote}" in ${paper.paperId}`,
        );
      }
    }
  }
});

test("splitParagraphSegments handles offset highlights, overlaps, and legacy substring highlights", () => {
  const paragraph = "Transformers replace recurrence with pure attention across layers.";
  const highlights: StudioHighlight[] = [
    {
      id: "h1",
      page: 1,
      color: "yellow",
      quote: "replace recurrence",
      note: "",
      ts: "2026-12-01T00:00:00Z",
      paragraphIndex: 0,
      startOffset: 13,
      endOffset: 31,
    },
    {
      id: "h2",
      page: 1,
      color: "green",
      quote: "pure attention",
      note: "key idea",
      ts: "2026-12-01T00:00:01Z",
    },
  ];

  const segments = splitParagraphSegments(paragraph, 0, highlights);
  assert.equal(segments.map((s) => s.text).join(""), paragraph);
  assert.equal(segments.filter((s) => s.highlight !== null).length, 2);
  assert.equal(segments.find((s) => s.highlight?.id === "h1")?.text, "replace recurrence");
  assert.equal(segments.find((s) => s.highlight?.id === "h2")?.text, "pure attention");
});

test("buildStudioMarksForMilestone and buildStudioJsonlExport emit spec-valid events", () => {
  const sample = {
    ...SAMPLE_STUDIO_PAPERS.z_6WG6QNHB!,
    strokes: [
      {
        id: "stroke-9",
        color: "#B54A32",
        width: 2.4,
        points: [
          { x: 100, y: 200 },
          { x: 250, y: 210 },
        ],
      },
    ],
  };

  const marks = buildStudioMarksForMilestone(sample);
  assert.equal(marks.length, 3);
  assert.equal(marks[0]?.kind, "highlight");
  assert.equal(marks[0]?.color, "#ffd400");
  assert.equal(marks[2]?.kind, "ink");
  assert.equal(marks[2]?.color, "#b54a32");

  const jsonl = buildStudioJsonlExport(sample, "Summary note");
  const lines = jsonl.trim().split("\n").map((line) => JSON.parse(line) as { type: string });
  assert.equal(lines.at(-1)?.type, "milestone");
  assert.ok(lines.some((ev) => ev.type === "paper_metadata"));
  assert.ok(lines.some((ev) => ev.type === "note_snapshot"));
});

test("reconstructOpenAlexAbstract and parsePaperIdentifier handle real academic inputs", () => {
  const paragraphs = reconstructOpenAlexAbstract({
    "Attention": [0],
    "models": [1],
    "scale": [2],
    "well.": [3],
  });
  assert.deepEqual(paragraphs, ["Attention models scale well."]);

  assert.deepEqual(parsePaperIdentifier("10.48550/arXiv.1706.03762"), {
    kind: "arxiv",
    id: "1706.03762",
  });
  assert.match(normalizePaperId("10.48550/arXiv.1706.03762"), /^[a-z0-9_-]+$/);
});

test("SetupView quick DOI and PaperStudioView render onboarding, tools, and 4 inspector tabs", () => {
  const setupHtml = renderToStaticMarkup(
    <SetupView
      state={{ kind: "unconfigured" }}
      onChooseFolder={() => {}}
      onConnect={() => {}}
      onTrySample={() => {}}
      onQuickOpenPaper={() => {}}
      onQuickOpenLocalPdf={() => {}}
    />,
  );
  assert.match(setupHtml, /data-testid="onboarding-link-input"/);
  assert.match(setupHtml, /data-testid="onboarding-open-paper-btn"/);
  assert.match(setupHtml, /data-testid="onboarding-pdf-file-input"/);

  const rpc = createMockRpc();
  const studioHtml = renderToStaticMarkup(
    <PaperStudioView
      paper={SAMPLE_STUDIO_PAPERS.z_6WG6QNHB!}
      zoteroPaper={FIXTURE_PAPERS[0]}
      rpc={rpc}
      onChangePaper={() => {}}
      onBack={() => {}}
      backLabel="Back to paper"
    />,
  );
  assert.match(studioHtml, /data-testid="paper-studio-view"/);
  assert.match(studioHtml, /data-testid="studio-back-btn"/);
  assert.match(studioHtml, /data-testid="studio-tool-highlight"/);
  assert.match(studioHtml, /data-testid="studio-tool-ink"/);
  assert.match(studioHtml, /data-testid="studio-save-milestone-btn"/);
  assert.match(studioHtml, /data-testid="studio-tab-marks"/);
  assert.match(studioHtml, /data-testid="studio-tab-notes"/);
  assert.match(studioHtml, /data-testid="studio-tab-history"/);
  assert.match(studioHtml, /data-testid="studio-tab-paper"/);
});

test("createMockRpc saves Studio paper edits and records diffable milestones", async () => {
  const rpc = createMockRpc();
  const paper = {
    ...SAMPLE_STUDIO_PAPERS.z_KBPLWQT5!,
    title: "ResNet Updated",
    updatedAt: "2026-12-01T10:00:00Z",
  };
  await rpc.saveStudioPaper?.(paper);
  const loaded = await rpc.loadStudioPaper?.(paper.paperId);
  assert.equal(loaded?.title, "ResNet Updated");

  const report = await rpc.recordStudioMilestone?.(
    paper.paperId,
    paper.doi ?? null,
    "Studio pass 1",
    buildStudioMarksForMilestone(paper),
  );
  assert.equal(report?.imported, paper.highlights.length);
  assert.ok(report?.milestone);

  const milestones = await rpc.list_milestones?.(paper.paperId);
  assert.ok(milestones?.some((m) => m.id === report?.milestone && m.label === "Studio pass 1"));

  const diff = await rpc.milestone_diff?.(paper.paperId, "milestone-import", report!.milestone!);
  assert.ok(diff);
});
