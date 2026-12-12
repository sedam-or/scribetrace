import { useCallback, useEffect, useState, type ChangeEvent } from "react";

import { SAMPLE_STUDIO_PAPERS } from "../rpc/mock.ts";
import type { Rpc } from "../rpc/rpc.ts";
import type { StudioPaperState } from "../rpc/types.ts";
import {
  fetchPdfForBrowserView,
  normalizePaperId,
  resolvePaperLink,
  type PaperLinkResolution,
} from "../rpc/web-oa-adapter.ts";
import {
  loadWebPdfBlob,
  saveWebPdfBlob,
  type WebLocalStorageRpc,
} from "../rpc/web-storage.ts";
import type { EngagementEventName } from "../rpc/web-telemetry.ts";
import { t } from "../strings.ts";
import { extractTextFromPdfBuffer } from "../utils/fullPaperExtractor.ts";
import { buildStudioJsonlExport } from "../utils/studioAnnotations.ts";
import { Button } from "./Button.tsx";
import { ErrorBanner } from "./ErrorBanner.tsx";
import { PaperStudioView } from "./PaperStudioView.tsx";
import type { StudioSurfaceMode } from "./StudioPaperSurface.tsx";
import { ToastNotice } from "./ToastNotice.tsx";

export interface WebSandboxViewProps {
  rpc?: Rpc;
  hasWorkspace?: boolean;
  webStorageMode?: boolean;
  engagementEnabled?: boolean;
  onRequestWorkspace?: () => Promise<boolean>;
  onTrackEvent?: (event: EngagementEventName) => void;
  oaProxyUrl?: string;
  initialLink?: string | null;
  initialStudioPaper?: StudioPaperState | null;
  initialLocalFile?: File | null;
  onBack?: () => void;
  onOpenPdfUrl?: (url: string) => void;
}

const DEFAULT_STUDIO_PAPER: StudioPaperState = SAMPLE_STUDIO_PAPERS.z_6WG6QNHB!;

function upsertPaperInList(list: StudioPaperState[], item: StudioPaperState): StudioPaperState[] {
  const rest = list.filter((entry) => entry.paperId !== item.paperId);
  return [item, ...rest].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function hydrateBundledSampleUpgrade(paper: StudioPaperState): StudioPaperState {
  const bundled = SAMPLE_STUDIO_PAPERS[paper.paperId];
  if (bundled && paper.bodyParagraphs.length <= 4 && bundled.bodyParagraphs.length > 4) {
    return {
      ...paper,
      pdfUrl: paper.pdfUrl ?? bundled.pdfUrl ?? null,
      bodyParagraphs: [...bundled.bodyParagraphs],
    };
  }
  return paper;
}

export function WebSandboxView({
  rpc,
  hasWorkspace = false,
  webStorageMode = false,
  engagementEnabled = false,
  onRequestWorkspace,
  onTrackEvent,
  oaProxyUrl,
  initialLink,
  initialStudioPaper,
  initialLocalFile,
  onBack,
  onOpenPdfUrl,
}: WebSandboxViewProps) {
  const [linkInput, setLinkInput] = useState(initialLink ?? "");
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [closedNotice, setClosedNotice] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [quotaWarning, setQuotaWarning] = useState(false);
  const [localPdfEntry, setLocalPdfEntry] = useState<{ paperId: string; url: string } | null>(null);
  const [remotePdfEntry, setRemotePdfEntry] = useState<{ paperId: string; pdfUrl: string; blobUrl: string } | null>(null);
  const [loadingRemotePdf, setLoadingRemotePdf] = useState(false);
  const [studioSurfaceMode, setStudioSurfaceMode] = useState<StudioSurfaceMode>("reader");
  const [surfaceOverride, setSurfaceOverride] = useState<{ mode: StudioSurfaceMode; nonce: number } | null>(null);
  const [savedPapers, setSavedPapers] = useState<StudioPaperState[]>([]);
  const [studioPaper, setStudioPaper] = useState<StudioPaperState>(
    initialStudioPaper ? hydrateBundledSampleUpgrade(initialStudioPaper) : DEFAULT_STUDIO_PAPER,
  );

  useEffect(() => {
    if (initialStudioPaper) {
      setStudioPaper(hydrateBundledSampleUpgrade(initialStudioPaper));
    }
  }, [initialStudioPaper]);

  useEffect(() => {
    if (!webStorageMode) return;
    onTrackEvent?.("web_session_start");
  }, [webStorageMode, onTrackEvent]);

  useEffect(() => {
    return () => {
      if (localPdfEntry?.url) URL.revokeObjectURL(localPdfEntry.url);
    };
  }, [localPdfEntry]);

  useEffect(() => {
    return () => {
      if (remotePdfEntry?.blobUrl) URL.revokeObjectURL(remotePdfEntry.blobUrl);
    };
  }, [remotePdfEntry]);

  // Hydrate Browser Library list + resume the user's most recent active paper after reload.
  useEffect(() => {
    if (!rpc?.listStudioPapers) return;
    let cancelled = false;
    void rpc.listStudioPapers().then((papers) => {
      if (cancelled) return;
      const upgraded = papers.map(hydrateBundledSampleUpgrade);
      setSavedPapers(upgraded);
      if (webStorageMode && !initialLink && !initialLocalFile && !initialStudioPaper && upgraded.length > 0) {
        const activeId = (rpc as Partial<WebLocalStorageRpc>).getActivePaperId?.();
        const preferred = (activeId && upgraded.find((p) => p.paperId === activeId)) || upgraded[0];
        if (preferred) {
          setStudioPaper(preferred);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [rpc, webStorageMode, initialLink, initialLocalFile, initialStudioPaper]);

  const handleImportJsonlChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file || !rpc?.importJsonlPaper) return;
    setError(null);
    setImportNotice(null);
    try {
      const text = await file.text();
      const imported = await rpc.importJsonlPaper(text, file.name);
      if (!imported) {
        setError(t("web.import.jsonl.error"));
        return;
      }
      setStudioPaper(imported);
      setSavedPapers((prev) => upsertPaperInList(prev, imported));
      setImportNotice(t("web.import.jsonl.done", { title: imported.title }));
    } catch {
      setError(t("web.import.jsonl.error"));
    }
  };

  // Restore cached local PDF binaries from IndexedDB when switching papers or refreshing.
  useEffect(() => {
    if (!webStorageMode || studioPaper.pdfUrl || !studioPaper.sourceLabel?.startsWith("Local PDF")) {
      return;
    }
    if (localPdfEntry?.paperId === studioPaper.paperId) return;
    let cancelled = false;
    void loadWebPdfBlob(studioPaper.paperId).then((blob) => {
      if (cancelled || !blob) return;
      const url = URL.createObjectURL(blob);
      setLocalPdfEntry({ paperId: studioPaper.paperId, url });
    });
    return () => {
      cancelled = true;
    };
  }, [webStorageMode, studioPaper.paperId, studioPaper.pdfUrl, studioPaper.sourceLabel, localPdfEntry?.paperId]);

  const handlePaperUpdate = useCallback(
    (next: StudioPaperState) => {
      setStudioPaper((prev) => {
        if (next.paperId === prev.paperId) {
          if (next.highlights.length > prev.highlights.length) {
            onTrackEvent?.("highlight_saved");
          }
          if (next.strokes.length > prev.strokes.length) {
            onTrackEvent?.("ink_saved");
          }
        }
        return next;
      });
      setSavedPapers((prev) => upsertPaperInList(prev, next));
      if (rpc?.saveStudioPaper) {
        void rpc
          .saveStudioPaper(next)
          .then(() => {
            const over = (rpc as Partial<WebLocalStorageRpc>).isQuotaExceeded?.() ?? false;
            setQuotaWarning(over);
          })
          .catch(() => {
            // Non-fatal in unsaved sandbox sessions without an open workspace.
          });
      }
    },
    [rpc, onTrackEvent],
  );

  // Convert CORS-enabled OA remote PDF URL into a same-origin blob URL when PDF View is open.
  useEffect(() => {
    const hasLocalForPaper = localPdfEntry?.paperId === studioPaper.paperId;
    if (studioSurfaceMode !== "pdf" || hasLocalForPaper || !studioPaper.pdfUrl) return;
    if (
      remotePdfEntry &&
      remotePdfEntry.paperId === studioPaper.paperId &&
      remotePdfEntry.pdfUrl === studioPaper.pdfUrl
    ) {
      return;
    }

    let cancelled = false;
    setLoadingRemotePdf(true);
    void fetchPdfForBrowserView(studioPaper.pdfUrl, {
      extractText: studioPaper.bodyParagraphs.length < 25,
    })
      .then((res) => {
        if (cancelled) {
          if (res?.blobUrl) URL.revokeObjectURL(res.blobUrl);
          return;
        }
        if (res) {
          setRemotePdfEntry({
            paperId: studioPaper.paperId,
            pdfUrl: studioPaper.pdfUrl!,
            blobUrl: res.blobUrl,
          });
          if (res.extractedParagraphs.length >= 6 && studioPaper.bodyParagraphs.length < 25) {
            handlePaperUpdate({
              ...studioPaper,
              bodyParagraphs: res.extractedParagraphs,
            });
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingRemotePdf(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    studioSurfaceMode,
    studioPaper,
    localPdfEntry?.paperId,
    remotePdfEntry,
    handlePaperUpdate,
  ]);

  const openLinkValue = useCallback(
    async (raw: string) => {
      setError(null);
      setClosedNotice(null);
      setResolving(true);
      try {
        const result: PaperLinkResolution = await resolvePaperLink(raw, oaProxyUrl);
        const paperId = normalizePaperId(result.doi ?? result.title);
        const existing = rpc?.loadStudioPaper ? await rpc.loadStudioPaper(paperId).catch(() => null) : null;

        const nextState: StudioPaperState = existing
          ? {
              ...existing,
              pdfUrl: existing.pdfUrl ?? (result.kind === "oa_pdf" ? result.pdfUrl : null),
              bodyParagraphs:
                result.bodyParagraphs.length > existing.bodyParagraphs.length && existing.highlights.length === 0
                  ? result.bodyParagraphs
                  : existing.bodyParagraphs,
            }
          : {
              paperId,
              title: result.title,
              authors: result.authors,
              year: result.year,
              doi: result.doi,
              pdfUrl: result.kind === "oa_pdf" ? result.pdfUrl : null,
              sourceLabel: result.kind === "oa_pdf" ? result.sourceLabel : "DOI Metadata",
              bodyParagraphs: result.bodyParagraphs,
              highlights: [],
              strokes: [],
              updatedAt: new Date().toISOString(),
            };

        if (result.kind === "closed_access") {
          setClosedNotice(result.abstractText);
        }
        if (result.kind === "oa_pdf" && result.bodyParagraphs.length <= 4) {
          setSurfaceOverride((prev) => ({ mode: "pdf", nonce: (prev?.nonce ?? 0) + 1 }));
        }
        onTrackEvent?.("paper_opened");
        handlePaperUpdate(nextState);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setResolving(false);
      }
    },
    [oaProxyUrl, rpc, handlePaperUpdate, onTrackEvent],
  );

  const loadLocalPdfFile = useCallback(
    async (file: File) => {
      setError(null);
      setClosedNotice(null);
      const paperId = normalizePaperId(`pdf_${file.name}_${file.size}`);
      const blobUrl = URL.createObjectURL(file);
      setLocalPdfEntry({ paperId, url: blobUrl });
      setSurfaceOverride((prev) => ({ mode: "pdf", nonce: (prev?.nonce ?? 0) + 1 }));
      if (webStorageMode) {
        void saveWebPdfBlob(paperId, file);
      }

      const existing = rpc?.loadStudioPaper ? await rpc.loadStudioPaper(paperId).catch(() => null) : null;
      const baseState: StudioPaperState = existing ?? {
        paperId,
        title: file.name.replace(/\.pdf$/i, ""),
        authors: `${Math.round(file.size / 1024)} KB`,
        year: String(new Date().getFullYear()),
        doi: null,
        pdfUrl: null,
        sourceLabel: "Local PDF",
        bodyParagraphs: [
          `Local PDF loaded (${file.name}, ${Math.round(file.size / 1024)} KB). Read full pages directly in PDF View, or wait a moment while Interactive Text extracts selectable paragraphs.`,
        ],
        highlights: [],
        strokes: [],
        updatedAt: new Date().toISOString(),
      };
      onTrackEvent?.("pdf_dropped");
      handlePaperUpdate(baseState);

      const alreadyExtracted =
        Boolean(existing?.sourceLabel?.includes("Full Text")) &&
        (existing?.bodyParagraphs.length ?? 0) >= 2;
      if (alreadyExtracted) {
        return;
      }

      try {
        const buffer = new Uint8Array(await file.arrayBuffer());
        const extracted = await extractTextFromPdfBuffer(buffer);
        if (extracted.length >= 2 && (!existing || existing.bodyParagraphs.length <= 1 || existing.highlights.length === 0)) {
          handlePaperUpdate({
            ...baseState,
            sourceLabel: "Local PDF (Full Text)",
            bodyParagraphs: extracted,
          });
        }
      } catch {
        // Native PDF View still works cleanly even if compressed PDF stream lacks plain text.
      }
    },
    [rpc, handlePaperUpdate, webStorageMode, onTrackEvent],
  );

  useEffect(() => {
    if (!initialLink) return;
    setLinkInput(initialLink);
    void openLinkValue(initialLink);
  }, [initialLink, openLinkValue]);

  useEffect(() => {
    if (!initialLocalFile) return;
    void loadLocalPdfFile(initialLocalFile);
  }, [initialLocalFile, loadLocalPdfFile]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (file) void loadLocalPdfFile(file);
  };

  const handleSelectSavedPaper = async (paperId: string) => {
    setError(null);
    setClosedNotice(null);
    const loaded = (rpc?.loadStudioPaper ? await rpc.loadStudioPaper(paperId).catch(() => null) : null)
      ?? savedPapers.find((item) => item.paperId === paperId);
    if (!loaded) return;
    (rpc as Partial<WebLocalStorageRpc>)?.setActivePaperId?.(paperId);
    setStudioPaper(hydrateBundledSampleUpgrade(loaded));
  };

  const handleRemoveSavedPaper = async (paperId: string) => {
    await rpc?.forgetPaper?.(paperId);
    const remaining = savedPapers.filter((item) => item.paperId !== paperId);
    setSavedPapers(remaining);
    if (studioPaper.paperId === paperId) {
      const next = remaining[0] ?? DEFAULT_STUDIO_PAPER;
      (rpc as Partial<WebLocalStorageRpc>)?.setActivePaperId?.(remaining[0]?.paperId ?? null);
      setStudioPaper(hydrateBundledSampleUpgrade(next));
    }
  };

  const activeBlobUrl =
    (localPdfEntry?.paperId === studioPaper.paperId ? localPdfEntry.url : null) ??
    (remotePdfEntry?.paperId === studioPaper.paperId && remotePdfEntry.pdfUrl === studioPaper.pdfUrl
      ? remotePdfEntry.blobUrl
      : null);

  return (
    <section className="st-web-sandbox" data-testid="web-sandbox-view" aria-labelledby="web-sandbox-title">
      <div className="st-web-top-strip">
        <div className="st-web-heading-row">
          {onBack && (
            <Button size="small" variant="secondary" onClick={onBack} data-testid="reader-back-btn">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10 3.5L5.5 8L10 12.5" />
              </svg>
              {t("paper.back")}
            </Button>
          )}
          <div className="st-web-title-block">
            <div className="st-web-title-line">
              <h1 id="web-sandbox-title" className="st-web-title">{t("web.title")}</h1>
              {webStorageMode && (
                <div className="st-web-status-row">
                  <span className="st-web-badge" data-testid="web-storage-badge">
                    {t("web.storage.badge")}
                  </span>
                  {engagementEnabled && (
                    <span className="st-web-badge is-subtle" data-testid="web-engagement-badge">
                      {t("web.engagement.badge")}
                    </span>
                  )}
                </div>
              )}
            </div>
            <p className="st-web-subtitle">{t("web.intro")}</p>
          </div>
        </div>

        <form
          className="st-web-controls"
          onSubmit={(event) => {
            event.preventDefault();
            if (linkInput.trim()) void openLinkValue(linkInput);
          }}
        >
          <input
            type="text"
            className="st-input st-web-link-input"
            value={linkInput}
            onChange={(event) => setLinkInput(event.currentTarget.value)}
            placeholder={t("web.link.placeholder")}
            aria-label={t("web.link.placeholder")}
            data-testid="web-link-input"
          />
          <Button
            type="submit"
            size="small"
            variant="primary"
            disabled={resolving}
            data-testid="web-open-link-btn"
          >
            {t("web.link.open")}
          </Button>
          <label className="st-btn st-btn-secondary st-btn-sm st-pdf-upload-label">
            <span>{t("web.drop.label")}</span>
            <input
              type="file"
              accept=".pdf,application/pdf"
              className="st-sr-only-input"
              onChange={handleFileChange}
              data-testid="web-pdf-file-input"
            />
          </label>
          <Button
            type="button"
            size="small"
            variant="secondary"
            onClick={() => {
              onTrackEvent?.("jsonl_exported");
              void (rpc?.readNote ? rpc.readNote(studioPaper.paperId) : Promise.resolve("")).then(
                (note) => {
                  const jsonl = buildStudioJsonlExport(studioPaper, note);
                  if (typeof document !== "undefined") {
                    const blob = new Blob([jsonl], { type: "application/x-ndjson" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `${studioPaper.paperId}.scribetrace.jsonl`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }
                },
              );
            }}
            data-testid="web-download-jsonl-btn"
          >
            {t("web.export.jsonl")}
          </Button>
          {rpc?.importJsonlPaper && (
            <label className="st-btn st-btn-secondary st-btn-sm st-pdf-upload-label">
              <span>{t("web.import.jsonl")}</span>
              <input
                type="file"
                accept=".jsonl,.scribetrace.jsonl,application/x-ndjson,application/json"
                className="st-sr-only-input"
                onChange={(event) => void handleImportJsonlChange(event)}
                data-testid="web-import-jsonl-input"
              />
            </label>
          )}
        </form>

        {webStorageMode && savedPapers.length > 0 && (
          <div
            className="st-web-library-bar"
            data-testid="web-library-bar"
            role="region"
            aria-label={
              savedPapers.length === 1
                ? t("web.library.heading.one")
                : t("web.library.heading", { count: savedPapers.length })
            }
          >
            <span className="st-web-library-label">
              {savedPapers.length === 1
                ? t("web.library.heading.one")
                : t("web.library.heading", { count: savedPapers.length })}
            </span>
            <div className="st-web-library-chips">
              {savedPapers.map((item) => {
                const isActive = item.paperId === studioPaper.paperId;
                const totalMarks = item.highlights.length + item.strokes.length;
                return (
                  <div key={item.paperId} className={`st-web-library-chip ${isActive ? "is-active" : ""}`.trim()}>
                    <button
                      type="button"
                      className="st-web-library-select"
                      onClick={() => void handleSelectSavedPaper(item.paperId)}
                      data-testid={`web-library-item-${item.paperId}`}
                    >
                      <span className="st-web-library-title">{item.title}</span>
                      <span className="st-web-library-count">{totalMarks}</span>
                    </button>
                    {savedPapers.length > 1 && (
                      <button
                        type="button"
                        className="st-web-library-del"
                        aria-label={`${t("web.library.remove")}: ${item.title}`}
                        title={t("web.library.remove")}
                        onClick={() => void handleRemoveSavedPaper(item.paperId)}
                        data-testid={`web-library-remove-${item.paperId}`}
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {quotaWarning && (
        <div className="st-web-closed" role="status" data-testid="web-quota-warning">
          <span>{t("web.storage.quota_warning")}</span>
        </div>
      )}

      {error && <ErrorBanner title={t("paper.error.title")} body={error} />}
      {importNotice && (
        <ToastNotice message={importNotice} visible onDismiss={() => setImportNotice(null)} />
      )}

      {closedNotice && (
        <div className="st-web-closed" role="status" data-testid="web-closed-notice">
          <strong>{t("web.closed.notice")}</strong>
          <p>{closedNotice}</p>
        </div>
      )}

      <PaperStudioView
        paper={studioPaper}
        rpc={rpc}
        hasWorkspace={hasWorkspace || webStorageMode}
        onRequestWorkspace={onRequestWorkspace}
        localPdfUrl={activeBlobUrl}
        loadingPdf={loadingRemotePdf}
        surfaceModeOverride={surfaceOverride}
        onSurfaceModeChange={setStudioSurfaceMode}
        onChangePaper={handlePaperUpdate}
        onUploadLocalPdf={handleFileChange}
        onOpenExternalPdf={onOpenPdfUrl}
        onMilestoneSaved={() => onTrackEvent?.("milestone_saved")}
      />
    </section>
  );
}
