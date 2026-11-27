import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";

import { PaperPage } from "../src/components/PaperPage.tsx";
import { WebSandboxView } from "../src/components/WebSandboxView.tsx";
import { FIXTURE_MILESTONES, FIXTURE_PAPERS } from "../src/rpc/mock.ts";
import { parsePaperIdentifier } from "../src/rpc/web-oa-adapter.ts";
import { formatMilestoneDiffMarkdown, formatQuoteWithPreset } from "../src/utils/quotes.ts";

test("formatQuoteWithPreset formats obsidian, pandoc, and plain citations", () => {
  const paper = FIXTURE_PAPERS[0]!;
  const obsidian = formatQuoteWithPreset(paper, "Attention is all you need.", 3, "obsidian");
  assert.match(obsidian, /^> \[!quote\] Vaswani et al\. \(2017\), p\. 3/);

  const pandoc = formatQuoteWithPreset(paper, "Attention is all you need.", 3, "pandoc");
  assert.equal(pandoc, '"Attention is all you need." [@vaswani2017, p. 3]');

  const plain = formatQuoteWithPreset(paper, "Attention is all you need.", 3, "plain");
  assert.match(plain, /DOI: 10\.48550\/arXiv\.1706\.03762/);
});

test("formatMilestoneDiffMarkdown produces structured markdown summary", () => {
  const md = formatMilestoneDiffMarkdown("Attention Is All You Need", {
    from: FIXTURE_MILESTONES[0]!.id,
    to: FIXTURE_MILESTONES[1]!.id,
    added: [{ key: "k1", kind: "highlight", text: "New insight", comment: null, color: null, page_index: 2, added: null, modified: null }],
    removed: [],
    edited: [],
    noteDiff: [],
  });
  assert.match(md, /Summary: \+1 added, -0 removed, ~0 edited/);
  assert.match(md, /\*\*Added \(p\. 3\):\*\*/);
});

test("parsePaperIdentifier extracts arXiv IDs and DOIs cleanly", () => {
  assert.deepEqual(parsePaperIdentifier("https://arxiv.org/abs/1706.03762"), {
    kind: "arxiv",
    id: "1706.03762",
  });
  assert.deepEqual(parsePaperIdentifier("https://doi.org/10.1109/CVPR.2016.90"), {
    kind: "doi",
    doi: "10.1109/CVPR.2016.90",
  });
  assert.equal(parsePaperIdentifier(""), null);
});

test("PaperPage renders quote presets, notes editor, Obsidian export, and forget button", () => {
  const html = renderToStaticMarkup(
    <PaperPage
      paper={FIXTURE_PAPERS[0]!}
      onOpenExternal={async () => "opened"}
      onShowHistory={() => {}}
      onReadNote={async () => ""}
      onSaveNote={async () => {}}
      onExportObsidian={async () => null}
      onForgetPaper={async () => 0}
    />,
  );
  assert.match(html, /data-testid="quote-preset-select"/);
  assert.match(html, /data-testid="copy-quote-btn"/);
  assert.match(html, /data-testid="notes-textarea"/);
  assert.match(html, /data-testid="export-obsidian-btn"/);
  assert.match(html, /data-testid="forget-paper-btn"/);
});

test("WebSandboxView renders DOI/arXiv bar, local PDF picker, and export actions", () => {
  const html = renderToStaticMarkup(<WebSandboxView />);
  assert.match(html, /data-testid="web-sandbox-view"/);
  assert.match(html, /data-testid="web-link-input"/);
  assert.match(html, /data-testid="web-pdf-file-input"/);
  assert.match(html, /Download \.scribetrace\.jsonl/);
});
