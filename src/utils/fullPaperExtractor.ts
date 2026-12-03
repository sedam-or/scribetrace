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

interface PdfToUnicodeCMap {
  keyHexWidth: number;
  map: Map<string, string>;
}

interface PlacedPdfSpan {
  x: number;
  y: number;
  fontSize: number;
  widthEstimate: number;
  text: string;
}

function decodeHexToUtf16Text(hex: string): string {
  const clean = hex.replace(/[^0-9a-fA-F]/g, "");
  if (!clean || clean.length % 2 !== 0) return "";
  if (clean.length === 2) {
    const code = Number.parseInt(clean, 16);
    return code >= 0x20 ? String.fromCharCode(code) : "";
  }
  let out = "";
  for (let i = 0; i + 3 < clean.length; i += 4) {
    const unit = Number.parseInt(clean.slice(i, i + 4), 16);
    if (unit > 0) out += String.fromCharCode(unit);
  }
  return out;
}

function decodePdfLiteralString(raw: string, fontCMap?: PdfToUnicodeCMap | null): string {
  let out = "";
  const byteCMap = fontCMap && fontCMap.keyHexWidth === 2 ? fontCMap.map : null;

  const pushByte = (byteVal: number, literalFallback: string) => {
    if (byteCMap) {
      const key = byteVal.toString(16).toUpperCase().padStart(2, "0");
      const mapped = byteCMap.get(key);
      if (mapped !== undefined) {
        out += mapped;
        return;
      }
    }
    if (byteVal === 0o02 || byteVal === 0o14) out += "fi";
    else if (byteVal === 0o03 || byteVal === 0o15) out += "fl";
    else if (byteVal === 0o13) out += "ff";
    else if (byteVal === 0o16) out += "ffi";
    else if (byteVal === 0o17) out += "ffl";
    else if (literalFallback) out += literalFallback;
    else if (byteVal >= 0x20 && byteVal <= 0x7e) out += String.fromCharCode(byteVal);
  };

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch !== "\\") {
      pushByte(ch.charCodeAt(0) & 0xff, ch);
      continue;
    }
    const next = raw[i + 1];
    if (next === undefined) break;
    i += 1;
    if (next === "n" || next === "r" || next === "t") out += " ";
    else if (next === "(" || next === ")" || next === "\\") pushByte(next.charCodeAt(0), next);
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
      pushByte(Number.parseInt(oct, 8), "");
    } else if (next === "\r" || next === "\n") {
      // Escaped line continuation
    } else {
      pushByte(next.charCodeAt(0) & 0xff, next);
    }
  }
  return out;
}

function decodePdfHexString(rawHex: string, activeCMap?: PdfToUnicodeCMap | null): string {
  const clean = rawHex.replace(/\s+/g, "").toUpperCase();
  if (!clean) return "";

  const step = activeCMap?.keyHexWidth ?? (clean.length % 4 === 0 ? 4 : 2);
  let out = "";
  for (let i = 0; i + step <= clean.length; i += step) {
    const key = clean.slice(i, i + step);
    const mapped = activeCMap?.map.get(key);
    if (mapped !== undefined) {
      out += mapped;
    } else {
      const code = Number.parseInt(key, 16);
      if (code >= 0x20 && code <= 0xffff && !(code >= 0xd800 && code <= 0xdfff)) {
        out += String.fromCharCode(code);
      }
    }
  }
  return out;
}

/**
 * Parses PDF `/ToUnicode` CMap `beginbfchar` and `beginbfrange` sections into lookup entries.
 */
export function parseToUnicodeCMap(cmapText: string): PdfToUnicodeCMap | null {
  if (!cmapText.includes("beginbfchar") && !cmapText.includes("beginbfrange")) {
    return null;
  }

  const map = new Map<string, string>();
  let keyHexWidth = 0;

  for (const section of cmapText.matchAll(/\d+\s+beginbfchar\s+([\s\S]*?)\s+endbfchar/g)) {
    const body = section[1] ?? "";
    for (const pair of body.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const src = pair[1]!.toUpperCase();
      const dst = decodeHexToUtf16Text(pair[2]!);
      if (src.length >= 2 && dst) {
        if (!keyHexWidth) keyHexWidth = src.length;
        map.set(src, dst);
      }
    }
  }

  for (const section of cmapText.matchAll(/\d+\s+beginbfrange\s+([\s\S]*?)\s+endbfrange/g)) {
    const body = section[1] ?? "";
    for (const entry of body.matchAll(
      /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:\[([^\]]+)\]|<([0-9a-fA-F]+)>)/g,
    )) {
      const startHex = entry[1]!.toUpperCase();
      const endHex = entry[2]!.toUpperCase();
      const startCode = Number.parseInt(startHex, 16);
      const endCode = Number.parseInt(endHex, 16);
      const width = startHex.length;
      if (!keyHexWidth) keyHexWidth = width;
      if (!Number.isFinite(startCode) || !Number.isFinite(endCode) || endCode < startCode || endCode - startCode > 512) {
        continue;
      }

      if (entry[3] !== undefined) {
        const targets = [...entry[3].matchAll(/<([0-9a-fA-F]+)>/g)].map((m) => decodeHexToUtf16Text(m[1]!));
        for (let offset = 0; offset <= endCode - startCode && offset < targets.length; offset += 1) {
          const codeHex = (startCode + offset).toString(16).toUpperCase().padStart(width, "0");
          const ch = targets[offset];
          if (ch) map.set(codeHex, ch);
        }
      } else if (entry[4] !== undefined) {
        let targetCode = Number.parseInt(entry[4], 16);
        for (let offset = 0; offset <= endCode - startCode; offset += 1) {
          const codeHex = (startCode + offset).toString(16).toUpperCase().padStart(width, "0");
          const valHex = (targetCode + offset).toString(16).toUpperCase().padStart(entry[4].length, "0");
          const ch = decodeHexToUtf16Text(valHex);
          if (ch) map.set(codeHex, ch);
        }
      }
    }
  }

  return map.size > 0 ? { keyHexWidth: keyHexWidth || 4, map } : null;
}

function mergeCMaps(cmaps: Iterable<PdfToUnicodeCMap>): PdfToUnicodeCMap | null {
  const merged = new Map<string, string>();
  let keyHexWidth = 0;
  for (const cmap of cmaps) {
    if (!keyHexWidth) keyHexWidth = cmap.keyHexWidth;
    for (const [k, v] of cmap.map.entries()) {
      if (!merged.has(k)) merged.set(k, v);
    }
  }
  return merged.size > 0 ? { keyHexWidth: keyHexWidth || 4, map: merged } : null;
}

function resolveFontCMapMappings(
  rawPdfText: string,
  objectCMapByNum: Map<number, PdfToUnicodeCMap>,
): Map<string, PdfToUnicodeCMap> {
  const fontObjToCMapObj = new Map<number, number>();
  for (const m of rawPdfText.matchAll(/(\d+)\s+\d+\s+obj\b([\s\S]{0,900}?)\/ToUnicode\s+(\d+)\s+\d+\s+R/g)) {
    fontObjToCMapObj.set(Number(m[1]), Number(m[3]));
  }

  const fontNameToCMap = new Map<string, PdfToUnicodeCMap>();
  for (const refMatch of rawPdfText.matchAll(/(\/[A-Za-z0-9_+.-]+)\s+(\d+)\s+\d+\s+R/g)) {
    const fontName = refMatch[1]!;
    const targetObj = Number(refMatch[2]);
    const cmapObj = fontObjToCMapObj.get(targetObj) ?? (objectCMapByNum.has(targetObj) ? targetObj : undefined);
    if (cmapObj !== undefined) {
      const resolved = objectCMapByNum.get(cmapObj);
      if (resolved && !fontNameToCMap.has(fontName)) {
        fontNameToCMap.set(fontName, resolved);
      }
    }
  }
  return fontNameToCMap;
}

function parsePdfTextSpans(
  streamText: string,
  fontNameToCMap: Map<string, PdfToUnicodeCMap>,
  fallbackCMap: PdfToUnicodeCMap | null,
): PlacedPdfSpan[] {
  const spans: PlacedPdfSpan[] = [];
  const tokenRegex =
    /(\/[A-Za-z0-9_+.-]+)\s+(-?\d+(?:\.\d+)?)\s+Tf\b|(-?\d+(?:\.\d+)?)\s+TL\b|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+Tm\b|(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(Td|TD)\b|\bT\*\b|\[((?:\((?:\\.|[^\\)])*\)|<[0-9a-fA-F\s]+>|[^()\]])+)\]\s*TJ|\(((?:\\.|[^\\)])*)\)\s*(Tj|'|")|<([0-9a-fA-F\s]+)>\s*(Tj|'|")/g;

  for (const btMatch of streamText.matchAll(/\bBT\b([\s\S]*?)\bET\b/g)) {
    const block = btMatch[1] ?? "";
    let x = 0;
    let y = 0;
    let lineStartX = 0;
    let leading = 12;
    let fontSize = 10;
    let activeFontName = "";

    const pushSpan = (rawText: string) => {
      const cleaned = rawText.replace(/\s+/g, " ");
      if (cleaned.trim().length > 0) {
        const estWidth = Math.max(4, cleaned.length * (fontSize * 0.4));
        spans.push({ x, y, fontSize, widthEstimate: estWidth, text: cleaned });
        x += estWidth;
      }
    };

    for (const m of block.matchAll(tokenRegex)) {
      if (m[1] !== undefined) {
        activeFontName = m[1];
        fontSize = Math.max(5, Math.abs(Number(m[2])) || 10);
      } else if (m[3] !== undefined) {
        leading = Math.abs(Number(m[3])) || 12;
      } else if (m[8] !== undefined && m[9] !== undefined) {
        x = Number(m[8]);
        y = Number(m[9]);
        lineStartX = x;
      } else if (m[10] !== undefined && m[11] !== undefined) {
        const dx = Number(m[10]);
        const dy = Number(m[11]);
        lineStartX += dx;
        x = lineStartX;
        y += dy;
        if (m[12] === "TD" && dy !== 0) {
          leading = Math.abs(dy);
        }
      } else if (m[0] === "T*") {
        x = lineStartX;
        y -= leading;
      } else if (m[13] !== undefined) {
        const fontCMap = fontNameToCMap.get(activeFontName);
        const hexCMap = fontCMap ?? fallbackCMap;
        let lineChunk = "";
        for (const inner of m[13].matchAll(/\(((?:\\.|[^\\)])*)\)|<([0-9a-fA-F\s]+)>|(-?\d+(?:\.\d+)?)/g)) {
          if (inner[1] !== undefined) {
            lineChunk += decodePdfLiteralString(inner[1], fontCMap);
          } else if (inner[2] !== undefined) {
            lineChunk += decodePdfHexString(inner[2], hexCMap);
          } else if (inner[3] !== undefined && Number(inner[3]) < -160) {
            lineChunk += " ";
          }
        }
        pushSpan(lineChunk);
      } else if (m[14] !== undefined) {
        if (m[15] === "'" || m[15] === '"') {
          x = lineStartX;
          y -= leading;
        }
        const fontCMap = fontNameToCMap.get(activeFontName);
        pushSpan(decodePdfLiteralString(m[14], fontCMap));
      } else if (m[16] !== undefined) {
        if (m[17] === "'" || m[17] === '"') {
          x = lineStartX;
          y -= leading;
        }
        const hexCMap = fontNameToCMap.get(activeFontName) ?? fallbackCMap;
        pushSpan(decodePdfHexString(m[16], hexCMap));
      }
    }
  }

  return spans;
}

function mergeSameYSpansToLines(spans: PlacedPdfSpan[]): string[] {
  if (spans.length === 0) return [];
  const yBuckets: PlacedPdfSpan[][] = [];
  const sortedByY = [...spans].sort((a, b) => b.y - a.y || a.x - b.x);
  for (const span of sortedByY) {
    const lastBucket = yBuckets.at(-1);
    if (lastBucket && Math.abs(lastBucket[0]!.y - span.y) <= 2.5) {
      lastBucket.push(span);
    } else {
      yBuckets.push([span]);
    }
  }

  const lines: string[] = [];
  for (const bucket of yBuckets) {
    bucket.sort((a, b) => a.x - b.x);
    let currentX = bucket[0]!.x;
    let currentEnd = bucket[0]!.x + bucket[0]!.widthEstimate;
    let currentText = bucket[0]!.text;
    let avgFont = bucket[0]!.fontSize;

    for (let i = 1; i < bucket.length; i += 1) {
      const next = bucket[i]!;
      const gap = next.x - currentEnd;
      if (gap > Math.max(14, avgFont * 1.3) && next.x - currentX >= 150) {
        const clean = currentText.replace(/\s+/g, " ").trim();
        if (clean) lines.push(clean);
        currentX = next.x;
        currentEnd = next.x + next.widthEstimate;
        currentText = next.text;
        avgFont = next.fontSize;
      } else {
        currentText += (gap > 2.5 && !currentText.endsWith(" ") && !next.text.startsWith(" ") ? " " : "") + next.text;
        currentEnd = Math.max(currentEnd, next.x + next.widthEstimate);
      }
    }
    const clean = currentText.replace(/\s+/g, " ").trim();
    if (clean) lines.push(clean);
  }
  return lines;
}

function detectRightColumnMarginX(spans: PlacedPdfSpan[]): number | null {
  if (spans.length < 6) return null;
  const minX = Math.min(...spans.map((s) => s.x));
  const candidates = spans.filter((s) => s.x >= minX + 140);
  if (candidates.length < 3) return null;

  let bestCenter: number | null = null;
  let bestScore = 0;

  for (const cand of candidates) {
    const rightGroup = spans.filter((s) => Math.abs(s.x - cand.x) <= 10);
    const distinctRightY = new Set(rightGroup.map((s) => Math.round(s.y / 3)));
    if (distinctRightY.size < 3) continue;

    const gutterX = cand.x - 10;
    const leftGroup = spans.filter((s) => s.x < gutterX - 24);
    const distinctLeftY = new Set(leftGroup.map((s) => Math.round(s.y / 3)));
    if (distinctLeftY.size < 3) continue;

    let sharedRows = 0;
    for (const ly of distinctLeftY) {
      if (distinctRightY.has(ly) || distinctRightY.has(ly - 1) || distinctRightY.has(ly + 1)) {
        sharedRows += 1;
      }
    }
    if (sharedRows < 2) continue;

    const score = distinctRightY.size + distinctLeftY.size + sharedRows;
    if (score > bestScore) {
      bestScore = score;
      bestCenter = Math.min(...rightGroup.map((s) => s.x));
    }
  }

  return bestCenter;
}

function orderPageSpansToLines(spans: PlacedPdfSpan[]): string[] {
  if (spans.length === 0) return [];

  const rightMarginX = detectRightColumnMarginX(spans);
  if (rightMarginX !== null) {
    const minX = Math.min(...spans.map((s) => s.x));
    const gutterX = rightMarginX - 8;
    const rightSpans = spans.filter((s) => s.x >= gutterX);
    const rightTopY = Math.max(...rightSpans.map((s) => s.y));

    const headerWide = spans.filter(
      (s) =>
        s.x < gutterX &&
        s.y > rightTopY + 8 &&
        (s.x + s.widthEstimate > gutterX + 15 || s.x > minX + 28),
    );
    const headerSet = new Set(headerWide);
    const leftSpans = spans.filter((s) => !headerSet.has(s) && s.x < gutterX);

    return [
      ...mergeSameYSpansToLines(headerWide),
      ...mergeSameYSpansToLines(leftSpans),
      ...mergeSameYSpansToLines(rightSpans),
    ];
  }

  return mergeSameYSpansToLines(spans);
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
 * without external dependencies (`DecompressionStream`), supporting `/ToUnicode` CMaps
 * (`beginbfchar`/`beginbfrange`), CID hex strings, and coordinate-ordered multi-column pages.
 */
export async function extractTextFromPdfBuffer(bytes: Uint8Array): Promise<string[]> {
  const decoder = new TextDecoder("latin1");
  const rawLatin = decoder.decode(bytes);
  const objectCMapByNum = new Map<number, PdfToUnicodeCMap>();
  const pageStreams: string[] = [];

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

    const headerWindow = rawLatin.slice(Math.max(0, streamIdx - 240), streamIdx);
    const objNumMatch = [...headerWindow.matchAll(/(\d+)\s+\d+\s+obj\b/g)].at(-1);
    const objNum = objNumMatch ? Number(objNumMatch[1]) : inspectedStreams + 10_000;

    cursor = endIdx + 9;
    inspectedStreams += 1;

    let trimEnd = endIdx;
    while (trimEnd > dataStart && (rawLatin[trimEnd - 1] === "\n" || rawLatin[trimEnd - 1] === "\r")) {
      trimEnd -= 1;
    }
    const streamSlice = bytes.subarray(dataStart, trimEnd);
    if (streamSlice.byteLength === 0 || streamSlice.byteLength > 1_000_000) continue;

    let candidate = "";
    const directSlice = decoder.decode(streamSlice);
    if (
      directSlice.includes("beginbfchar") ||
      directSlice.includes("beginbfrange") ||
      (directSlice.includes("BT") && (directSlice.includes("Tj") || directSlice.includes("TJ")))
    ) {
      candidate = directSlice;
    } else if (streamSlice[0] === 0x78) {
      const inflated = await tryDecompressStream(streamSlice, "deflate");
      if (inflated) {
        const decoded = decoder.decode(inflated);
        if (
          decoded.includes("beginbfchar") ||
          decoded.includes("beginbfrange") ||
          (decoded.includes("BT") && (decoded.includes("Tj") || decoded.includes("TJ")))
        ) {
          candidate = decoded;
        }
      }
    }

    if (!candidate) continue;

    const cmap = parseToUnicodeCMap(candidate);
    if (cmap) {
      objectCMapByNum.set(objNum, cmap);
    }
    if (candidate.includes("BT") && (candidate.includes("Tj") || candidate.includes("TJ"))) {
      pageStreams.push(candidate);
    }
  }

  const fontNameToCMap = resolveFontCMapMappings(rawLatin, objectCMapByNum);
  const fallbackCMap = mergeCMaps(objectCMapByNum.values());
  const allLines: string[] = [];

  for (const streamText of pageStreams) {
    const spans = parsePdfTextSpans(streamText, fontNameToCMap, fallbackCMap);
    allLines.push(...orderPageSpansToLines(spans));
    if (allLines.length >= 2500) break;
  }

  return mergePdfLinesIntoParagraphs(allLines);
}
