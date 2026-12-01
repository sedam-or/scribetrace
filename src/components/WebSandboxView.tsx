import { useCallback, useEffect, useState, type ChangeEvent } from "react";

import { SAMPLE_STUDIO_PAPERS } from "../rpc/mock.ts";
import type { Rpc } from "../rpc/rpc.ts";
import type { StudioPaperState } from "../rpc/types.ts";
import { normalizePaperId, resolvePaperLink, type PaperLinkResolution } from "../rpc/web-oa-adapter.ts";
import { t } from "../strings.ts";
import { buildStudioJsonlExport } from "../utils/studioAnnotations.ts";
import { Button } from "./Button.tsx";
import { ErrorBanner } from "./ErrorBanner.tsx";
import { PaperStudioView } from "./PaperStudioView.tsx";

export interface WebSandboxViewProps {
  rpc?: Rpc;
  hasWorkspace?: boolean;
  onRequestWorkspace?: () => Promise<boolean>;
  oaProxyUrl?: string;
  initialLink?: string | null;
  initialStudioPaper?: StudioPaperState | null;
  initialLocalFile?: File | null;
  onBack?: () => void;
  onOpenPdfUrl?: (url: string) => void;
}

const DEFAULT_STUDIO_PAPER: StudioPaperState = SAMPLE_STUDIO_PAPERS.z_6WG6QNHB!;

export function WebSandboxView({
  rpc,
  hasWorkspace = false,
  onRequestWorkspace,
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
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [studioPaper, setStudioPaper] = useState<StudioPaperState>(
    initialStudioPaper ?? DEFAULT_STUDIO_PAPER,
  );

  useEffect(() => {
    if (initialStudioPaper) {
      setStudioPaper(initialStudioPaper);
    }
  }, [initialStudioPaper]);

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  const handlePaperUpdate = useCallback(
    (next: StudioPaperState) => {
      setStudioPaper(next);
      if (rpc?.saveStudioPaper) {
        void rpc.saveStudioPaper(next).catch(() => {
          // Non-fatal in unsaved sandbox sessions without an open workspace.
        });
      }
    },
    [rpc],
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
        handlePaperUpdate(nextState);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setResolving(false);
      }
    },
    [oaProxyUrl, rpc, handlePaperUpdate],
  );

  const loadLocalPdfFile = useCallback(
    async (file: File) => {
      setError(null);
      setClosedNotice(null);
      const paperId = normalizePaperId(`pdf_${file.name}_${file.size}`);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      const blobUrl = URL.createObjectURL(file);
      setObjectUrl(blobUrl);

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
      handlePaperUpdate(nextState);
    },
    [objectUrl, rpc, handlePaperUpdate],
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
          <div>
            <h1 id="web-sandbox-title" className="st-web-title">{t("web.title")}</h1>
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
      </div>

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
        hasWorkspace={hasWorkspace}
        onRequestWorkspace={onRequestWorkspace}
        localPdfUrl={objectUrl}
        onChangePaper={handlePaperUpdate}
        onUploadLocalPdf={handleFileChange}
        onOpenExternalPdf={onOpenPdfUrl}
      />
    </section>
  );
}
