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
  parseToUnicodeCMap,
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

test("extractTextFromPdfBuffer decompresses Flate PDF streams and keeps bracket citations intact", async () => {
  const pdfOps = Buffer.from(
    "BT\n/F1 12 Tf 72 720 Td [(1)-500(Intr)10(oduction)]TJ\n0 -24 Td [(Self-attention connects [13] and gated) -220 (layers across full documents.)]TJ\nET",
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
  assert.match(extracted[1]!, /Self-attention connects \[13\] and gated layers across full documents/);
});

test("parseToUnicodeCMap and extractTextFromPdfBuffer decode CID hex glyphs and sort two-column PDF pages", async () => {
  const cmapText = `
    /CIDInit /ProcSet findresource begin
    2 beginbfchar
    <0001> <0020>
    <0002> <00660069>
    endbfchar
    2 beginbfrange
    <0010> <0012> <0041>
    <0020> <0022> [<0061> <0062> <0063>]
    endbfrange
    endcmap
  `;
  const parsedCMap = parseToUnicodeCMap(cmapText);
  assert.ok(parsedCMap);
  assert.equal(parsedCMap.map.get("0002"), "fi");
  assert.equal(parsedCMap.map.get("0012"), "C");
  assert.equal(parsedCMap.map.get("0021"), "b");

  // Full CID ToUnicode CMap for phrase "Results from 2 columns"
  const fullPhrase = "Results across all methods demonstrate reliable accuracy gains on real benchmarks.";
  const cmapEntries: string[] = [];
  let hexPayload = "";
  for (let i = 0; i < fullPhrase.length; i += 1) {
    const glyphHex = (i + 1).toString(16).toUpperCase().padStart(4, "0");
    const unicodeHex = fullPhrase.charCodeAt(i).toString(16).toUpperCase().padStart(4, "0");
    cmapEntries.push(`<${glyphHex}> <${unicodeHex}>`);
    hexPayload += glyphHex;
  }
  const cidCMap = deflateSync(
    Buffer.from(`${cmapEntries.length} beginbfchar\n${cmapEntries.join("\n")}\nendbfchar`, "latin1"),
  );

  // Two-column interleaved stream: wide header at y=740, left column at x=54, right column at x=312
  const twoColStream = deflateSync(
    Buffer.from(
      [
        "BT /F2 14 Tf 1 0 0 1 120 740 Tm (Multi-Column Paper Benchmark Title For Testing)Tj ET",
        "BT /F1 10 Tf 1 0 0 1 54 680 Tm (1 Introduction)Tj ET",
        "BT /F1 10 Tf 1 0 0 1 312 680 Tm (2 Experimental Setup)Tj ET",
        "BT /F1 10 Tf 1 0 0 1 54 660 Tm (Left column first paragraph explains motivation clearly.)Tj ET",
        "BT /F1 10 Tf 1 0 0 1 312 660 Tm (Right column begins after finishing the left column.)Tj ET",
        "BT /F1 10 Tf 1 0 0 1 54 640 Tm (Left column continues directly down to the bottom margin.)Tj ET",
        `BT /C1 10 Tf 1 0 0 1 312 640 Tm <${hexPayload}>Tj ET`,
      ].join("\n"),
      "latin1",
    ),
  );

  const twoColPdf = Buffer.concat([
    Buffer.from("1 0 obj << /Type /Font /ToUnicode 2 0 R >> endobj\n", "latin1"),
    Buffer.from("3 0 obj << /Resources << /Font << /C1 1 0 R >> >> >> endobj\n", "latin1"),
    Buffer.from("2 0 obj << /Filter /FlateDecode >>\nstream\n", "latin1"),
    cidCMap,
    Buffer.from("\nendstream\nendobj\n", "latin1"),
    Buffer.from("4 0 obj << /Filter /FlateDecode >>\nstream\n", "latin1"),
    twoColStream,
    Buffer.from("\nendstream\nendobj\n%%EOF", "latin1"),
  ]);

  const extracted = await extractTextFromPdfBuffer(new Uint8Array(twoColPdf));
  const joined = extracted.join("\n");
  assert.match(joined, /Multi-Column Paper Benchmark Title For Testing/);
  assert.match(joined, /Results across all methods demonstrate reliable accuracy gains on real benchmarks\./);
  const idxIntro = joined.indexOf("1 Introduction");
  const idxLeftCont = joined.indexOf("Left column continues directly down");
  const idxRightHead = joined.indexOf("2 Experimental Setup");
  assert.ok(idxIntro >= 0 && idxLeftCont > idxIntro && idxRightHead > idxLeftCont, `Expected left column before right column, got:\n${joined}`);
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
