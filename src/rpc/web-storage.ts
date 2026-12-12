import {
  applyRestoredMarksToStudioPaper,
  buildStudioMarksForMilestone,
  makeSpecEventUuid,
  MAX_NOTE_BYTES,
  noteHexDigest,
  specUtcNow,
  utf8ByteLength,
} from "../utils/studioAnnotations.ts";
import { diffMilestonesWithWasm, parseJsonlWithWasm, type WasmParsedJsonlState } from "./wasm-bridge.ts";
import { SAMPLE_STUDIO_PAPERS } from "./mock.ts";
import type { Rpc } from "./rpc.ts";
import {
  ZoteroError,
  type DiffLine,
  type EditedMark,
  type HistoryEvent,
  type Mark,
  type Milestone,
  type MilestoneDiff,
  type ObsidianExportReport,
  type PaperItem,
  type PaperLinkRequest,
  type StudioHighlight,
  type StudioPaperState,
  type StudioStroke,
  type WorkspaceInfo,
} from "./types.ts";

export const WEB_STORAGE_KEY = "scribetrace.web.v1.state";
export const WEB_WORKSPACE_PATH = "browser://localStorage";
const WEB_WORKSPACE_NAME = "Browser Library (localStorage)";

const PDF_IDB_NAME = "scribetrace-web-pdf-cache";
const PDF_IDB_VERSION = 1;
const PDF_IDB_STORE = "pdfs";

export interface WebStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface WebStorageSnapshot {
  version: 1;
  activePaperId: string | null;
  studioByPaper: Record<string, StudioPaperState>;
  notesByPaper: Record<string, string>;
  noteRevisionsByPaper?: Record<string, string[]>;
  milestonesByPaper: Record<string, Milestone[]>;
  snapshotsByKey: Record<string, Mark[]>;
  studioSnapshotsByKey?: Record<string, { highlights: StudioHighlight[]; strokes: StudioStroke[] }>;
  historyByPaper: Record<string, HistoryEvent[]>;
}

export interface WebLocalStorageRpc extends Rpc {
  getActivePaperId(): string | null;
  setActivePaperId(paperId: string | null): void;
  isQuotaExceeded(): boolean;
  clearAllWebData(): void;
}

function safeBrowserLocalStorage(): WebStorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function cloneStudioPaper(paper: StudioPaperState): StudioPaperState {
  return {
    ...paper,
    bodyParagraphs: [...paper.bodyParagraphs],
    highlights: paper.highlights.map((hl) => ({ ...hl })),
    strokes: paper.strokes.map((st) => ({
      ...st,
      points: st.points.map((pt) => ({ ...pt })),
    })),
  };
}

function createSeededSnapshot(seedSample: boolean): WebStorageSnapshot {
  const studioByPaper: Record<string, StudioPaperState> = {};
  let activePaperId: string | null = null;
  const sample = SAMPLE_STUDIO_PAPERS.z_6WG6QNHB;
  if (seedSample && sample) {
    studioByPaper[sample.paperId] = cloneStudioPaper(sample);
    activePaperId = sample.paperId;
  }
  return {
    version: 1,
    activePaperId,
    studioByPaper,
    notesByPaper: {},
    milestonesByPaper: {},
    snapshotsByKey: {},
    historyByPaper: {},
  };
}

function hydrateSnapshot(storage: WebStorageLike | null, seedSample: boolean): WebStorageSnapshot {
  if (!storage) {
    return createSeededSnapshot(seedSample);
  }
  try {
    const raw = storage.getItem(WEB_STORAGE_KEY);
    if (!raw) {
      return createSeededSnapshot(seedSample);
    }
    const parsed = JSON.parse(raw) as Partial<WebStorageSnapshot> | null;
    if (!parsed || parsed.version !== 1 || !parsed.studioByPaper || typeof parsed.studioByPaper !== "object") {
      return createSeededSnapshot(seedSample);
    }
    return {
      version: 1,
      activePaperId: typeof parsed.activePaperId === "string" ? parsed.activePaperId : null,
      studioByPaper: parsed.studioByPaper,
      notesByPaper: parsed.notesByPaper && typeof parsed.notesByPaper === "object" ? parsed.notesByPaper : {},
      milestonesByPaper:
        parsed.milestonesByPaper && typeof parsed.milestonesByPaper === "object" ? parsed.milestonesByPaper : {},
      noteRevisionsByPaper:
        parsed.noteRevisionsByPaper && typeof parsed.noteRevisionsByPaper === "object"
          ? parsed.noteRevisionsByPaper
          : {},
      snapshotsByKey:
        parsed.snapshotsByKey && typeof parsed.snapshotsByKey === "object" ? parsed.snapshotsByKey : {},
      studioSnapshotsByKey:
        parsed.studioSnapshotsByKey && typeof parsed.studioSnapshotsByKey === "object"
          ? parsed.studioSnapshotsByKey
          : {},
      historyByPaper:
        parsed.historyByPaper && typeof parsed.historyByPaper === "object" ? parsed.historyByPaper : {},
    };
  } catch {
    return createSeededSnapshot(seedSample);
  }
}

function buildCommentLineDiff(beforeComment: string | null, afterComment: string | null): DiffLine[] {
  const beforeLines = beforeComment ? beforeComment.split("\n") : [];
  const afterLines = afterComment ? afterComment.split("\n") : [];
  if (beforeLines.join("\n") === afterLines.join("\n")) {
    return beforeLines.map((text) => ({ op: "equal", text }));
  }
  return [
    ...beforeLines.map((text): DiffLine => ({ op: "remove", text })),
    ...afterLines.map((text): DiffLine => ({ op: "add", text })),
  ];
}

export function computeWebMilestoneDiff(
  fromId: string,
  toId: string,
  fromMarks: Mark[],
  toMarks: Mark[],
): MilestoneDiff {
  const fromMap = new Map(fromMarks.map((mark) => [mark.key, mark]));
  const toMap = new Map(toMarks.map((mark) => [mark.key, mark]));

  const added: Mark[] = [];
  const removed: Mark[] = [];
  const edited: EditedMark[] = [];

  for (const [key, mark] of toMap.entries()) {
    const prev = fromMap.get(key);
    if (!prev) {
      added.push(mark);
    } else if (
      prev.text !== mark.text ||
      prev.comment !== mark.comment ||
      prev.color !== mark.color ||
      prev.page_index !== mark.page_index
    ) {
      edited.push({
        key,
        before: prev,
        after: mark,
        noteDiff: buildCommentLineDiff(prev.comment, mark.comment),
      });
    }
  }

  for (const [key, mark] of fromMap.entries()) {
    if (!toMap.has(key)) {
      removed.push(mark);
    }
  }

  return {
    from: fromId,
    to: toId,
    added,
    removed,
    edited,
    noteDiff: [],
  };
}

function studioPaperToItem(paper: StudioPaperState): PaperItem {
  return {
    id: paper.paperId,
    title: paper.title,
    authors: paper.authors ?? undefined,
    year: paper.year ?? undefined,
    marksCount: paper.highlights.length + paper.strokes.length,
    doiDisplay: paper.doi ?? null,
    linkAvailability: {
      doi: paper.doi ? "available" : "no_doi",
      pdf: paper.pdfUrl ? "available" : "no_pdf",
      item: "no_zotero_key",
    },
  };
}

function buildMarkdownExport(paper: StudioPaperState | undefined, title: string, note: string): string {
  const lines = [`# ${paper?.title ?? title}`, ""];
  if (paper?.authors || paper?.year) {
    lines.push(`- Authors: ${paper.authors ?? "Unknown"}${paper.year ? ` (${paper.year})` : ""}`);
  }
  if (paper?.doi) {
    lines.push(`- DOI: ${paper.doi}`);
  }
  lines.push("");
  if (note.trim()) {
    lines.push("## Synthesis Notes", "", note.trim(), "");
  }
  if (paper && paper.highlights.length > 0) {
    lines.push("## Highlights", "");
    for (const hl of paper.highlights) {
      lines.push(`> ${hl.quote}`);
      if (hl.note.trim()) {
        lines.push(`- Note (${hl.color}): ${hl.note.trim()}`);
      }
      lines.push("");
    }
  }
  return lines.join("\n");
}

function triggerBrowserDownload(filename: string, mimeType: string, content: string): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Persistent browser-only `Rpc` adapter backed by `window.localStorage` (+ optional IndexedDB
 * binary PDF blob cache). Designed for the zero-login `github.io` Web Edition.
 */
export function createWebLocalStorageRpc(
  options: { storage?: WebStorageLike; seedSample?: boolean } = {},
): WebLocalStorageRpc {
  const storage = options.storage ?? safeBrowserLocalStorage();
  const seedSample = options.seedSample ?? true;
  let state = hydrateSnapshot(storage, seedSample);
  let quotaExceeded = false;

  const browserWorkspace: WorkspaceInfo = {
    path: WEB_WORKSPACE_PATH,
    name: WEB_WORKSPACE_NAME,
  };

  const persist = () => {
    if (!storage) return;
    try {
      storage.setItem(WEB_STORAGE_KEY, JSON.stringify(state));
      quotaExceeded = false;
    } catch {
      quotaExceeded = true;
    }
  };

  const sortedPapers = (): StudioPaperState[] =>
    Object.values(state.studioByPaper)
      .map(cloneStudioPaper)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return {
    chooseFolder: () => Promise.resolve(browserWorkspace),
    getWorkspace: () => Promise.resolve(browserWorkspace),
    listWorkspaces: () => Promise.resolve([browserWorkspace]),
    switchWorkspace: () => Promise.resolve(browserWorkspace),

    connectZotero: () => Promise.resolve(sortedPapers().map(studioPaperToItem)),

    importMarks: (paperId: string) => {
      const paper = state.studioByPaper[paperId];
      if (!paper) return Promise.resolve({ imported: 0, milestone: null });
      return Promise.resolve({
        imported: paper.highlights.length + paper.strokes.length,
        milestone: state.milestonesByPaper[paperId]?.at(-1)?.id ?? null,
      });
    },

    readHistory: (paperId: string) => Promise.resolve([...(state.historyByPaper[paperId] ?? [])]),

    list_milestones: (paperId: string) => Promise.resolve([...(state.milestonesByPaper[paperId] ?? [])]),

    milestone_diff: async (paperId: string, fromId: string, toId: string) => {
      const history = state.historyByPaper[paperId] ?? [];
      if (history.length > 0) {
        const jsonl = history.map((ev) => JSON.stringify(ev)).join("\n");
        try {
          const wasmDiff = await diffMilestonesWithWasm(jsonl, fromId, toId);
          if (wasmDiff) return wasmDiff;
        } catch (err) {
          // Fall back cleanly if legacy non-UUID events exist; rethrow milestone_missing only when absent from snapshots too.
          if (err instanceof ZoteroError && err.code === "milestone_missing") {
            const hasFrom = Boolean(state.snapshotsByKey[`${paperId}:${fromId}`]);
            const hasTo = Boolean(state.snapshotsByKey[`${paperId}:${toId}`]);
            if (!hasFrom || !hasTo) throw err;
          }
        }
      }
      const fromMarks = state.snapshotsByKey[`${paperId}:${fromId}`] ?? [];
      const toMarks = state.snapshotsByKey[`${paperId}:${toId}`] ?? [];
      return computeWebMilestoneDiff(fromId, toId, fromMarks, toMarks);
    },

    renameMilestone: (paperId: string, milestoneId: string, label: string | null) => {
      const milestones = state.milestonesByPaper[paperId] ?? [];
      const found = milestones.find((item) => item.id === milestoneId);
      if (!found) return Promise.resolve(false);
      found.label = label;
      const history = state.historyByPaper[paperId] ?? [];
      history.push({
        v: 1,
        id: `web-rename-${history.length + 1}`,
        device: "browser-local",
        seq: history.length + 1,
        ts: new Date().toISOString(),
        author: "Web Reader",
        type: "milestone_rename",
        payload: { milestone: milestoneId, label },
      });
      state.historyByPaper[paperId] = history;
      persist();
      return Promise.resolve(true);
    },

    restoreMilestone: (paperId: string, milestoneId: string) => {
      const milestones = state.milestonesByPaper[paperId] ?? [];
      const target = milestones.find((item) => item.id === milestoneId);
      const targetKey = `${paperId}:${milestoneId}`;
      const targetMarks = state.snapshotsByKey[targetKey];
      const currentPaper = state.studioByPaper[paperId];
      if (!target || !targetMarks) {
        return Promise.resolve({
          restored: false,
          beforeRestoreMilestone: null,
          restoredMarks: currentPaper ? buildStudioMarksForMilestone(currentPaper) : [],
        });
      }

      const history = state.historyByPaper[paperId] ?? [];
      const ts = specUtcNow();
      const currentMarks = currentPaper
        ? buildStudioMarksForMilestone(currentPaper)
        : state.snapshotsByKey[`${paperId}:${milestones.at(-1)?.id ?? ""}`] ?? [];
      const lastMarks = milestones.length
        ? state.snapshotsByKey[`${paperId}:${milestones[milestones.length - 1]!.id}`] ?? []
        : [];
      const hasChanges = JSON.stringify(currentMarks) !== JSON.stringify(lastMarks);

      let beforeRestoreMilestone: string | null = null;
      let seq = history.length;
      if (hasChanges) {
        seq += 1;
        beforeRestoreMilestone = makeSpecEventUuid(seq + 1000);
        const beforeUpto: Record<string, number> = seq - 1 > 0 ? { "browser-local": seq - 1 } : {};
        const beforeMs: Milestone = {
          id: beforeRestoreMilestone,
          ts,
          reason: "before_restore",
          label: null,
          upto: beforeUpto,
        };
        milestones.push(beforeMs);
        state.milestonesByPaper[paperId] = milestones;
        state.snapshotsByKey[`${paperId}:${beforeRestoreMilestone}`] = currentMarks.map((m) => ({
          ...m,
        }));
        if (currentPaper) {
          state.studioSnapshotsByKey ??= {};
          state.studioSnapshotsByKey[`${paperId}:${beforeRestoreMilestone}`] = {
            highlights: currentPaper.highlights.map((h) => ({ ...h })),
            strokes: currentPaper.strokes.map((s) => ({
              ...s,
              points: s.points.map((pt) => ({ ...pt })),
            })),
          };
        }
        history.push({
          v: 1,
          id: beforeRestoreMilestone,
          device: "browser-local",
          seq,
          ts,
          author: "Web Reader",
          type: "milestone",
          payload: {
            label: null,
            reason: "before_restore",
            upto: beforeUpto,
          },
        });
      }

      seq += 1;
      history.push({
        v: 1,
        id: makeSpecEventUuid(seq + 2000),
        device: "browser-local",
        seq,
        ts,
        author: "Web Reader",
        type: "milestone_restore",
        payload: {
          milestone: milestoneId,
          seen: { "browser-local": Math.max(1, seq - 1) },
        },
      });
      state.historyByPaper[paperId] = history;

      if (currentPaper) {
        const savedStudio = state.studioSnapshotsByKey?.[targetKey];
        if (savedStudio) {
          state.studioByPaper[paperId] = {
            ...cloneStudioPaper(currentPaper),
            highlights: savedStudio.highlights.map((h) => ({ ...h })),
            strokes: savedStudio.strokes.map((s) => ({
              ...s,
              points: s.points.map((pt) => ({ ...pt })),
            })),
            updatedAt: ts,
          };
        } else {
          state.studioByPaper[paperId] = applyRestoredMarksToStudioPaper(
            currentPaper,
            targetMarks,
            ts,
          );
        }
      }

      persist();
      return Promise.resolve({
        restored: true,
        beforeRestoreMilestone,
        restoredMarks: targetMarks.map((m) => ({ ...m })),
      });
    },

    forgetPaper: (paperId: string) => {
      const hadData =
        Boolean(state.studioByPaper[paperId]) ||
        Boolean(state.notesByPaper[paperId]) ||
        Boolean(state.milestonesByPaper[paperId]?.length);
      delete state.studioByPaper[paperId];
      delete state.notesByPaper[paperId];
      if (state.noteRevisionsByPaper) {
        delete state.noteRevisionsByPaper[paperId];
      }
      delete state.milestonesByPaper[paperId];
      delete state.historyByPaper[paperId];
      for (const key of Object.keys(state.snapshotsByKey)) {
        if (key.startsWith(`${paperId}:`)) {
          delete state.snapshotsByKey[key];
        }
      }
      if (state.studioSnapshotsByKey) {
        for (const key of Object.keys(state.studioSnapshotsByKey)) {
          if (key.startsWith(`${paperId}:`)) {
            delete state.studioSnapshotsByKey[key];
          }
        }
      }
      if (state.activePaperId === paperId) {
        const nextRemaining = sortedPapers()[0];
        state.activePaperId = nextRemaining ? nextRemaining.paperId : null;
      }
      persist();
      void deleteWebPdfBlob(paperId);
      return Promise.resolve(hadData ? 1 : 0);
    },

    checkPurgeCleanup: () => Promise.resolve({ hiddenCount: 0, hiddenFiles: 0 }),
    cleanupPurgedFiles: () => Promise.resolve(0),

    readNote: (paperId: string) => Promise.resolve(state.notesByPaper[paperId] ?? ""),

    saveNote: (paperId: string, content: string) => {
      if (utf8ByteLength(content) > MAX_NOTE_BYTES) {
        return Promise.reject(new ZoteroError("too_large"));
      }
      state.notesByPaper[paperId] = content;
      persist();
      return Promise.resolve();
    },

    readNoteStatus: (paperId: string) => {
      const fresh = storage ? hydrateSnapshot(storage, false) : state;
      const diskContent = fresh.notesByPaper[paperId] ?? state.notesByPaper[paperId] ?? "";
      const localContent = state.notesByPaper[paperId] ?? "";
      const outsideEdit = Boolean(storage && diskContent !== localContent);
      state.notesByPaper[paperId] = diskContent;
      return Promise.resolve({
        content: diskContent,
        outsideEdit,
        hash: noteHexDigest(diskContent),
      });
    },

    saveNoteStatus: (paperId: string, content: string, expectedHash = null) => {
      if (utf8ByteLength(content) > MAX_NOTE_BYTES) {
        return Promise.reject(new ZoteroError("too_large"));
      }
      const fresh = storage ? hydrateSnapshot(storage, false) : state;
      const prevContent = fresh.notesByPaper[paperId] ?? state.notesByPaper[paperId] ?? "";
      const prevHash = noteHexDigest(prevContent);
      const outsideEdit = Boolean(
        expectedHash && prevContent.length > 0 && expectedHash !== prevHash,
      );
      if (outsideEdit) {
        state.noteRevisionsByPaper ??= {};
        const revisions = state.noteRevisionsByPaper[paperId] ?? [];
        revisions.push(prevContent);
        state.noteRevisionsByPaper[paperId] = revisions;
      }
      state.notesByPaper[paperId] = content;
      persist();
      return Promise.resolve({
        hash: noteHexDigest(content),
        outsideEdit,
      });
    },

    exportObsidian: (paperId: string, title: string): Promise<ObsidianExportReport> => {
      const paper = state.studioByPaper[paperId];
      const note = state.notesByPaper[paperId] ?? "";
      const markdown = buildMarkdownExport(paper, title, note);
      triggerBrowserDownload(`${paperId}.md`, "text/markdown;charset=utf-8", markdown);
      return Promise.resolve({
        written: 1,
        skipped: 0,
        targetPath: `browser-download://${paperId}.md`,
      });
    },

    open_external: ({ paperId, target }: PaperLinkRequest) => {
      const paper = state.studioByPaper[paperId];
      if (!paper) return Promise.reject(new ZoteroError("attachment_unresolved"));
      if (target === "doi" && paper.doi) {
        if (typeof window !== "undefined") {
          window.open(`https://doi.org/${encodeURI(paper.doi)}`, "_blank", "noopener,noreferrer");
        }
        return Promise.resolve("opened");
      }
      if (target === "pdf" && paper.pdfUrl) {
        if (typeof window !== "undefined") {
          window.open(paper.pdfUrl, "_blank", "noopener,noreferrer");
        }
        return Promise.resolve("opened");
      }
      return Promise.reject(new ZoteroError(target === "doi" ? "no_doi" : target === "pdf" ? "no_pdf" : "no_zotero_key"));
    },

    openPdfUrl: (url: string) => {
      if (typeof window !== "undefined") {
        window.open(url, "_blank", "noopener,noreferrer");
      }
      return Promise.resolve("opened");
    },

    loadStudioPaper: (paperId: string) => {
      const found = state.studioByPaper[paperId];
      return Promise.resolve(found ? cloneStudioPaper(found) : null);
    },

    saveStudioPaper: (paper: StudioPaperState) => {
      state.studioByPaper[paper.paperId] = cloneStudioPaper(paper);
      state.activePaperId = paper.paperId;
      persist();
      return Promise.resolve();
    },

    listStudioPapers: () => Promise.resolve(sortedPapers()),

    recordStudioMilestone: (paperId: string, _doi: string | null, label: string | null, marks: Mark[]) => {
      const existing = state.milestonesByPaper[paperId] ?? [];
      const history = state.historyByPaper[paperId] ?? [];
      const ts = specUtcNow();
      let seq = history.length;

      for (const mark of marks) {
        seq += 1;
        history.push({
          v: 1,
          id: makeSpecEventUuid(seq),
          device: "browser-local",
          seq,
          ts,
          author: "Web Reader",
          type: "mark_import",
          payload: mark,
        });
      }

      const upto: Record<string, number> = seq > 0 ? { "browser-local": seq } : {};
      seq += 1;
      const msId = makeSpecEventUuid(seq);
      history.push({
        v: 1,
        id: msId,
        device: "browser-local",
        seq,
        ts,
        author: "Web Reader",
        type: "milestone",
        payload: {
          label,
          reason: "manual",
          upto,
        },
      });

      const milestone: Milestone = {
        id: msId,
        ts,
        reason: "manual",
        label,
        upto,
      };

      existing.push(milestone);
      state.milestonesByPaper[paperId] = existing;
      state.historyByPaper[paperId] = history;
      state.snapshotsByKey[`${paperId}:${msId}`] = marks.map((m) => ({ ...m }));
      const liveStudio = state.studioByPaper[paperId];
      if (liveStudio) {
        state.studioSnapshotsByKey ??= {};
        state.studioSnapshotsByKey[`${paperId}:${msId}`] = {
          highlights: liveStudio.highlights.map((h) => ({ ...h })),
          strokes: liveStudio.strokes.map((s) => ({
            ...s,
            points: s.points.map((pt) => ({ ...pt })),
          })),
        };
      }
      persist();
      return Promise.resolve({ imported: marks.length, milestone: msId });
    },

    importJsonlPaper: async (jsonlContent: string, filename?: string) => {
      let parsed: WasmParsedJsonlState | null = null;
      try {
        parsed = await parseJsonlWithWasm(jsonlContent);
      } catch {
        parsed = null;
      }

      if (!parsed) {
        // Graceful TS fallback if WebAssembly is unavailable.
        const events: HistoryEvent[] = [];
        const marksByKey = new Map<string, Mark>();
        const msList: Milestone[] = [];
        const notes: string[] = [];
        let doi: string | null = null;
        for (const line of jsonlContent.split(/\r?\n/)) {
          const t = line.trim();
          if (!t) continue;
          try {
            const obj = JSON.parse(t) as Record<string, unknown>;
            if (obj.type === "mark_import" && obj.payload && typeof obj.payload === "object") {
              events.push(obj as unknown as HistoryEvent);
              const m = obj.payload as Mark;
              marksByKey.set(m.key, m);
            } else if (obj.type === "milestone" && obj.payload && typeof obj.payload === "object") {
              events.push(obj as unknown as HistoryEvent);
              const p = obj.payload as { label?: string | null; reason?: Milestone["reason"]; upto?: Record<string, number> };
              msList.push({
                id: String(obj.id),
                ts: String(obj.ts ?? new Date().toISOString()),
                reason: p.reason ?? "manual",
                label: p.label ?? null,
                upto: p.upto ?? {},
              });
            } else if (obj.type === "paper_metadata" && obj.payload && typeof obj.payload === "object") {
              const p = obj.payload as { doi?: string | null };
              if (p.doi !== undefined) doi = p.doi;
            } else if (obj.type === "note_snapshot" && obj.payload && typeof obj.payload === "object") {
              const p = obj.payload as { markdown?: string };
              if (typeof p.markdown === "string") notes.push(p.markdown);
            }
          } catch {
            // Skip malformed line cleanly.
          }
        }
        parsed = {
          events,
          milestones: msList,
          marks: Array.from(marksByKey.values()),
          doi,
          notes,
          skippedLines: 0,
        };
      }

      if (
        parsed.events.length === 0 &&
        parsed.marks.length === 0 &&
        parsed.notes.length === 0
      ) {
        return null;
      }

      const rawStem = (filename ?? "")
        .replace(/\.scribetrace\.jsonl$/i, "")
        .replace(/\.jsonl$/i, "")
        .replace(/[^A-Za-z0-9_.-]/g, "_")
        .slice(0, 64);
      const paperId =
        rawStem ||
        (parsed.doi
          ? `doi_${parsed.doi.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`
          : `imported_${Date.now().toString(36)}`);

      const basePaper: StudioPaperState = state.studioByPaper[paperId]
        ? cloneStudioPaper(state.studioByPaper[paperId]!)
        : {
            paperId,
            title: parsed.doi ? `Imported archive (${parsed.doi})` : rawStem || "Imported Archive",
            authors: null,
            year: null,
            doi: parsed.doi,
            pdfUrl: null,
            sourceLabel: "Imported .scribetrace.jsonl",
            bodyParagraphs: [
              "Imported from .scribetrace.jsonl archive.",
              ...parsed.marks
                .map((m) => m.text)
                .filter((txt): txt is string => Boolean(txt && txt.trim())),
            ],
            highlights: [],
            strokes: [],
            updatedAt: new Date().toISOString(),
          };

      const hydratedPaper = applyRestoredMarksToStudioPaper(basePaper, parsed.marks);
      state.studioByPaper[paperId] = hydratedPaper;
      state.milestonesByPaper[paperId] = parsed.milestones;
      state.historyByPaper[paperId] = parsed.events;

      // Rebuild per-milestone mark snapshots from imported events so Compare & Restore work immediately.
      for (const ms of parsed.milestones) {
        const msMarks = new Map<string, Mark>();
        for (const ev of parsed.events) {
          if (ev.type === "mark_import" && (ms.upto[ev.device] ?? 0) >= ev.seq) {
            msMarks.set(ev.payload.key, ev.payload);
          }
        }
        state.snapshotsByKey[`${paperId}:${ms.id}`] = Array.from(msMarks.values());
      }

      if (parsed.notes.length > 0) {
        state.notesByPaper[paperId] = parsed.notes[parsed.notes.length - 1]!;
      }

      state.activePaperId = paperId;
      persist();
      return cloneStudioPaper(hydratedPaper);
    },

    getActivePaperId: () => state.activePaperId,

    setActivePaperId: (paperId: string | null) => {
      state.activePaperId = paperId;
      persist();
    },

    isQuotaExceeded: () => quotaExceeded,

    clearAllWebData: () => {
      state = createSeededSnapshot(false);
      storage?.removeItem(WEB_STORAGE_KEY);
      quotaExceeded = false;
    },
  };
}

function openPdfCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(PDF_IDB_NAME, PDF_IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PDF_IDB_STORE)) {
          db.createObjectStore(PDF_IDB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/** Saves a locally dropped PDF binary in browser IndexedDB so reloads can reopen it seamlessly. */
export async function saveWebPdfBlob(paperId: string, blob: Blob): Promise<boolean> {
  const db = await openPdfCacheDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PDF_IDB_STORE, "readwrite");
      tx.objectStore(PDF_IDB_STORE).put(blob, paperId);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

/** Loads a previously dropped PDF binary from browser IndexedDB, or `null` if unavailable. */
export async function loadWebPdfBlob(paperId: string): Promise<Blob | null> {
  const db = await openPdfCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PDF_IDB_STORE, "readonly");
      const req = tx.objectStore(PDF_IDB_STORE).get(paperId);
      req.onsuccess = () => {
        db.close();
        resolve(req.result instanceof Blob ? req.result : null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

/** Deletes a cached local PDF binary from browser IndexedDB when a user forgets a paper. */
export async function deleteWebPdfBlob(paperId: string): Promise<boolean> {
  const db = await openPdfCacheDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PDF_IDB_STORE, "readwrite");
      tx.objectStore(PDF_IDB_STORE).delete(paperId);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}
