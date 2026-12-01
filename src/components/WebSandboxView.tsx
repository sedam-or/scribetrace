import { useCallback, useEffect, useState, type ChangeEvent } from "react";

import { SAMPLE_STUDIO_PAPERS } from "../rpc/mock.ts";
import type { Rpc } from "../rpc/rpc.ts";
import type { StudioPaperState } from "../rpc/types.ts";
import { normalizePaperId, resolvePaperLink, type PaperLinkResolution } from "../rpc/web-oa-adapter.ts";
import {
  loadWebPdfBlob,
  saveWebPdfBlob,
  type WebLocalStorageRpc,
} from "../rpc/web-storage.ts";
import type { EngagementEventName } from "../rpc/web-telemetry.ts";
import { t } from "../strings.ts";
import { buildStudioJsonlExport } from "../utils/studioAnnotations.ts";
import { Button } from "./Button.tsx";
import { ErrorBanner } from "./ErrorBanner.tsx";
import { PaperStudioView } from "./PaperStudioView.tsx";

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
  const [quotaWarning, setQuotaWarning] = useState(false);
  const [localPdfEntry, setLocalPdfEntry] = useState<{ paperId: string; url: string } | null>(null);
  const [savedPapers, setSavedPapers] = useState<StudioPaperState[]>([]);
  const [studioPaper, setStudioPaper] = useState<StudioPaperState>(
    initialStudioPaper ?? DEFAULT_STUDIO_PAPER,
  );

  useEffect(() => {
    if (initialStudioPaper) {
      setStudioPaper(initialStudioPaper);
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

  // Hydrate Browser Library list + resume the user's most recent active paper after reload.
  useEffect(() => {
    if (!rpc?.listStudioPapers) return;
    let cancelled = false;
    void rpc.listStudioPapers().then((papers) => {
      if (cancelled) return;
      setSavedPapers(papers);
      if (webStorageMode && !initialLink && !initialLocalFile && !initialStudioPaper && papers.length > 0) {
        const activeId = (rpc as Partial<WebLocalStorageRpc>).getActivePaperId?.();
        const preferred = (activeId && papers.find((p) => p.paperId === activeId)) || papers[0];
        if (preferred) {
          setStudioPaper(preferred);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [rpc, webStorageMode, initialLink, initialLocalFile, initialStudioPaper]);

  // Restore cached local PDF binaries from IndexedDB when switching papers or refreshing.
  useEffect(() => {
    if (!webStorageMode || studioPaper.pdfUrl || studioPaper.sourceLabel !== "Local PDF") {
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

  const openLinkValue = useCallback(
    async (raw: string) => {
      setError(null);
      setClosedNotice(null);
      setResolving(true);
      try {
        const result: PaperLinkResolution = await resolvePaperLink(raw, oaProxyUrl);
        const paperId = normalizePaperId(result.doi ?? result.title);
        const existing = rpc?.loadStudioPaper ? await rpc.loadStudioPaper(paperId).catch(() => null) : null;

        const nextState: StudioPaperState = existing ?? {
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
      if (webStorageMode) {
        void saveWebPdfBlob(paperId, file);
      }

      const existing = rpc?.loadStudioPaper ? await rpc.loadStudioPaper(paperId).catch(() => null) : null;
      const nextState: StudioPaperState = existing ?? {
        paperId,
        title: file.name.replace(/\.pdf$/i, ""),
        authors: `${Math.round(file.size / 1024)} KB`,
        year: String(new Date().getFullYear()),
        doi: null,
        pdfUrl: null,
        sourceLabel: "Local PDF",
        bodyParagraphs: [
          `Local document loaded (${file.name}, ${Math.round(file.size / 1024)} KB). Switch to PDF View in the bar below to inspect pages directly, or record highlights and Markdown notes here.`,
        ],
        highlights: [],
        strokes: [],
        updatedAt: new Date().toISOString(),
      };
      onTrackEvent?.("pdf_dropped");
      handlePaperUpdate(nextState);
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
    setStudioPaper(loaded);
  };

  const handleRemoveSavedPaper = async (paperId: string) => {
    await rpc?.forgetPaper?.(paperId);
    const remaining = savedPapers.filter((item) => item.paperId !== paperId);
    setSavedPapers(remaining);
    if (studioPaper.paperId === paperId) {
      const next = remaining[0] ?? DEFAULT_STUDIO_PAPER;
      (rpc as Partial<WebLocalStorageRpc>)?.setActivePaperId?.(remaining[0]?.paperId ?? null);
      setStudioPaper(next);
    }
  };

  const activeLocalPdfUrl = localPdfEntry?.paperId === studioPaper.paperId ? localPdfEntry.url : null;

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
              const jsonl = buildStudioJsonlExport(studioPaper, "");
              if (typeof document !== "undefined") {
                const blob = new Blob([jsonl], { type: "application/x-ndjson" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `${studioPaper.paperId}.scribetrace.jsonl`;
                a.click();
                URL.revokeObjectURL(url);
              }
            }}
            data-testid="web-download-jsonl-btn"
          >
            {t("web.export.jsonl")}
          </Button>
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
        localPdfUrl={activeLocalPdfUrl}
        onChangePaper={handlePaperUpdate}
        onUploadLocalPdf={handleFileChange}
        onOpenExternalPdf={onOpenPdfUrl}
        onMilestoneSaved={() => onTrackEvent?.("milestone_saved")}
      />
    </section>
  );
}
