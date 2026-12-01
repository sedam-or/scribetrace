import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateSync } from "node:zlib";
import { renderToStaticMarkup } from "react-dom/server";

import { PaperStudioView } from "../src/components/PaperStudioView.tsx";
import { SAMPLE_STUDIO_PAPERS, createMockRpc } from "../src/rpc/mock.ts";
import {
  fetchArxivHtmlParagraphs,
  fetchEuropePmcParagraphs,
  fetchPdfForBrowserView,
} from "../src/rpc/web-oa-adapter.ts";
import {
  classifySectionHeading,
  extractSectionOutline,
  extractTextFromPdfBuffer,
  parseArxivHtmlToParagraphs,
  parseEuropePmcXmlToParagraphs,
} from "../src/utils/fullPaperExtractor.ts";

test("classifySectionHeading & extractSectionOutline detect academic headings without changing text offsets", () => {
  assert.deepEqual(classifySectionHeading("1 Introduction"), { isHeading: true, level: 2 });
  assert.deepEqual(classifySectionHeading("3.2.1 Scaled Dot-Product Attention"), {
    isHeading: true,
    level: 3,
  });
  assert.deepEqual(classifySectionHeading("Conclusion"), { isHeading: true, level: 2 });
  assert.equal(classifySectionHeading("This is a regular sentence ending in a period.").isHeading, false);

  const sample = SAMPLE_STUDIO_PAPERS.z_6WG6QNHB!;
  const outline = extractSectionOutline(sample.bodyParagraphs);
  assert.ok(outline.length >= 6, `Expected full multi-section outline, got ${outline.length}`);
  assert.equal(outline[0]?.label, "1 Introduction");
});

test("parseArxivHtmlToParagraphs extracts headings, abstract, and inline math alttext cleanly", () => {
  const sampleHtml = `
    <nav class="ltx_TOC"><ul><li>Skip TOC item</li></ul></nav>
    <div class="ltx_abstract">
      <p class="ltx_p">Abstract paragraph demonstrating end-to-end attention without recurrence across datasets.</p>
    </div>
    <section class="ltx_section">
      <h2 class="ltx_title ltx_title_section"><span class="ltx_tag">1 </span>Introduction</h2>
      <p class="ltx_p">We scale queries by <math alttext="\\sqrt{d_{k}}"><semantics><msqrt><mi>d</mi></msqrt></semantics></math> for numerical stability.</p>
    </section>
    <section class="ltx_bibliography"><h2 class="ltx_title">References</h2><p class="ltx_p">Skip refs.</p></section>
  `;
  const blocks = parseArxivHtmlToParagraphs(sampleHtml);
  assert.equal(blocks[0], "Abstract");
  assert.match(blocks[1]!, /Abstract paragraph demonstrating end-to-end attention/);
  assert.equal(blocks[2], "1 Introduction");
  assert.match(blocks[3]!, /sqrt\(d_k\)/);
  assert.ok(!blocks.some((b) => b.includes("Skip TOC item")));
  assert.ok(!blocks.some((b) => b.includes("Skip refs")));
});

test("parseEuropePmcXmlToParagraphs parses JATS XML full text and excludes backmatter references", () => {
  const sampleXml = `
    <article>
      <front><abstract><p>Open access clinical study demonstrating full paper extraction from XML.</p></abstract></front>
      <body>
        <sec><title>Introduction</title><p>Full body paragraph discussing cellular pathways and experimental replication.</p></sec>
      </body>
      <back><ref-list><p>Excluded citation entry.</p></ref-list></back>
    </article>
  `;
  const blocks = parseEuropePmcXmlToParagraphs(sampleXml);
  assert.deepEqual(blocks, [
    "Abstract",
    "Open access clinical study demonstrating full paper extraction from XML.",
    "Introduction",
    "Full body paragraph discussing cellular pathways and experimental replication.",
  ]);
});

test("extractTextFromPdfBuffer decompresses Flate PDF streams into readable paragraphs", async () => {
  const pdfOps = Buffer.from(
    "BT\n/F1 12 Tf 72 720 Td [(1)-500(Intr)10(oduction)]TJ\n0 -24 Td (Self-attention connects every token position across full academic documents without recurrence.)Tj\nET",
    "latin1",
  );
  const compressed = deflateSync(pdfOps);
  const fakePdf = Buffer.concat([
    Buffer.from("%PDF-1.4\n1 0 obj << /Length 999 /Filter /FlateDecode >>\nstream\n", "latin1"),
    compressed,
    Buffer.from("\nendstream\nendobj\n%%EOF", "latin1"),
  ]);

  const extracted = await extractTextFromPdfBuffer(new Uint8Array(fakePdf));
  assert.equal(extracted[0], "1 Introduction");
  assert.match(extracted[1]!, /Self-attention connects every token position/);
});

test("fetchArxivHtmlParagraphs, fetchEuropePmcParagraphs, and fetchPdfForBrowserView handle valid and blocked responses", async () => {
  const arxivHtml = await fetchArxivHtmlParagraphs("1706.03762", async () =>
    new Response(
      `<div class="ltx_abstract"><p class="ltx_p">${"Long abstract sentence ".repeat(3)}</p></div>`.repeat(2),
      { status: 200 },
    ),
  );
  assert.ok(arxivHtml.length >= 2);

  const pmcText = await fetchEuropePmcParagraphs("PMC7094943", async () =>
    new Response(
      `<article><body><sec><title>Methods</title><p>${"Detailed method sentence ".repeat(3)}</p></sec></body></article>`,
      { status: 200 },
    ),
  );
  assert.equal(pmcText[0], "Methods");

  const blobRes = await fetchPdfForBrowserView("https://arxiv.org/pdf/1706.03762.pdf", {
    extractText: false,
    fetchImpl: async () =>
      new Response("%PDF-1.7 test bytes", {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }),
  });
  assert.ok(blobRes?.blobUrl.startsWith("blob:"));
  if (blobRes) URL.revokeObjectURL(blobRes.blobUrl);

  assert.equal(await fetchPdfForBrowserView("http://insecure.example/a.pdf"), null);
});

test("PaperStudioView renders Full Reader button, Desktop Hide Panel toggle, Section TOC strip, and Full PDF chip", () => {
  const html = renderToStaticMarkup(
    <PaperStudioView
      paper={SAMPLE_STUDIO_PAPERS.z_6WG6QNHB!}
      rpc={createMockRpc()}
      onChangePaper={() => {}}
      onOpenExternalPdf={() => {}}
    />,
  );
  assert.match(html, /data-testid="studio-fullscreen-btn"/);
  assert.match(html, /data-testid="studio-inspector-desktop-btn"/);
  assert.match(html, /data-testid="studio-toc-strip"/);
  assert.match(html, /data-testid="studio-read-full-pdf-chip"/);
  assert.match(html, /class="st-sheet-h2"/);
});
