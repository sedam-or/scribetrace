import { useEffect, useState, type ChangeEvent, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

import type { ViewState } from "../model.ts";
import type { Rpc } from "../rpc/rpc.ts";
import {
  ZoteroError,
  type ObsidianExportReport,
  type PaperItem,
  type PaperLinkKind,
  type RestoreReport,
  type StudioHighlight,
  type StudioHighlightColor,
  type StudioPaperState,
  type StudioStroke,
} from "../rpc/types.ts";
import { t } from "../strings.ts";
import { formatQuoteWithPreset, type QuotePreset } from "../utils/quotes.ts";
import {
  applyRestoredMarksToStudioPaper,
  buildStudioJsonlExport,
  buildStudioMarksForMilestone,
  normalizeHighlightColor,
} from "../utils/studioAnnotations.ts";
import { HistoryPanel } from "../HistoryPanel.tsx";
import { Button } from "./Button.tsx";
import { MilestoneTimeline } from "./MilestoneTimeline.tsx";
import {
  StudioPaperSurface,
  type PendingSelectionSlice,
  type StudioSurfaceMode,
  type StudioToolMode,
} from "./StudioPaperSurface.tsx";
import { ToastNotice } from "./ToastNotice.tsx";

export type StudioInspectorTab = "marks" | "notes" | "history" | "paper";

const INK_SWATCHES = [
  { id: "terracotta", hex: "#B54A32", label: "Terracotta ink" },
  { id: "forest", hex: "#1F6E4A", label: "Forest green ink" },
  { id: "cobalt", hex: "#1D4ED8", label: "Cobalt blue ink" },
  { id: "charcoal", hex: "#1C1917", label: "Charcoal ink" },
] as const;

export interface PaperStudioViewProps {
  paper: StudioPaperState;
  zoteroPaper?: PaperItem | null;
  rpc?: Rpc;
  hasWorkspace?: boolean;
  onRequestWorkspace?: () => Promise<boolean>;
  localPdfUrl?: string | null;
  onChangePaper: (next: StudioPaperState) => void;
  onUploadLocalPdf?: (event: ChangeEvent<HTMLInputElement>) => void;
  onOpenExternalPdf?: (url: string) => Promise<void> | void;
  onOpenZoteroLink?: (paperId: string, kind: PaperLinkKind) => Promise<void>;
  onImportZoteroMarks?: (paperId: string) => void;
  onMilestoneSaved?: () => void;
  onSurfaceModeChange?: (mode: StudioSurfaceMode) => void;
  surfaceModeOverride?: { mode: StudioSurfaceMode; nonce: number } | null;
  loadingPdf?: boolean;
  onBack?: () => void;
  backLabel?: string;
}

export function PaperStudioView({
  paper,
  zoteroPaper,
  rpc,
  hasWorkspace = true,
  onRequestWorkspace,
  localPdfUrl = null,
  onChangePaper,
  onUploadLocalPdf,
  onOpenExternalPdf,
  onOpenZoteroLink,
  onImportZoteroMarks,
  onMilestoneSaved,
  onSurfaceModeChange,
  surfaceModeOverride = null,
  loadingPdf = false,
  onBack,
  backLabel,
}: PaperStudioViewProps) {
  const [surfaceMode, setSurfaceMode] = useState<StudioSurfaceMode>("reader");
  const [toolMode, setToolMode] = useState<StudioToolMode>("highlight");
  const [inkColor, setInkColor] = useState<string>(INK_SWATCHES[0].hex);
  const [inkWidth, setInkWidth] = useState<number>(2.4);
  const [inspectorTab, setInspectorTab] = useState<StudioInspectorTab>("marks");
  const [inspectorOpenMobile, setInspectorOpenMobile] = useState<boolean>(false);
  const [inspectorVisibleDesktop, setInspectorVisibleDesktop] = useState<boolean>(true);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [inspectorWidth, setInspectorWidth] = useState<number>(380);
  const [colorFilter, setColorFilter] = useState<"all" | StudioHighlightColor>("all");
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(null);
  const [manualQuoteDraft, setManualQuoteDraft] = useState("");
  const [quotePreset, setQuotePreset] = useState<QuotePreset>("obsidian");
  const [noteText, setNoteText] = useState("");
  const [noteHash, setNoteHash] = useState<string | null>(null);
  const [noteOutsideEdit, setNoteOutsideEdit] = useState(false);
  const [noteTooLargeError, setNoteTooLargeError] = useState(false);
  const [milestoneLabel, setMilestoneLabel] = useState("");
  const [milestoneKey, setMilestoneKey] = useState(0);
  const [showRawHistory, setShowRawHistory] = useState(false);
  const [rawHistoryState, setRawHistoryState] = useState<ViewState>({ kind: "idle" });
  const [confirmForget, setConfirmForget] = useState(false);
  const [savingMilestone, setSavingMilestone] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setConfirmForget(false);
    setShowRawHistory(false);
    setActiveHighlightId(null);
    setNoteOutsideEdit(false);
    setNoteTooLargeError(false);
    let cancelled = false;
    if (rpc?.readNoteStatus) {
      void rpc.readNoteStatus(paper.paperId).then((loaded) => {
        if (!cancelled) {
          setNoteText(loaded.content);
          setNoteHash(loaded.hash);
          setNoteOutsideEdit(loaded.outsideEdit);
        }
      });
    } else if (rpc?.readNote) {
      void rpc.readNote(paper.paperId).then((loaded) => {
        if (!cancelled) {
          setNoteText(loaded);
          setNoteHash(null);
        }
      });
    } else {
      setNoteText("");
      setNoteHash(null);
    }
    return () => { cancelled = true; };
  }, [paper.paperId, rpc]);

  const updateSurfaceMode = (mode: StudioSurfaceMode) => {
    setSurfaceMode(mode);
    onSurfaceModeChange?.(mode);
  };

  useEffect(() => {
    if (!surfaceModeOverride) return;
    setSurfaceMode(surfaceModeOverride.mode);
    onSurfaceModeChange?.(surfaceModeOverride.mode);
  }, [surfaceModeOverride, onSurfaceModeChange]);

  useEffect(() => {
    if (!isFullscreen || typeof window === "undefined") return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsFullscreen(false);
        setInspectorVisibleDesktop(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen]);

  const quotePaperMeta: PaperItem = zoteroPaper ?? {
    id: paper.paperId,
    title: paper.title,
    authors: paper.authors ?? undefined,
    year: paper.year ?? undefined,
    marksCount: paper.highlights.length,
    doiDisplay: paper.doi ?? null,
    linkAvailability: {
      doi: paper.doi ? "available" : "no_doi",
      pdf: paper.pdfUrl ? "available" : "no_pdf",
      item: "no_zotero_key",
    },
  };

  const commitPaperUpdate = (patch: Partial<StudioPaperState>) => {
    const next: StudioPaperState = {
      ...paper,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    onChangePaper(next);
  };

  const handleAddHighlights = (
    slices: PendingSelectionSlice[],
    color: StudioHighlightColor,
    note = "",
  ): string | undefined => {
    const now = new Date().toISOString();
    const created: StudioHighlight[] = slices.map((slice, idx) => ({
      id: `hl_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      page: 1,
      color,
      quote: slice.quote,
      note,
      ts: now,
      paragraphIndex: slice.paragraphIndex,
      startOffset: slice.startOffset,
      endOffset: slice.endOffset,
    }));
    const firstId = created[0]?.id;
    commitPaperUpdate({ highlights: [...paper.highlights, ...created] });
    if (firstId) setActiveHighlightId(firstId);
    setNotice(t("studio.highlight.saved"));
    return firstId;
  };

  const handleUpdateHighlightColor = (id: string, color: StudioHighlightColor) => {
    commitPaperUpdate({
      highlights: paper.highlights.map((h) => (h.id === id ? { ...h, color } : h)),
    });
  };

  const handleUpdateHighlightNote = (id: string, note: string) => {
    commitPaperUpdate({
      highlights: paper.highlights.map((h) => (h.id === id ? { ...h, note } : h)),
    });
  };

  const handleDeleteHighlight = (id: string) => {
    commitPaperUpdate({
      highlights: paper.highlights.filter((h) => h.id !== id),
    });
    if (activeHighlightId === id) setActiveHighlightId(null);
    setNotice(t("studio.highlight.deleted"));
  };

  const handleAddManualMark = () => {
    const trimmed = manualQuoteDraft.trim();
    if (!trimmed) return;
    const hl: StudioHighlight = {
      id: `hl_note_${Date.now().toString(36)}`,
      page: 1,
      color: "yellow",
      quote: trimmed,
      note: "",
      ts: new Date().toISOString(),
      paragraphIndex: null,
      startOffset: null,
      endOffset: null,
    };
    commitPaperUpdate({ highlights: [...paper.highlights, hl] });
    setManualQuoteDraft("");
    setActiveHighlightId(hl.id);
    setNotice(t("studio.highlight.saved"));
  };

  const handleAddStroke = (stroke: StudioStroke) => {
    commitPaperUpdate({ strokes: [...paper.strokes, stroke] });
  };

  const handleUndoStroke = () => {
    if (paper.strokes.length === 0) return;
    commitPaperUpdate({ strokes: paper.strokes.slice(0, -1) });
  };

  const handleClearStrokes = () => {
    if (paper.strokes.length === 0) return;
    commitPaperUpdate({ strokes: [] });
  };

  const handleCopyQuote = async (hl: StudioHighlight) => {
    const formatted = formatQuoteWithPreset(quotePaperMeta, hl.quote, hl.page, quotePreset);
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(formatted);
    }
    setNotice(t("quote.copy.done"));
  };

  const handleSaveNotes = async () => {
    if (!rpc?.saveNoteStatus && !rpc?.saveNote) return;
    setNoteTooLargeError(false);
    try {
      if (rpc.saveNoteStatus) {
        const res = await rpc.saveNoteStatus(paper.paperId, noteText, noteHash);
        setNoteHash(res.hash);
        if (res.outsideEdit) setNoteOutsideEdit(true);
      } else if (rpc.saveNote) {
        await rpc.saveNote(paper.paperId, noteText);
      }
      setNotice(t("notes.saved"));
    } catch (error) {
      if (error instanceof ZoteroError && error.code === "too_large") {
        setNoteTooLargeError(true);
        return;
      }
      throw error;
    }
  };

  const handleMilestoneRestored = (report: RestoreReport) => {
    if (!report.restored) return;
    if (rpc?.loadStudioPaper) {
      void rpc.loadStudioPaper(paper.paperId).then((reloaded) => {
        onChangePaper(
          reloaded ?? applyRestoredMarksToStudioPaper(paper, report.restoredMarks),
        );
      });
    } else {
      onChangePaper(applyRestoredMarksToStudioPaper(paper, report.restoredMarks));
    }
    setNotice(t("history.restore.done"));
  };

  const handleSaveMilestone = async () => {
    if (!rpc?.recordStudioMilestone) {
      handleDownloadJsonl();
      return;
    }
    setSavingMilestone(true);
    try {
      let ready = hasWorkspace;
      if (!ready && onRequestWorkspace) {
        ready = await onRequestWorkspace();
      }
      if (!ready) {
        handleDownloadJsonl();
        return;
      }
      if (rpc.saveStudioPaper) {
        await rpc.saveStudioPaper(paper);
      }
      const marks = buildStudioMarksForMilestone(paper);
      const cleanLabel = milestoneLabel.trim() || null;
      await rpc.recordStudioMilestone(
        paper.paperId,
        paper.doi ?? null,
        cleanLabel,
        marks,
      );
      setMilestoneLabel("");
      setMilestoneKey((k) => k + 1);
      setNotice(t("studio.milestone.saved"));
      onMilestoneSaved?.();
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      setNotice(t("error.generic", { detail }));
    } finally {
      setSavingMilestone(false);
    }
  };

  const handleDownloadJsonl = () => {
    const content = buildStudioJsonlExport(paper, noteText);
    if (typeof document !== "undefined") {
      const blob = new Blob([content], { type: "application/x-ndjson" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${paper.paperId}.scribetrace.jsonl`;
      anchor.click();
      URL.revokeObjectURL(url);
    }
    setNotice(t("studio.jsonl.downloaded"));
  };

  const handleExportObsidian = async () => {
    if (!rpc?.exportObsidian) return;
    const report: ObsidianExportReport | null = await rpc.exportObsidian(paper.paperId, paper.title);
    if (!report) return;
    setNotice(
      report.skipped > 0
        ? t("obsidian.export.skipped", { count: report.skipped })
        : t("obsidian.export.done", { count: report.written, folder: report.targetPath }),
    );
  };

  const handleForget = async () => {
    if (!rpc?.forgetPaper) return;
    await rpc.forgetPaper(paper.paperId);
    setConfirmForget(false);
    setNoteText("");
    onChangePaper({ ...paper, highlights: [], strokes: [] });
    setMilestoneKey((k) => k + 1);
    setNotice(t("forget.done", { paper: paper.title }));
  };

  const handleToggleRawHistory = async () => {
    if (showRawHistory) {
      setShowRawHistory(false);
      return;
    }
    setShowRawHistory(true);
    if (!rpc) return;
    setRawHistoryState({ kind: "busy" });
    try {
      const events = await rpc.readHistory(paper.paperId);
      setRawHistoryState({ kind: "done", imported: 0, events });
    } catch (e) {
      setRawHistoryState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  };

  const handleSplitterPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = inspectorWidth;
    const onMove = (moveEvent: globalThis.PointerEvent) => {
      const next = Math.min(540, Math.max(280, startWidth - (moveEvent.clientX - startX)));
      setInspectorWidth(next);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleSplitterKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setInspectorWidth((w) => Math.min(540, w + 24));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setInspectorWidth((w) => Math.max(280, w - 24));
    }
  };

  const filteredHighlights = colorFilter === "all"
    ? paper.highlights
    : paper.highlights.filter((h) => normalizeHighlightColor(h.color) === colorFilter);

  const splitStyle = { "--st-inspector-width": `${inspectorWidth}px` } as CSSProperties;

  return (
    <section
      className={`st-studio-root ${inspectorOpenMobile ? "mobile-inspector-open" : ""} ${!inspectorVisibleDesktop ? "desktop-inspector-hidden" : ""} ${isFullscreen ? "is-fullscreen" : ""} ${surfaceMode === "pdf" ? "is-pdf-mode" : ""}`.trim()}
      style={splitStyle}
      data-testid="paper-studio-view"
    >
      {/* Top Studio Bar */}
      <div className="st-studio-bar" role="toolbar" aria-label={t("studio.toolbar.aria")}>
        <div className="st-studio-bar-left">
          {onBack && (
            <Button
              size="small"
              variant="secondary"
              onClick={onBack}
              data-testid="studio-back-btn"
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10 3.5L5.5 8L10 12.5" />
              </svg>
              {backLabel ?? t("app.sidebar.back")}
            </Button>
          )}
          <div className="st-studio-mode-pills" role="group" aria-label={t("studio.surface.aria")}>
            <button
              type="button"
              className={`st-tool-pill ${surfaceMode === "reader" ? "is-active" : ""}`.trim()}
              onClick={() => updateSurfaceMode("reader")}
              data-testid="studio-mode-reader"
            >
              {t("web.mode.reflow")}
            </button>
            <button
              type="button"
              className={`st-tool-pill ${surfaceMode === "pdf" ? "is-active" : ""}`.trim()}
              onClick={() => updateSurfaceMode("pdf")}
              data-testid="studio-mode-pdf"
            >
              {t("web.mode.pdf")}
            </button>
          </div>
          {isFullscreen && (
            <span className="st-fullscreen-paper-title" title={paper.title}>
              {paper.title}
            </span>
          )}
        </div>

        <div className="st-studio-bar-center">
          {surfaceMode === "reader" && (
            <>
              <div className="st-studio-mode-pills" role="group" aria-label={t("studio.tools.aria")}>
                <button
                  type="button"
                  className={`st-tool-pill ${toolMode === "highlight" ? "is-active" : ""}`.trim()}
                  onClick={() => setToolMode("highlight")}
                  data-testid="studio-tool-highlight"
                >
                  {t("studio.tool.highlight")}
                </button>
                <button
                  type="button"
                  className={`st-tool-pill ${toolMode === "ink" ? "is-active" : ""}`.trim()}
                  onClick={() => setToolMode("ink")}
                  data-testid="studio-tool-ink"
                >
                  {t("studio.tool.ink")}
                </button>
              </div>

              {toolMode === "ink" && (
                <div className="st-ink-controls" role="group" aria-label={t("studio.ink.options")}>
                  {INK_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.id}
                      type="button"
                      className={`st-ink-swatch ${inkColor === swatch.hex ? "is-active" : ""}`.trim()}
                      style={{ backgroundColor: swatch.hex }}
                      aria-label={swatch.label}
                      onClick={() => setInkColor(swatch.hex)}
                    />
                  ))}
                  <Button
                    size="small"
                    variant="ghost"
                    onClick={() => setInkWidth((w) => (w < 3 ? 4 : 2.2))}
                  >
                    {inkWidth < 3 ? t("studio.ink.fine") : t("studio.ink.bold")}
                  </Button>
                  <Button
                    size="small"
                    variant="secondary"
                    onClick={handleUndoStroke}
                    disabled={paper.strokes.length === 0}
                    data-testid="studio-ink-undo-btn"
                  >
                    {t("studio.ink.undo")}
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        <div className="st-studio-bar-right">
          {paper.pdfUrl && onOpenExternalPdf && (
            <Button
              size="small"
              variant="secondary"
              onClick={() => void onOpenExternalPdf(paper.pdfUrl!)}
              data-testid="studio-open-pdf-btn"
            >
              {t("paper.open_pdf_direct")}
            </Button>
          )}
          <Button
            type="button"
            size="small"
            variant={isFullscreen ? "primary" : "secondary"}
            onClick={() => {
              const next = !isFullscreen;
              setIsFullscreen(next);
              setInspectorVisibleDesktop(!next);
              if (next) setInspectorOpenMobile(false);
            }}
            data-testid="studio-fullscreen-btn"
          >
            {isFullscreen ? t("studio.fullscreen.exit") : t("studio.fullscreen.enter")}
          </Button>
          <Button
            type="button"
            size="small"
            variant="secondary"
            className="st-desktop-inspector-btn"
            onClick={() => {
              setInspectorVisibleDesktop((prev) => {
                const next = !prev;
                if (next && isFullscreen) setIsFullscreen(false);
                return next;
              });
            }}
            data-testid="studio-inspector-desktop-btn"
          >
            {inspectorVisibleDesktop
              ? t("studio.inspector.hide")
              : t("studio.inspector.show", { count: paper.highlights.length })}
          </Button>
          <Button
            size="small"
            variant="accent"
            onClick={() => void handleSaveMilestone()}
            disabled={savingMilestone}
            data-testid="studio-save-milestone-btn"
          >
            {t("studio.milestone.save")}
          </Button>
          <Button
            size="small"
            variant="secondary"
            className="st-mobile-inspector-btn"
            onClick={() => setInspectorOpenMobile((v) => !v)}
            data-testid="studio-inspector-toggle-btn"
          >
            {inspectorOpenMobile ? t("studio.view.paper") : t("studio.view.panel", { count: paper.highlights.length })}
          </Button>
        </div>
      </div>

      {notice && (
        <div className="st-studio-toast-wrap">
          <ToastNotice message={notice} visible onDismiss={() => setNotice(null)} />
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="st-studio-split">
        <div className="st-studio-canvas-pane">
          <StudioPaperSurface
            paper={paper}
            surfaceMode={surfaceMode}
            toolMode={toolMode}
            inkColor={inkColor}
            inkWidth={inkWidth}
            localPdfUrl={localPdfUrl}
            activeHighlightId={activeHighlightId}
            onAddHighlights={handleAddHighlights}
            onUpdateHighlightColor={handleUpdateHighlightColor}
            onDeleteHighlight={handleDeleteHighlight}
            onSelectHighlightForNote={(hlId) => {
              setActiveHighlightId(hlId);
              setInspectorTab("marks");
              setInspectorOpenMobile(true);
            }}
            onCopyHighlightQuote={(hl) => void handleCopyQuote(hl)}
            onAddStroke={handleAddStroke}
            onUploadLocalPdf={(event) => onUploadLocalPdf?.(event)}
            onOpenExternalPdf={
              paper.pdfUrl && onOpenExternalPdf ? () => void onOpenExternalPdf(paper.pdfUrl!) : undefined
            }
            loadingPdf={loadingPdf}
            onSwitchToPdf={() => updateSurfaceMode("pdf")}
            onSwitchToReader={() => updateSurfaceMode("reader")}
          />
        </div>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t("studio.splitter.aria")}
          aria-valuemin={280}
          aria-valuemax={540}
          aria-valuenow={inspectorWidth}
          tabIndex={0}
          className="st-pane-resizer st-studio-resizer"
          onPointerDown={handleSplitterPointerDown}
          onKeyDown={handleSplitterKeyDown}
        />

        {/* Right 4-Tab Studio Inspector */}
        <aside className="st-studio-inspector" aria-label={t("studio.inspector.aria")}>
          <div className="st-inspector-tabs" role="tablist">
            {(
              [
                { id: "marks", label: t("studio.tab.marks", { count: paper.highlights.length }) },
                { id: "notes", label: t("studio.tab.notes") },
                { id: "history", label: t("studio.tab.history") },
                { id: "paper", label: t("studio.tab.paper") },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={inspectorTab === tab.id}
                className={`st-inspector-tab ${inspectorTab === tab.id ? "is-active" : ""}`.trim()}
                onClick={() => setInspectorTab(tab.id)}
                data-testid={`studio-tab-${tab.id}`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="st-inspector-body">
            {inspectorTab === "marks" && (
              <div className="st-inspector-section" data-testid="studio-panel-marks">
                <div className="st-filter-row">
                  <div className="st-filter-pills">
                    {(["all", "yellow", "green", "red"] as const).map((filter) => (
                      <button
                        key={filter}
                        type="button"
                        className={`st-filter-pill ${colorFilter === filter ? "is-active" : ""}`.trim()}
                        onClick={() => setColorFilter(filter)}
                      >
                        {filter === "all"
                          ? t("studio.filter.all")
                          : filter === "yellow"
                            ? t("studio.filter.yellow")
                            : filter === "green"
                              ? t("studio.filter.green")
                              : t("studio.filter.red")}
                      </button>
                    ))}
                  </div>
                  <select
                    className="st-select st-select-compact"
                    aria-label={t("quote.preset.label")}
                    value={quotePreset}
                    onChange={(event) => setQuotePreset(event.currentTarget.value as QuotePreset)}
                  >
                    <option value="obsidian">{t("quote.preset.obsidian")}</option>
                    <option value="pandoc">{t("quote.preset.pandoc")}</option>
                    <option value="plain">{t("quote.preset.plain")}</option>
                  </select>
                </div>

                {paper.strokes.length > 0 && (
                  <div className="st-ink-summary">
                    <span>
                      {paper.strokes.length === 1
                        ? t("studio.ink.count.one")
                        : t("studio.ink.count", { count: paper.strokes.length })}
                    </span>
                    <div className="st-ink-summary-actions">
                      <Button size="small" variant="ghost" onClick={handleUndoStroke}>
                        {t("studio.ink.undo")}
                      </Button>
                      <Button size="small" variant="ghost" onClick={handleClearStrokes}>
                        {t("studio.ink.clear")}
                      </Button>
                    </div>
                  </div>
                )}

                {filteredHighlights.length === 0 ? (
                  <p className="st-inspector-empty">{t("studio.marks.empty")}</p>
                ) : (
                  <ul className="st-highlight-cards">
                    {filteredHighlights.map((hl) => {
                      const hlColor = normalizeHighlightColor(hl.color);
                      return (
                        <li
                          key={hl.id}
                          className={`st-highlight-card is-${hlColor} ${activeHighlightId === hl.id ? "is-focused" : ""}`.trim()}
                        >
                          <blockquote className="st-highlight-quote">“{hl.quote}”</blockquote>
                          <textarea
                            className="st-highlight-note-input"
                            rows={2}
                            value={hl.note}
                            placeholder={t("studio.highlight.note_placeholder")}
                            onChange={(event) => handleUpdateHighlightNote(hl.id, event.currentTarget.value)}
                            aria-label={t("studio.highlight.note_placeholder")}
                          />
                          <div className="st-highlight-card-footer">
                            <span className="st-highlight-page">p. {hl.page}</span>
                            <div className="st-highlight-card-actions">
                              <Button size="small" variant="ghost" onClick={() => void handleCopyQuote(hl)}>
                                {t("studio.popover.copy")}
                              </Button>
                              <Button size="small" variant="ghost" onClick={() => handleDeleteHighlight(hl.id)}>
                                {t("studio.popover.delete")}
                              </Button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <form
                  className="st-manual-mark-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    handleAddManualMark();
                  }}
                >
                  <input
                    type="text"
                    className="st-input"
                    value={manualQuoteDraft}
                    onChange={(event) => setManualQuoteDraft(event.currentTarget.value)}
                    placeholder={t("web.mark.placeholder")}
                    aria-label={t("web.mark.placeholder")}
                  />
                  <Button type="submit" size="small" variant="secondary">
                    {t("web.mark.add")}
                  </Button>
                </form>
              </div>
            )}

            {inspectorTab === "notes" && (
              <div className="st-inspector-section" data-testid="studio-panel-notes">
                <div className="st-notes-header">
                  <h2>{t("notes.title")}</h2>
                  {(rpc?.saveNoteStatus || rpc?.saveNote) && (
                    <Button size="small" variant="accent" onClick={() => void handleSaveNotes()}>
                      {t("notes.save.action")}
                    </Button>
                  )}
                </div>
                {noteOutsideEdit && (
                  <p className="st-note-alert is-warning" role="status" data-testid="note-outside-edit-notice">
                    {t("notes.outside_edit")}
                  </p>
                )}
                {noteTooLargeError && (
                  <p className="st-note-alert is-error" role="alert" data-testid="note-too-large-error">
                    {t("notes.too_large", { limit: "512 KB" })}
                  </p>
                )}
                <textarea
                  className="st-notes-textarea"
                  rows={12}
                  value={noteText}
                  onChange={(event) => {
                    setNoteText(event.currentTarget.value);
                    if (noteTooLargeError) setNoteTooLargeError(false);
                  }}
                  placeholder={t("notes.placeholder")}
                />
              </div>
            )}

            {inspectorTab === "history" && (
              <div className="st-inspector-section" data-testid="studio-panel-history">
                <div className="st-studio-milestone-box">
                  <input
                    type="text"
                    className="st-input"
                    value={milestoneLabel}
                    onChange={(event) => setMilestoneLabel(event.currentTarget.value)}
                    placeholder={t("studio.milestone.label_placeholder")}
                    aria-label={t("studio.milestone.label_placeholder")}
                  />
                  <div className="st-studio-milestone-btns">
                    <Button
                      size="small"
                      variant="accent"
                      onClick={() => void handleSaveMilestone()}
                      disabled={savingMilestone}
                    >
                      {t("studio.milestone.save")}
                    </Button>
                    <Button size="small" variant="secondary" onClick={handleDownloadJsonl}>
                      {t("web.export.jsonl")}
                    </Button>
                  </div>
                </div>

                {rpc?.list_milestones && (
                  <>
                    <div className="st-studio-history-toggle">
                      <Button size="small" variant="ghost" onClick={() => void handleToggleRawHistory()}>
                        {showRawHistory ? t("history.timeline.open") : t("history.events.open")}
                      </Button>
                    </div>
                    {showRawHistory ? (
                      <HistoryPanel state={rawHistoryState} />
                    ) : (
                      <MilestoneTimeline
                        key={`${paper.paperId}-${milestoneKey}`}
                        rpc={rpc}
                        paperId={paper.paperId}
                        paperTitle={paper.title}
                        onRestored={handleMilestoneRestored}
                      />
                    )}
                  </>
                )}
              </div>
            )}

            {inspectorTab === "paper" && (
              <div className="st-inspector-section" data-testid="studio-panel-paper">
                <div className="st-studio-sync-group">
                  <span className="st-action-group-label">{t("paper.actions.reading")}</span>
                  <div className="st-studio-action-stack">
                    {onUploadLocalPdf && (
                      <label className="st-btn st-btn-secondary st-btn-sm st-pdf-upload-label">
                        {t("web.drop.label")}
                        <input
                          type="file"
                          accept="application/pdf,.pdf"
                          onChange={(event) => {
                            onUploadLocalPdf(event);
                            setSurfaceMode("pdf");
                          }}
                          className="st-sr-only-input"
                        />
                      </label>
                    )}
                    {paper.pdfUrl && onOpenExternalPdf && (
                      <Button size="small" variant="accent" onClick={() => void onOpenExternalPdf(paper.pdfUrl!)}>
                        {t("paper.open_pdf_direct")}
                      </Button>
                    )}
                    {zoteroPaper && onOpenZoteroLink && (
                      <>
                        <Button
                          size="small"
                          variant="secondary"
                          disabled={zoteroPaper.linkAvailability.doi !== "available"}
                          onClick={() => void onOpenZoteroLink(zoteroPaper.id, "doi")}
                        >
                          {t("paper.open_doi")}
                        </Button>
                        <Button
                          size="small"
                          variant="secondary"
                          disabled={zoteroPaper.linkAvailability.pdf !== "available"}
                          onClick={() => void onOpenZoteroLink(zoteroPaper.id, "zotero_pdf")}
                        >
                          {t("paper.open_pdf_zotero")}
                        </Button>
                        <Button
                          size="small"
                          variant="secondary"
                          disabled={zoteroPaper.linkAvailability.item !== "available"}
                          onClick={() => void onOpenZoteroLink(zoteroPaper.id, "zotero_select")}
                        >
                          {t("paper.show_zotero")}
                        </Button>
                      </>
                    )}
                    {zoteroPaper && onImportZoteroMarks && (
                      <Button
                        size="small"
                        variant="secondary"
                        disabled={zoteroPaper.linkAvailability.pdf !== "available"}
                        onClick={() => onImportZoteroMarks(zoteroPaper.id)}
                      >
                        {t("papers.import.action")}
                      </Button>
                    )}
                  </div>
                </div>

                {(rpc?.exportObsidian || rpc?.forgetPaper) && (
                  <div className="st-studio-sync-group">
                    <span className="st-action-group-label">{t("paper.actions.history")}</span>
                    <div className="st-studio-action-stack">
                      {rpc?.exportObsidian && (
                        <>
                          <Button size="small" variant="secondary" onClick={() => void handleExportObsidian()}>
                            {t("obsidian.export.action")}
                          </Button>
                          <p className="st-field-hint" data-testid="obsidian-oneway-hint">
                            {t("obsidian.export.oneway")}
                          </p>
                        </>
                      )}
                      {rpc?.forgetPaper && !confirmForget && (
                        <Button size="small" variant="destructive" onClick={() => setConfirmForget(true)}>
                          {t("forget.action")}
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                {confirmForget && rpc?.forgetPaper && (
                  <section className="st-forget-confirm" role="alertdialog" aria-labelledby="studio-forget-title">
                    <h2 id="studio-forget-title">{t("forget.confirm.title")}</h2>
                    <p>{t("forget.confirm.body", { paper: paper.title })}</p>
                    <div className="st-forget-confirm-actions">
                      <Button size="small" variant="destructive" onClick={() => void handleForget()}>
                        {t("forget.confirm.action")}
                      </Button>
                      <Button size="small" variant="secondary" onClick={() => setConfirmForget(false)}>
                        {t("forget.cancel")}
                      </Button>
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
