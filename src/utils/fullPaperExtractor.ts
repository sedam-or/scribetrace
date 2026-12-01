/**
 * Zero-dependency full-text paper extractors for Web Studio & Desktop fallback:
 * 1. arXiv LaTeXML HTML (`https://arxiv.org/html/<id>`)
 * 2. Europe PMC JATS XML (`https://www.ebi.ac.uk/europepmc/webservices/rest/<pmcid>/fullTextXML`)
 * 3. Raw PDF Flate/BT text stream extractor (via native `DecompressionStream`)
 * 4. Plain-text heading classifier & section outline builder (zero DOM-offset drift)
 */

const MAX_EXTRACTED_PARAGRAPHS = 240;
const MAX_TOTAL_CHARS = 180_000;

const STANDARD_SECTION_HEADINGS = new Set([
  "abstract",
  "introduction",
  "background",
  "related work",
  "preliminaries",
  "methods",
  "methodology",
  "approach",
  "model architecture",
  "architecture",
  "experiments",
  "experimental setup",
  "evaluation",
  "results",
  "discussion",
  "limitations",
  "conclusion",
  "conclusions",
  "acknowledgments",
  "acknowledgements",
  "appendix",
  "references",
]);

export interface SectionOutlineItem {
  paragraphIndex: number;
  label: string;
  level: 2 | 3;
}

/**
 * Classifies whether a plain-text paragraph represents a paper section heading.
 * Uses pure text matching so paragraph strings retain 1-to-1 character offsets with highlights.
 */
export function classifySectionHeading(raw: string): { isHeading: boolean; level: 2 | 3 } {
  const text = raw.trim();
  if (!text || text.length > 100) return { isHeading: false, level: 2 };
  if (/[.!?]$/.test(text)) return { isHeading: false, level: 2 };

  const lower = text.toLowerCase();
  if (STANDARD_SECTION_HEADINGS.has(lower)) {
    return { isHeading: true, level: 2 };
  }

  const numbered = text.match(/^(\d+(?:\.\d+)*|[A-Z](?:\.\d+)+)\.?\s+[A-Z0-9"']/);
  if (numbered?.[1]) {
    const words = text.split(/\s+/);
    if (words.length <= 12) {
      return {
        isHeading: true,
        level: numbered[1].includes(".") ? 3 : 2,
      };
    }
  }

  return { isHeading: false, level: 2 };
}

/** Builds a navigable section outline from `bodyParagraphs`. */
export function extractSectionOutline(paragraphs: string[]): SectionOutlineItem[] {
  const items: SectionOutlineItem[] = [];
  paragraphs.forEach((paragraph, paragraphIndex) => {
    const cls = classifySectionHeading(paragraph);
    if (cls.isHeading) {
      items.push({
        paragraphIndex,
        label: paragraph.trim(),
        level: cls.level,
      });
    }
  });
  return items;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&ndash;/gi, "–")
    .replace(/&mdash;/gi, "—")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

function cleanLatexAltText(tex: string): string {
  return decodeHtmlEntities(tex)
    .replace(/\\sqrt\{((?:[^{}]|\{[^{}]*\})+)\}/g, (_m, inner: string) => `sqrt(${inner.replace(/[{}]/g, "")})`)
    .replace(/\\frac\{((?:[^{}]|\{[^{}]*\})+)\}\{((?:[^{}]|\{[^{}]*\})+)\}/g, (_m, a: string, b: string) =>
      `(${a.replace(/[{}]/g, "")})/(${b.replace(/[{}]/g, "")})`,
    )
    .replace(/\\(?:times|cdot)/g, "×")
    .replace(/\\leq/g, "<=")
    .replace(/\\geq/g, ">=")
    .replace(/\\approx/g, "≈")
    .replace(/\\(?:mathrm|mathbf|mathit|text|operatorname)\{([^{}]+)\}/g, "$1")
    .replace(/[{}]/g, "")
    .replace(/\\([a-zA-Z]+)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function stripMarkupToPlainText(fragment: string): string {
  const withInlineMath = fragment.replace(
    /<math[^>]*\balttext="([^"]*)"[^>]*>[\s\S]*?<\/math>/gi,
    (_m, alt: string) => ` ${cleanLatexAltText(alt)} `,
  );
  const withoutTags = withInlineMath
    .replace(/<math[\s\S]*?<\/math>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return decodeHtmlEntities(withoutTags)
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function clampParagraphs(list: string[]): string[] {
  const out: string[] = [];
  let totalChars = 0;
  for (const item of list) {
    const clean = item.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    if (out.length >= MAX_EXTRACTED_PARAGRAPHS || totalChars + clean.length > MAX_TOTAL_CHARS) {
      break;
    }
    out.push(clean);
    totalChars += clean.length;
  }
  return out;
}

/**
 * Parses LaTeXML HTML served by `https://arxiv.org/html/<id>` into clean plain-text headings and paragraphs.
 */
export function parseArxivHtmlToParagraphs(html: string): string[] {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, "")
    .replace(/<section\b[^>]*class="[^"]*ltx_bibliography[^"]*"[\s\S]*?<\/section>/gi, "");

  const blocks: string[] = [];

  const abstractMatch = cleaned.match(/<div\b[^>]*class="[^"]*ltx_abstract[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  if (abstractMatch?.[1]) {
    blocks.push("Abstract");
    for (const pMatch of abstractMatch[1].matchAll(/<p\b[^>]*class="[^"]*ltx_p[^"]*"[^>]*>([\s\S]*?)<\/p>/gi)) {
      const txt = stripMarkupToPlainText(pMatch[1] ?? "");
      if (txt.length >= 20) blocks.push(txt);
    }
  }

  const bodySource = abstractMatch?.[0] ? cleaned.replace(abstractMatch[0], "") : cleaned;
  const blockRegex =
    /<(h[2-4])\b[^>]*class="[^"]*ltx_title[^"]*"[^>]*>([\s\S]*?)<\/\1>|<p\b[^>]*class="[^"]*ltx_p[^"]*"[^>]*>([\s\S]*?)<\/p>|<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/gi;

  for (const match of bodySource.matchAll(blockRegex)) {
    if (match[2] !== undefined) {
      const heading = stripMarkupToPlainText(match[2]).replace(/\s+/g, " ").trim();
      if (heading && !/^references$/i.test(heading) && !/instructions for reporting errors/i.test(heading)) {
        blocks.push(heading);
      }
    } else if (match[3] !== undefined) {
      const para = stripMarkupToPlainText(match[3]);
      if (para.length >= 24) blocks.push(para);
    } else if (match[4] !== undefined) {
      const caption = stripMarkupToPlainText(match[4]);
      if (caption.length >= 24) blocks.push(caption);
    }
  }

  return clampParagraphs(blocks);
}

/**
 * Parses JATS XML from Europe PMC (`fullTextXML`) into clean plain-text headings and paragraphs.
 */
export function parseEuropePmcXmlToParagraphs(xml: string): string[] {
  const withoutRefs = xml
    .replace(/<back\b[\s\S]*?<\/back>/gi, "")
    .replace(/<ref-list\b[\s\S]*?<\/ref-list>/gi, "")
    .replace(/<table-wrap\b[\s\S]*?<\/table-wrap>/gi, "");

  const blocks: string[] = [];

  const abstractMatch = withoutRefs.match(/<abstract\b[^>]*>([\s\S]*?)<\/abstract>/i);
  if (abstractMatch?.[1]) {
    blocks.push("Abstract");
    for (const p of abstractMatch[1].matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
      const txt = stripMarkupToPlainText(p[1] ?? "");
      if (txt.length >= 20) blocks.push(txt);
    }
  }

  const bodyMatch = withoutRefs.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  if (bodyMatch?.[1]) {
    for (const m of bodyMatch[1].matchAll(/<title\b[^>]*>([\s\S]*?)<\/title>|<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
      if (m[1] !== undefined) {
        const heading = stripMarkupToPlainText(m[1]);
        if (heading) blocks.push(heading);
      } else if (m[2] !== undefined) {
        const para = stripMarkupToPlainText(m[2]);
        if (para.length >= 24) blocks.push(para);
      }
    }
  }

  return clampParagraphs(blocks);
}

async function tryDecompressStream(rawBytes: Uint8Array, format: "deflate" | "deflate-raw"): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === "undefined") return null;
  try {
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    const sliceCopy = new Uint8Array(rawBytes.byteLength);
    sliceCopy.set(rawBytes);
    void writer.write(sliceCopy).then(() => writer.close()).catch(() => {});
    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
        if (total > 2_000_000) break;
      }
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  } catch {
    return null;
  }
}

function decodePdfLiteralString(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === undefined) break;
    i += 1;
    if (next === "n") out += " ";
    else if (next === "r") out += " ";
    else if (next === "t") out += " ";
    else if (next === "(" || next === ")" || next === "\\") out += next;
    else if (next >= "0" && next <= "7") {
      let oct = next;
      if (raw[i + 1] && raw[i + 1]! >= "0" && raw[i + 1]! <= "7") {
        oct += raw[i + 1]!;
        i += 1;
        if (raw[i + 1] && raw[i + 1]! >= "0" && raw[i + 1]! <= "7") {
          oct += raw[i + 1]!;
          i += 1;
        }
      }
      const code = Number.parseInt(oct, 8);
      if (code === 0o02 || code === 0o14) out += "fi";
      else if (code === 0o03 || code === 0o15) out += "fl";
      else if (code === 0o13) out += "ff";
      else if (code === 0o16) out += "ffi";
      else if (code === 0o17) out += "ffl";
      else if (code >= 0x20 && code <= 0x7e) out += String.fromCharCode(code);
    } else if (next === "\r" || next === "\n") {
      // Escaped line continuation
    } else {
      out += next;
    }
  }
  return out;
}

function parsePdfTextOperators(streamText: string): string[] {
  const lines: string[] = [];
  let currentLine = "";

  const pushLine = () => {
    const trimmed = currentLine.replace(/\s+/g, " ").trim();
    if (trimmed.length > 0) lines.push(trimmed);
    currentLine = "";
  };

  for (const btMatch of streamText.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) {
    const block = btMatch[1] ?? "";
    for (const opMatch of block.matchAll(/\[((?:\\.|[^\]])*)\]\s*TJ|\(((?:\\.|[^\\)])*)\)\s*(?:Tj|'|")|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(?:Td|TD)\b/g)) {
      if (opMatch[1] !== undefined) {
        for (const token of opMatch[1].matchAll(/\(((?:\\.|[^\\)])*)\)|(-?\d+(?:\.\d+)?)/g)) {
          if (token[1] !== undefined) {
            currentLine += decodePdfLiteralString(token[1]);
          } else if (token[2] !== undefined && Number(token[2]) < -160) {
            currentLine += " ";
          }
        }
      } else if (opMatch[2] !== undefined) {
        currentLine += `${decodePdfLiteralString(opMatch[2])} `;
      } else if (opMatch[4] !== undefined) {
        const dy = Math.abs(Number(opMatch[4]));
        if (dy > 5) {
          pushLine();
        } else {
          currentLine += " ";
        }
      }
    }
    pushLine();
  }

  return lines;
}

function mergePdfLinesIntoParagraphs(lines: string[]): string[] {
  const paragraphs: string[] = [];
  let buffer = "";

  const flush = () => {
    const clean = buffer.replace(/\s+/g, " ").trim();
    if (clean.length >= 24 || classifySectionHeading(clean).isHeading) {
      paragraphs.push(clean);
    }
    buffer = "";
  };

  for (const line of lines) {
    if (classifySectionHeading(line).isHeading) {
      flush();
      paragraphs.push(line);
      continue;
    }
    if (!buffer) {
      buffer = line;
    } else if (buffer.endsWith("-") && /^[a-z]/.test(line)) {
      buffer = `${buffer.slice(0, -1)}${line}`;
    } else {
      buffer = `${buffer} ${line}`;
    }
    if (buffer.length >= 420 && /[.!?]["']?$/.test(buffer)) {
      flush();
    }
  }
  flush();
  return clampParagraphs(paragraphs);
}

/**
 * Extracts readable paragraphs from an uncompressed or Flate-compressed PDF `Uint8Array`
 * without external dependencies (`DecompressionStream`).
 */
export async function extractTextFromPdfBuffer(bytes: Uint8Array): Promise<string[]> {
  const decoder = new TextDecoder("latin1");
  const rawLatin = decoder.decode(bytes);
  const allLines: string[] = [];

  let cursor = 0;
  let inspectedStreams = 0;
  const maxStreams = 2500;

  while (inspectedStreams < maxStreams) {
    const streamIdx = rawLatin.indexOf("stream", cursor);
    if (streamIdx < 0) break;
    let dataStart = streamIdx + 6;
    if (rawLatin[dataStart] === "\r" && rawLatin[dataStart + 1] === "\n") dataStart += 2;
    else if (rawLatin[dataStart] === "\n" || rawLatin[dataStart] === "\r") dataStart += 1;
    else {
      cursor = streamIdx + 6;
      continue;
    }

    const endIdx = rawLatin.indexOf("endstream", dataStart);
    if (endIdx < 0) break;
    cursor = endIdx + 9;
    inspectedStreams += 1;

    let trimEnd = endIdx;
    while (trimEnd > dataStart && (rawLatin[trimEnd - 1] === "\n" || rawLatin[trimEnd - 1] === "\r")) {
      trimEnd -= 1;
    }
    const streamSlice = bytes.subarray(dataStart, trimEnd);
    if (streamSlice.byteLength === 0 || streamSlice.byteLength > 1_000_000) continue;

    let textCandidate = "";
    const directSlice = decoder.decode(streamSlice);
    if (directSlice.includes("BT") && (directSlice.includes("Tj") || directSlice.includes("TJ"))) {
      textCandidate = directSlice;
    } else {
      const header = streamSlice[0];
      if (header === 0x78) {
        const inflated = await tryDecompressStream(streamSlice, "deflate");
        if (inflated) {
          const decoded = decoder.decode(inflated);
          if (decoded.includes("BT") && (decoded.includes("Tj") || decoded.includes("TJ"))) {
            textCandidate = decoded;
          }
        }
      }
    }

    if (textCandidate) {
      allLines.push(...parsePdfTextOperators(textCandidate));
      if (allLines.length >= 2000) break;
    }
  }

  return mergePdfLinesIntoParagraphs(allLines);
}
