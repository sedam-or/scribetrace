import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import type {
  StudioHighlight,
  StudioHighlightColor,
  StudioPaperState,
  StudioStroke,
  StudioStrokePoint,
} from "../rpc/types.ts";
import { t } from "../strings.ts";
import { classifySectionHeading, extractSectionOutline } from "../utils/fullPaperExtractor.ts";
import { normalizeHighlightColor, splitParagraphSegments } from "../utils/studioAnnotations.ts";
import { Button } from "./Button.tsx";

export type StudioSurfaceMode = "reader" | "pdf";
export type StudioToolMode = "highlight" | "ink";

export interface PendingSelectionSlice {
  paragraphIndex: number;
  startOffset: number;
  endOffset: number;
  quote: string;
}

interface PopoverState {
  mode: "create" | "edit";
  top: number;
  left: number;
  slices?: PendingSelectionSlice[];
  quote: string;
  highlightId?: string;
}

export interface StudioPaperSurfaceProps {
  paper: StudioPaperState;
  surfaceMode: StudioSurfaceMode;
  toolMode: StudioToolMode;
  inkColor: string;
  inkWidth: number;
  localPdfUrl: string | null;
  activeHighlightId: string | null;
  onAddHighlights: (slices: PendingSelectionSlice[], color: StudioHighlightColor, note?: string) => string | undefined;
  onUpdateHighlightColor: (id: string, color: StudioHighlightColor) => void;
  onDeleteHighlight: (id: string) => void;
  onSelectHighlightForNote: (id: string) => void;
  onCopyHighlightQuote: (hl: StudioHighlight) => void;
  onAddStroke: (stroke: StudioStroke) => void;
  onUploadLocalPdf: (event: ChangeEvent<HTMLInputElement>) => void;
  onOpenExternalPdf?: () => void;
  loadingPdf?: boolean;
  onSwitchToPdf?: () => void;
  onSwitchToReader?: () => void;
}

function closestParagraphEl(node: Node | null): HTMLElement | null {
  let curr: Node | null = node;
  while (curr) {
    if (curr instanceof HTMLElement && curr.dataset.paraIdx !== undefined) {
      return curr;
    }
    curr = curr.parentNode;
  }
  return null;
}

function measureParagraphOffset(paraEl: HTMLElement, container: Node, offset: number): number {
  const preRange = document.createRange();
  preRange.selectNodeContents(paraEl);
  preRange.setEnd(container, offset);
  return preRange.toString().length;
}

function drawSmoothStroke(
  ctx: CanvasRenderingContext2D,
  points: StudioStrokePoint[],
  widthPx: number,
  heightPx: number,
  color: string,
  lineWidth: number,
) {
  if (points.length === 0) return;
  const toX = (nx: number) => (nx / 1000) * widthPx;
  const toY = (ny: number) => (ny / 1000) * heightPx;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(toX(points[0]!.x), toY(points[0]!.y), Math.max(1.2, lineWidth / 2), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(toX(points[0]!.x), toY(points[0]!.y));
  for (let i = 1; i < points.length - 1; i += 1) {
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const midX = toX((p1.x + p2.x) / 2);
    const midY = toY((p1.y + p2.y) / 2);
    ctx.quadraticCurveTo(toX(p1.x), toY(p1.y), midX, midY);
  }
  const last = points[points.length - 1]!;
  ctx.lineTo(toX(last.x), toY(last.y));
  ctx.stroke();
  ctx.restore();
}

export function StudioPaperSurface({
  paper,
  surfaceMode,
  toolMode,
  inkColor,
  inkWidth,
  localPdfUrl,
  activeHighlightId,
  onAddHighlights,
  onUpdateHighlightColor,
  onDeleteHighlight,
  onSelectHighlightForNote,
  onCopyHighlightQuote,
  onAddStroke,
  onUploadLocalPdf,
  onOpenExternalPdf,
  loadingPdf = false,
  onSwitchToPdf,
  onSwitchToReader,
}: StudioPaperSurfaceProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draftStrokeRef = useRef<StudioStrokePoint[] | null>(null);
  const [popover, setPopover] = useState<PopoverState | null>(null);

  const redrawCanvas = useCallback(() => {
    const sheet = sheetRef.current;
    const canvas = canvasRef.current;
    if (!sheet || !canvas) return;

    const width = Math.max(1, sheet.clientWidth);
    const height = Math.max(1, sheet.scrollHeight || sheet.clientHeight);
    const rawDpr = typeof window !== "undefined" ? Math.min(2, window.devicePixelRatio || 1) : 1;
    // Cap backing bitmap height under 14,000 px so long 15+ page papers stay safe on all GPUs.
    const dpr = height * rawDpr > 14_000 ? Math.max(0.5, 14_000 / height) : rawDpr;

    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    for (const stroke of paper.strokes) {
      drawSmoothStroke(ctx, stroke.points, width, height, stroke.color, stroke.width);
    }
    if (draftStrokeRef.current && draftStrokeRef.current.length > 0) {
      drawSmoothStroke(ctx, draftStrokeRef.current, width, height, inkColor, inkWidth);
    }
  }, [paper.strokes, inkColor, inkWidth]);

  useEffect(() => {
    redrawCanvas();
    const sheet = sheetRef.current;
    if (!sheet || typeof ResizeObserver === "undefined") return;
    let rafId = 0;
    const observer = new ResizeObserver(() => {
      if (typeof requestAnimationFrame === "function") {
        cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => redrawCanvas());
      } else {
        redrawCanvas();
      }
    });
    observer.observe(sheet);
    return () => {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [redrawCanvas, paper.bodyParagraphs, surfaceMode]);

  useEffect(() => {
    setPopover(null);
  }, [paper.paperId, surfaceMode]);

  const computeNormalizedPoint = (event: ReactPointerEvent<HTMLCanvasElement>): StudioStrokePoint => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const x = Math.max(0, Math.min(1000, ((event.clientX - rect.left) / w) * 1000));
    const y = Math.max(0, Math.min(1000, ((event.clientY - rect.top) / h) * 1000));
    return { x: Number(x.toFixed(2)), y: Number(y.toFixed(2)) };
  };

  const handleCanvasPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (toolMode !== "ink") return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    draftStrokeRef.current = [computeNormalizedPoint(event)];
    redrawCanvas();
  };

  const handleCanvasPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (toolMode !== "ink" || !draftStrokeRef.current) return;
    const pt = computeNormalizedPoint(event);
    const prev = draftStrokeRef.current[draftStrokeRef.current.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 1.5) {
      draftStrokeRef.current.push(pt);
      redrawCanvas();
    }
  };

  const finishCanvasStroke = () => {
    const pts = draftStrokeRef.current;
    draftStrokeRef.current = null;
    if (!pts || pts.length < 2) {
      redrawCanvas();
      return;
    }
    onAddStroke({
      id: `ink_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      color: inkColor,
      width: inkWidth,
      points: pts,
    });
  };

  const clampPopoverCoords = (rect: DOMRect) => {
    const vw = typeof window !== "undefined" ? window.innerWidth : 960;
    const top = rect.top > 82 ? rect.top - 52 : rect.bottom + 10;
    const left = Math.max(12, Math.min(vw - 290, rect.left + rect.width / 2 - 140));
    return { top, left };
  };

  const handleBodyMouseUp = () => {
    if (toolMode !== "highlight" || typeof window === "undefined") return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;

    const range = sel.getRangeAt(0);
    const selectedText = sel.toString().trim();
    if (selectedText.length < 2) return;

    const startPara = closestParagraphEl(range.startContainer);
    const endPara = closestParagraphEl(range.endContainer);
    if (!startPara || !endPara) return;

    const startIdx = Number(startPara.dataset.paraIdx);
    const endIdx = Number(endPara.dataset.paraIdx);
    if (Number.isNaN(startIdx) || Number.isNaN(endIdx)) return;

    const slices: PendingSelectionSlice[] = [];
    const lowIdx = Math.min(startIdx, endIdx);
    const highIdx = Math.max(startIdx, endIdx);
    const sheet = sheetRef.current;

    for (let pIdx = lowIdx; pIdx <= highIdx; pIdx += 1) {
      const fullText = paper.bodyParagraphs[pIdx] ?? "";
      if (!fullText) continue;
      const paraEl = sheet?.querySelector<HTMLElement>(`[data-para-idx="${pIdx}"]`);
      if (!paraEl) continue;

      let startOffset = 0;
      let endOffset = fullText.length;

      if (pIdx === startIdx && pIdx === endIdx) {
        const a = measureParagraphOffset(paraEl, range.startContainer, range.startOffset);
        const b = measureParagraphOffset(paraEl, range.endContainer, range.endOffset);
        startOffset = Math.min(a, b);
        endOffset = Math.max(a, b);
      } else if (pIdx === startIdx) {
        startOffset = measureParagraphOffset(paraEl, range.startContainer, range.startOffset);
      } else if (pIdx === endIdx) {
        endOffset = measureParagraphOffset(paraEl, range.endContainer, range.endOffset);
      }

      const clampedStart = Math.max(0, Math.min(fullText.length, startOffset));
      const clampedEnd = Math.max(clampedStart, Math.min(fullText.length, endOffset));
      const quote = fullText.slice(clampedStart, clampedEnd).trim();
      if (quote.length >= 2) {
        slices.push({
          paragraphIndex: pIdx,
          startOffset: clampedStart,
          endOffset: clampedEnd,
          quote,
        });
      }
    }

    if (slices.length === 0) return;
    const rect = range.getBoundingClientRect();
    const { top, left } = clampPopoverCoords(rect);
    setPopover({
      mode: "create",
      top,
      left,
      slices,
      quote: slices.map((s) => s.quote).join(" "),
    });
  };

  const handleMarkClick = (event: ReactMouseEvent<HTMLElement>, hl: StudioHighlight) => {
    if (toolMode !== "highlight") return;
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    if (sel && !sel.isCollapsed && sel.toString().trim().length >= 2) return;
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const { top, left } = clampPopoverCoords(rect);
    setPopover({
      mode: "edit",
      top,
      left,
      highlightId: hl.id,
      quote: hl.quote,
    });
  };

  const activePdfUrl = localPdfUrl ?? paper.pdfUrl ?? null;
  const outline = extractSectionOutline(paper.bodyParagraphs);

  if (surfaceMode === "pdf") {
    return (
      <div className="st-studio-pdf-wrap" data-testid="studio-pdf-view">
        <div className="st-studio-pdf-toolbar">
          <label className="st-btn st-btn-secondary st-btn-sm st-pdf-upload-label">
            {t("web.drop.label")}
            <input
              type="file"
              accept="application/pdf,.pdf"
              onChange={onUploadLocalPdf}
              className="st-sr-only-input"
              data-testid="web-pdf-file-input"
            />
          </label>
          {onSwitchToReader && (
            <Button size="small" variant="secondary" onClick={onSwitchToReader} data-testid="pdf-switch-reader-btn">
              {t("studio.pdf.switch_reader")}
            </Button>
          )}
          {activePdfUrl && onOpenExternalPdf && !activePdfUrl.startsWith("blob:") && (
            <Button size="small" variant="accent" onClick={onOpenExternalPdf} data-testid="studio-pdf-external-btn">
              {t("paper.open_pdf_direct")}
            </Button>
          )}
          {paper.pdfUrl && onOpenExternalPdf && activePdfUrl?.startsWith("blob:") && (
            <Button size="small" variant="ghost" onClick={onOpenExternalPdf} data-testid="studio-pdf-external-btn">
              {t("paper.open_pdf_direct")}
            </Button>
          )}
          <span className="st-studio-pdf-source">
            {loadingPdf
              ? t("studio.pdf.loading")
              : paper.sourceLabel ?? (localPdfUrl ? t("studio.pdf.local") : t("studio.pdf.none"))}
          </span>
        </div>

        {activePdfUrl?.startsWith("blob:") ? (
          <iframe
            src={`${activePdfUrl}#view=FitH`}
            className="st-studio-pdf-object"
            title={paper.title}
            data-testid="studio-pdf-iframe"
          />
        ) : loadingPdf ? (
          <div className="st-studio-pdf-fallback" role="status" data-testid="studio-pdf-loading">
            <p>{t("studio.pdf.loading")}</p>
          </div>
        ) : activePdfUrl ? (
          <div className="st-studio-pdf-fallback" data-testid="studio-pdf-fallback">
            <p>{t("studio.pdf.blocked")}</p>
            <div className="st-studio-milestone-btns">
              {onOpenExternalPdf && (
                <Button size="small" variant="accent" onClick={onOpenExternalPdf} data-testid="studio-pdf-external-fallback-btn">
                  {t("paper.open_pdf_direct")}
                </Button>
              )}
              {onSwitchToReader && (
                <Button size="small" variant="secondary" onClick={onSwitchToReader}>
                  {t("studio.pdf.switch_reader")}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="st-studio-pdf-fallback">
            <p>{t("studio.pdf.empty")}</p>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="st-studio-stage"
      onClick={(event) => {
        if (event.target === event.currentTarget) setPopover(null);
      }}
    >
      <div ref={sheetRef} className="st-paper-sheet" data-testid="studio-paper-sheet">
        <header className="st-sheet-header">
          <div className="st-sheet-eyebrow">
            <span>{paper.authors ?? "Unknown author"}</span>
            {paper.year && <span> · {paper.year}</span>}
            {paper.sourceLabel && <span> · {paper.sourceLabel}</span>}
          </div>
          <h1 className="st-sheet-title">{paper.title}</h1>
          {(paper.doi || activePdfUrl) && (
            <div className="st-sheet-doi-row">
              {paper.doi && <span className="st-sheet-doi-text">DOI: {paper.doi}</span>}
              {activePdfUrl && onSwitchToPdf && (
                <button
                  type="button"
                  className="st-sheet-doi-btn is-primary"
                  onClick={onSwitchToPdf}
                  data-testid="studio-read-full-pdf-chip"
                >
                  {t("studio.pdf.switch_full")}
                </button>
              )}
              {paper.pdfUrl && onOpenExternalPdf && (
                <button
                  type="button"
                  className="st-sheet-doi-btn"
                  onClick={onOpenExternalPdf}
                  data-testid="studio-direct-pdf-chip"
                >
                  {t("studio.pdf.open_direct")}
                </button>
              )}
            </div>
          )}
          {outline.length >= 2 && (
            <nav className="st-sheet-toc" aria-label={t("studio.toc.label")} data-testid="studio-toc-strip">
              <span className="st-sheet-toc-label">{t("studio.toc.label")}</span>
              {outline.slice(0, 16).map((item) => (
                <button
                  key={item.paragraphIndex}
                  type="button"
                  className={`st-sheet-toc-pill ${item.level === 3 ? "is-sub" : ""}`.trim()}
                  onClick={() => {
                    const el = sheetRef.current?.querySelector<HTMLElement>(
                      `[data-para-idx="${item.paragraphIndex}"]`,
                    );
                    el?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}
        </header>

        <div
          className={`st-paper-body ${toolMode === "highlight" ? "is-selecting" : "is-inking"}`}
          onMouseUp={handleBodyMouseUp}
          data-testid="studio-paper-body"
        >
          {paper.bodyParagraphs.map((paragraph, paraIdx) => {
            const segments = splitParagraphSegments(paragraph, paraIdx, paper.highlights);
            const headingInfo = classifySectionHeading(paragraph);
            const children = segments.map((seg, segIdx) => {
              if (!seg.highlight) {
                return <span key={segIdx}>{seg.text}</span>;
              }
              const hl = seg.highlight;
              const hlColor = normalizeHighlightColor(hl.color);
              const isFocused = activeHighlightId === hl.id;
              return (
                <mark
                  key={`${segIdx}-${hl.id}`}
                  data-hl-id={hl.id}
                  className={`st-hl st-hl-${hlColor} ${hl.note ? "has-note" : ""} ${isFocused ? "is-focused" : ""}`.trim()}
                  onClick={(event) => handleMarkClick(event, hl)}
                >
                  {seg.text}
                </mark>
              );
            });

            if (headingInfo.isHeading && headingInfo.level === 2) {
              return (
                <h2 key={paraIdx} data-para-idx={paraIdx} className="st-sheet-h2">
                  {children}
                </h2>
              );
            }
            if (headingInfo.isHeading && headingInfo.level === 3) {
              return (
                <h3 key={paraIdx} data-para-idx={paraIdx} className="st-sheet-h3">
                  {children}
                </h3>
              );
            }
            return (
              <p key={paraIdx} data-para-idx={paraIdx} className="st-sheet-para">
                {children}
              </p>
            );
          })}
        </div>

        <canvas
          ref={canvasRef}
          className={`st-ink-canvas ${toolMode === "ink" ? "is-active" : ""}`.trim()}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={finishCanvasStroke}
          onPointerCancel={finishCanvasStroke}
          data-testid="studio-ink-canvas"
        />
      </div>

      {popover && (
        <div
          className="st-hl-popover"
          role="dialog"
          aria-label={t("studio.popover.aria")}
          style={{ top: `${popover.top}px`, left: `${popover.left}px` }}
          onMouseDown={(event) => event.preventDefault()}
          data-testid="studio-hl-popover"
        >
          {(["yellow", "green", "red"] as const).map((color) => (
            <button
              key={color}
              type="button"
              className={`st-popover-swatch is-${color}`}
              aria-label={`Highlight ${color}`}
              onClick={() => {
                if (popover.mode === "create" && popover.slices) {
                  onAddHighlights(popover.slices, color);
                  if (typeof window !== "undefined") window.getSelection()?.removeAllRanges();
                } else if (popover.mode === "edit" && popover.highlightId) {
                  onUpdateHighlightColor(popover.highlightId, color);
                }
                setPopover(null);
              }}
              data-testid={`popover-color-${color}`}
            />
          ))}

          <span className="st-popover-sep" aria-hidden="true" />

          <button
            type="button"
            className="st-popover-action"
            onClick={() => {
              if (popover.mode === "create" && popover.slices) {
                const createdId = onAddHighlights(popover.slices, "yellow");
                if (typeof window !== "undefined") window.getSelection()?.removeAllRanges();
                if (createdId) onSelectHighlightForNote(createdId);
              } else if (popover.highlightId) {
                onSelectHighlightForNote(popover.highlightId);
              }
              setPopover(null);
            }}
            data-testid="popover-note-btn"
          >
            {t("studio.popover.note")}
          </button>

          {popover.mode === "edit" && popover.highlightId && (
            <>
              <button
                type="button"
                className="st-popover-action"
                onClick={() => {
                  const found = paper.highlights.find((h) => h.id === popover.highlightId);
                  if (found) onCopyHighlightQuote(found);
                  setPopover(null);
                }}
              >
                {t("studio.popover.copy")}
              </button>
              <button
                type="button"
                className="st-popover-action is-danger"
                onClick={() => {
                  onDeleteHighlight(popover.highlightId!);
                  setPopover(null);
                }}
                data-testid="popover-delete-btn"
              >
                {t("studio.popover.delete")}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
