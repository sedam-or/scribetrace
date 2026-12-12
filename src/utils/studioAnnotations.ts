import type {
  Mark,
  StudioHighlight,
  StudioHighlightColor,
  StudioPaperState,
} from "../rpc/types.ts";

export interface TextSegment {
  text: string;
  start: number;
  end: number;
  highlight: StudioHighlight | null;
}

const COLOR_HEX_MAP: Readonly<Record<string, string>> = {
  yellow: "#ffd400",
  green: "#2b8a3e",
  red: "#c92a2a",
};

/** Maps a highlight color name or hex code to a spec-compliant `#rrggbb` hex value. */
export function studioHighlightColorHex(color: string | null | undefined): string {
  if (!color) return "#ffd400";
  const lower = color.trim().toLowerCase();
  if (COLOR_HEX_MAP[lower]) return COLOR_HEX_MAP[lower]!;
  if (/^#[0-9a-f]{6}$/i.test(lower)) return lower;
  return "#ffd400";
}

/** Sanitizes an identifier to a safe ASCII mark key (`<= 128` chars per `spec/FORMAT.md`). */
export function sanitizeMarkKey(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 118);
  return cleaned || "mark_item";
}

/** Resolves effective `[start, end)` bounds for a highlight inside `paragraphText`. */
export function resolveHighlightRange(
  paragraphText: string,
  paragraphIndex: number,
  highlight: StudioHighlight,
): { start: number; end: number } | null {
  const len = paragraphText.length;
  if (len === 0) return null;

  if (
    typeof highlight.paragraphIndex === "number" &&
    highlight.paragraphIndex === paragraphIndex &&
    typeof highlight.startOffset === "number" &&
    typeof highlight.endOffset === "number"
  ) {
    const start = Math.max(0, Math.min(len, highlight.startOffset));
    const end = Math.max(start, Math.min(len, highlight.endOffset));
    if (end > start) return { start, end };
  }

  // Fallback for legacy highlights saved without character offsets (only when paragraphIndex matches or is unset).
  if (
    highlight.paragraphIndex === undefined ||
    highlight.paragraphIndex === null ||
    highlight.paragraphIndex === paragraphIndex
  ) {
    const idx = highlight.quote ? paragraphText.indexOf(highlight.quote) : -1;
    if (idx !== -1) {
      return { start: idx, end: idx + highlight.quote.length };
    }
  }

  return null;
}

/** Splits a plain paragraph string into contiguous highlighted & unhighlighted JSX-ready segments. */
export function splitParagraphSegments(
  paragraphText: string,
  paragraphIndex: number,
  highlights: StudioHighlight[],
): TextSegment[] {
  if (!paragraphText) return [];

  const located = highlights
    .map((highlight) => {
      const range = resolveHighlightRange(paragraphText, paragraphIndex, highlight);
      return range ? { highlight, ...range } : null;
    })
    .filter((item): item is { highlight: StudioHighlight; start: number; end: number } => item !== null)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (located.length === 0) {
    return [{ text: paragraphText, start: 0, end: paragraphText.length, highlight: null }];
  }

  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const item of located) {
    if (item.end <= cursor) continue;
    const effectiveStart = Math.max(cursor, item.start);
    if (effectiveStart > cursor) {
      segments.push({
        text: paragraphText.slice(cursor, effectiveStart),
        start: cursor,
        end: effectiveStart,
        highlight: null,
      });
    }
    if (item.end > effectiveStart) {
      segments.push({
        text: paragraphText.slice(effectiveStart, item.end),
        start: effectiveStart,
        end: item.end,
        highlight: item.highlight,
      });
      cursor = item.end;
    }
  }

  if (cursor < paragraphText.length) {
    segments.push({
      text: paragraphText.slice(cursor),
      start: cursor,
      end: paragraphText.length,
      highlight: null,
    });
  }

  return segments;
}

/** Converts Studio highlights and ink strokes into spec-valid `Mark` objects for JSONL milestones. */
export function buildStudioMarksForMilestone(paper: StudioPaperState): Mark[] {
  const hlMarks: Mark[] = paper.highlights.map((hl) => ({
    key: sanitizeMarkKey(`st_hl_${hl.id}`),
    kind: "highlight",
    text: hl.quote.slice(0, 8000) || null,
    comment: hl.note.trim() ? hl.note.trim() : null,
    color: studioHighlightColorHex(hl.color),
    page_index: Math.max(0, (hl.page || 1) - 1),
    added: hl.ts,
    modified: null,
  }));

  const inkMarks: Mark[] = paper.strokes.map((stroke) => ({
    key: sanitizeMarkKey(`st_ink_${stroke.id}`),
    kind: "ink",
    text: `Freehand ink stroke (${stroke.points.length} points)`,
    comment: null,
    color: studioHighlightColorHex(stroke.color),
    page_index: 0,
    added: paper.updatedAt,
    modified: null,
  }));

  return [...hlMarks, ...inkMarks];
}

export function makeSpecEventUuid(seq: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `00000000-0000-4000-8000-${seq.toString(16).padStart(12, "0")}`;
}

export function specUtcNow(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Formats all Studio annotations & notes into clean `.scribetrace.jsonl` lines for browser download. */
export function buildStudioJsonlExport(paper: StudioPaperState, noteText: string): string {
  const now = specUtcNow();
  const device = "studio-local";
  const marks = buildStudioMarksForMilestone(paper);
  const events: Array<Record<string, unknown>> = [];
  let seq = 1;

  for (const mark of marks) {
    events.push({
      v: 1,
      id: makeSpecEventUuid(seq),
      device,
      seq,
      ts: mark.added ?? now,
      author: "Me",
      type: "mark_import",
      payload: mark,
    });
    seq += 1;
  }

  if (paper.doi) {
    events.push({
      v: 1,
      id: makeSpecEventUuid(seq),
      device,
      seq,
      ts: now,
      author: "Me",
      type: "paper_metadata",
      payload: { doi: paper.doi, pdf_key: null },
    });
    seq += 1;
  }

  if (noteText.trim()) {
    events.push({
      v: 1,
      id: makeSpecEventUuid(seq),
      device,
      seq,
      ts: now,
      author: "Me",
      type: "note_snapshot",
      payload: { markdown: noteText },
    });
    seq += 1;
  }

  events.push({
    v: 1,
    id: makeSpecEventUuid(seq),
    device,
    seq,
    ts: now,
    author: "Me",
    type: "milestone",
    payload: {
      label: "Reading Studio snapshot",
      reason: "manual",
      upto: { [device]: seq - 1 },
    },
  });

  return events.map((ev) => JSON.stringify(ev)).join("\n") + "\n";
}

export function normalizeHighlightColor(color: string): StudioHighlightColor {
  const lower = color.trim().toLowerCase();
  if (lower === "green" || lower === "red") return lower;
  return "yellow";
}

export const MAX_NOTE_BYTES = 512 * 1024;

export function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).length;
  }
  return text.length;
}

/** Deterministic zero-dependency note digest used to detect concurrent external edits. */
export function noteHexDigest(text: string): string {
  const bytes =
    typeof TextEncoder !== "undefined"
      ? new TextEncoder().encode(text)
      : Array.from(text, (ch) => ch.charCodeAt(0) & 0xff);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i] ?? 0;
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = (Math.imul(h2, 0x85ebca6b) ^ b) >>> 0;
  }
  return `${bytes.length.toString(16)}-${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

function mapMarkColorToStudio(color: string | null | undefined): StudioHighlightColor {
  const lower = (color ?? "").trim().toLowerCase();
  if (lower === "#2b8a3e" || lower === "green") return "green";
  if (lower === "#c92a2a" || lower === "red") return "red";
  return "yellow";
}

/** Synchronizes live Studio highlights and strokes to match restored milestone marks. */
export function applyRestoredMarksToStudioPaper(
  paper: StudioPaperState,
  restoredMarks: Mark[],
  now = specUtcNow(),
): StudioPaperState {
  const restoredKeys = new Set(restoredMarks.map((m) => m.key));
  const nextHighlights: StudioHighlight[] = paper.highlights
    .filter((hl) => restoredKeys.has(sanitizeMarkKey(`st_hl_${hl.id}`)) || restoredKeys.has(hl.id))
    .map((hl) => ({ ...hl }));

  const nextStrokes = paper.strokes
    .filter((st) => restoredKeys.has(sanitizeMarkKey(`st_ink_${st.id}`)) || restoredKeys.has(st.id))
    .map((st) => ({ ...st, points: st.points.map((pt) => ({ ...pt })) }));

  for (const mark of restoredMarks) {
    if (mark.kind === "ink") continue;
    const exists = nextHighlights.some(
      (hl) => sanitizeMarkKey(`st_hl_${hl.id}`) === mark.key || hl.id === mark.key,
    );
    if (!exists) {
      nextHighlights.push({
        id: mark.key.startsWith("st_hl_") ? mark.key.slice(6) : mark.key,
        page: (mark.page_index ?? 0) + 1,
        color: mapMarkColorToStudio(mark.color),
        quote: mark.text ?? "",
        note: mark.comment ?? "",
        ts: mark.added ?? now,
        paragraphIndex: null,
        startOffset: null,
        endOffset: null,
      });
    }
  }

  return {
    ...paper,
    bodyParagraphs: [...paper.bodyParagraphs],
    highlights: nextHighlights,
    strokes: nextStrokes,
    updatedAt: now,
  };
}
