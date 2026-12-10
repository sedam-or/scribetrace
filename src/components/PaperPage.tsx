import { useEffect, useState } from "react";

import {
  ZoteroError,
  type ExternalOpenOutcome,
  type NoteReadResult,
  type NoteSaveResult,
  type ObsidianExportReport,
  type PaperItem,
  type PaperLinkKind,
  type PurgeCleanupStatus,
} from "../rpc/types.ts";
import { t } from "../strings.ts";
import { formatQuoteWithPreset, type QuotePreset } from "../utils/quotes.ts";
import { Button } from "./Button.tsx";
import { ErrorBanner } from "./ErrorBanner.tsx";
import { ToastNotice } from "./ToastNotice.tsx";

export interface PaperPageError {
  title: string;
  body: string;
}

export interface DirectPdfOpenResult {
  sourceLabel: string;
  isDirectPdf: boolean;
}

export interface PaperPageProps {
  paper: PaperItem;
  onOpenExternal: (paperId: string, kind: PaperLinkKind) => Promise<ExternalOpenOutcome>;
  onOpenDirectPdf?: (paper: PaperItem) => Promise<DirectPdfOpenResult | null>;
  onPreviewPdf?: (paper: PaperItem) => void;
  onOpenStudio?: (paper: PaperItem) => void;
  onImportMarks?: (paperId: string) => void;
  importing?: boolean;
  onShowHistory: (paperId: string) => void;
  onReadNote?: (paperId: string) => Promise<string>;
  onSaveNote?: (paperId: string, content: string) => Promise<void>;
  onReadNoteStatus?: (paperId: string) => Promise<NoteReadResult>;
  onSaveNoteStatus?: (
    paperId: string,
    content: string,
    expectedHash?: string | null,
  ) => Promise<NoteSaveResult>;
  onCheckPurgeCleanup?: (paperId: string) => Promise<PurgeCleanupStatus>;
  onCleanupPurgedFiles?: (paperId: string) => Promise<number>;
  onExportObsidian?: (paperId: string, title: string) => Promise<ObsidianExportReport | null>;
  onForgetPaper?: (paperId: string) => Promise<number>;
  error?: PaperPageError | null;
}

export function PaperPage({
  paper,
  onOpenExternal,
  onOpenDirectPdf,
  onPreviewPdf,
  onOpenStudio,
  onImportMarks,
  importing = false,
  onShowHistory,
  onReadNote,
  onSaveNote,
  onReadNoteStatus,
  onSaveNoteStatus,
  onCheckPurgeCleanup,
  onCleanupPurgedFiles,
  onExportObsidian,
  onForgetPaper,
  error,
}: PaperPageProps) {
  const [opening, setOpening] = useState(false);
  const [resolvingPdf, setResolvingPdf] = useState(false);
  const [preset, setPreset] = useState<QuotePreset>("obsidian");
  const [noteText, setNoteText] = useState("");
  const [noteHash, setNoteHash] = useState<string | null>(null);
  const [noteOutsideEdit, setNoteOutsideEdit] = useState(false);
  const [noteTooLargeError, setNoteTooLargeError] = useState(false);
  const [purgeHiddenFiles, setPurgeHiddenFiles] = useState(0);
  const [purgeDismissed, setPurgeDismissed] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setConfirmForget(false);
    setNotice(null);
    setNoteOutsideEdit(false);
    setNoteTooLargeError(false);
    setPurgeHiddenFiles(0);
    setPurgeDismissed(false);

    if (onReadNoteStatus) {
      void onReadNoteStatus(paper.id).then((loaded) => {
        if (!cancelled) {
          setNoteText(loaded.content);
          setNoteHash(loaded.hash);
          setNoteOutsideEdit(loaded.outsideEdit);
        }
      });
    } else if (onReadNote) {
      void onReadNote(paper.id).then((text) => {
        if (!cancelled) {
          setNoteText(text);
          setNoteHash(null);
        }
      });
    } else {
      setNoteText("");
      setNoteHash(null);
    }

    if (onCheckPurgeCleanup) {
      void onCheckPurgeCleanup(paper.id).then(
        (status) => {
          if (!cancelled && status.hiddenFiles > 0) {
            setPurgeHiddenFiles(status.hiddenFiles);
          }
        },
        () => {},
      );
    }
    return () => { cancelled = true; };
  }, [paper.id, onReadNote, onReadNoteStatus, onCheckPurgeCleanup]);

  const requestLink = async (kind: PaperLinkKind) => {
    setOpening(true);
    try {
      await onOpenExternal(paper.id, kind);
    } catch {
      // The parent maps typed core/Tauri codes into the ErrorBanner copy.
    } finally {
      setOpening(false);
    }
  };

  const handleDirectPdf = async () => {
    if (!onOpenDirectPdf || !paper.doiDisplay) return;
    setResolvingPdf(true);
    setNotice(null);
    try {
      const result = await onOpenDirectPdf(paper);
      if (result) {
        setNotice(
          result.isDirectPdf
            ? t("paper.pdf.opening", { source: result.sourceLabel })
            : t("paper.pdf.fallback"),
        );
      }
    } finally {
      setResolvingPdf(false);
    }
  };

  const sampleQuoteText = `${paper.title} — reading quote`;
  const formattedQuote = formatQuoteWithPreset(paper, sampleQuoteText, 1, preset);

  const handleCopyQuote = async () => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(formattedQuote);
    }
    setNotice(t("quote.copy.done"));
  };

  const handleSaveNote = async () => {
    if (!onSaveNoteStatus && !onSaveNote) return;
    setNoteTooLargeError(false);
    try {
      if (onSaveNoteStatus) {
        const res = await onSaveNoteStatus(paper.id, noteText, noteHash);
        setNoteHash(res.hash);
        if (res.outsideEdit) setNoteOutsideEdit(true);
      } else if (onSaveNote) {
        await onSaveNote(paper.id, noteText);
      }
      setNotice(t("notes.saved"));
    } catch (err) {
      if (err instanceof ZoteroError && err.code === "too_large") {
        setNoteTooLargeError(true);
        return;
      }
      throw err;
    }
  };

  const handleCleanupPurgedFiles = async () => {
    if (!onCleanupPurgedFiles) return;
    await onCleanupPurgedFiles(paper.id);
    setPurgeHiddenFiles(0);
    setNotice(t("forget.banner.done"));
  };

  const handleExportObsidian = async () => {
    if (!onExportObsidian) return;
    const report = await onExportObsidian(paper.id, paper.title);
    if (!report) return;
    if (report.skipped > 0) {
      setNotice(t("obsidian.export.skipped", { count: report.skipped }));
    } else {
      setNotice(t("obsidian.export.done", { count: report.written, folder: report.targetPath }));
    }
  };

  const handleForget = async () => {
    if (!onForgetPaper) return;
    await onForgetPaper(paper.id);
    setConfirmForget(false);
    setNoteText("");
    setNotice(t("forget.done", { paper: paper.title }));
  };

  const doiReason = paper.linkAvailability.doi === "no_doi" ? t("paper.missing.no_doi") : null;
  const pdfReason = paper.linkAvailability.pdf === "no_pdf"
    ? t("paper.missing.no_pdf")
    : paper.linkAvailability.pdf === "no_zotero_key"
      ? t("paper.missing.no_zotero_key")
      : null;
  const zoteroReason = paper.linkAvailability.item === "no_zotero_key" ? t("paper.missing.no_zotero_key") : null;

  const hasDoi = Boolean(paper.doiDisplay) && paper.linkAvailability.doi === "available";
  const hasMarks = paper.marksCount > 0;
  const canImport = paper.linkAvailability.pdf === "available";

  return (
    <article className="st-paper-page" data-testid="paper-page">
      <header className="st-paper-header">
        <div className="st-paper-header-top">
          <div className="st-paper-title-group">
            <h1 id="paper-page-title">{paper.title}</h1>
            <dl className="st-paper-meta">
              {paper.authors && (
                <div>
                  <dt>{t("paper.authors")}</dt>
                  <dd>{paper.authors}{paper.year ? ` · ${paper.year}` : ""}</dd>
                </div>
              )}
              <div>
                <dt>{t("paper.doi")}</dt>
                <dd>
                  {hasDoi && onOpenDirectPdf ? (
                    <button
                      type="button"
                      className="st-doi-link-chip"
                      disabled={resolvingPdf}
                      onClick={() => void handleDirectPdf()}
                      data-testid="doi-direct-chip"
                    >
                      <span>{paper.doiDisplay}</span>
                      <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M5 11L11 5M6 5h5v5" />
                      </svg>
                    </button>
                  ) : (
                    paper.doiDisplay ?? t("paper.no_doi")
                  )}
                </dd>
              </div>
            </dl>
          </div>
          <span className={`st-paper-marks-count ${hasMarks ? "has-marks" : ""}`.trim()}>
            {paper.marksCount === 1
              ? t("paper.marks_count.one")
              : t("paper.marks_count", { count: paper.marksCount })}
          </span>
        </div>

        {/* Single Clear Primary CTA + Direct Reading Actions */}
        <div className="st-paper-cta-bar">
          {onOpenStudio ? (
            <Button
              variant="accent"
              onClick={() => onOpenStudio(paper)}
              data-testid="open-studio-btn"
            >
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11.5 2.5l2 2-7.5 7.5H4v-2l7.5-7.5z" />
              </svg>
              {t("paper.studio.open")}
            </Button>
          ) : null}

          {hasMarks || !onImportMarks ? (
            <Button
              variant="primary"
              onClick={() => onShowHistory(paper.id)}
              data-testid="open-timeline-btn"
            >
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="4" cy="4" r="1.75" />
                <circle cx="4" cy="12" r="1.75" />
                <path d="M4 5.75v4.5M8 4h5M8 8h4M8 12h5" />
              </svg>
              {t("history.timeline.open")}
            </Button>
          ) : (
            <Button
              variant="primary"
              onClick={() => onImportMarks(paper.id)}
              disabled={importing || !canImport}
              data-testid="import-marks-btn"
            >
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 2.5v8M5 7.5L8 10.5l3-3M3 13h10" />
              </svg>
              {t("papers.import.action")}
            </Button>
          )}

          {onOpenDirectPdf && hasDoi && (
            <Button
              variant="secondary"
              disabled={resolvingPdf}
              onClick={() => void handleDirectPdf()}
              data-testid="open-pdf-direct-btn"
            >
              <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 2.5h5.5L12.5 5.5v8a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1z" />
                <path d="M9.5 2.5v3h3" />
              </svg>
              {t("paper.open_pdf_direct")}
            </Button>
          )}

          {onPreviewPdf && hasDoi && (
            <Button
              variant="secondary"
              onClick={() => onPreviewPdf(paper)}
              data-testid="preview-pdf-btn"
            >
              {t("paper.preview_pdf")}
            </Button>
          )}

          {hasMarks && onImportMarks && (
            <Button
              variant="secondary"
              onClick={() => onImportMarks(paper.id)}
              disabled={importing || !canImport}
              data-testid="import-marks-btn"
            >
              {t("papers.import.action")}
            </Button>
          )}

          {!hasMarks && onImportMarks && (
            <Button
              variant="secondary"
              onClick={() => onShowHistory(paper.id)}
              data-testid="open-timeline-btn"
            >
              {t("history.timeline.open")}
            </Button>
          )}
        </div>
      </header>

      {error && <ErrorBanner title={error.title} body={error.body} />}
      {notice && <ToastNotice message={notice} visible onDismiss={() => setNotice(null)} />}

      {purgeHiddenFiles > 0 && !purgeDismissed && onCleanupPurgedFiles && (
        <section className="st-purge-cleanup-banner" role="status" data-testid="purge-cleanup-banner">
          <p>{t("forget.banner", { paper: paper.title, count: purgeHiddenFiles })}</p>
          <div className="st-purge-cleanup-actions">
            <Button
              size="small"
              variant="destructive"
              onClick={() => void handleCleanupPurgedFiles()}
              data-testid="cleanup-purged-btn"
            >
              {t("forget.banner.action")}
            </Button>
            <Button
              size="small"
              variant="ghost"
              onClick={() => setPurgeDismissed(true)}
              data-testid="dismiss-purge-banner-btn"
            >
              {t("forget.banner.dismiss")}
            </Button>
          </div>
        </section>
      )}

      {/* Structured Action Rows — Zero Awkward Gaps */}
      <section className="st-paper-action-panel" aria-labelledby="paper-reading-actions-label">
        <div className="st-paper-action-group">
          <span id="paper-reading-actions-label" className="st-action-group-label">{t("paper.actions.reading")}</span>
          <div className="st-paper-actions">
            <div className="st-paper-action">
              <Button
                variant="secondary"
                size="small"
                disabled={opening || paper.linkAvailability.doi !== "available"}
                aria-describedby={doiReason ? `${paper.id}-doi-unavailable` : undefined}
                onClick={() => void requestLink("doi")}
              >
                {t("paper.open_doi")}
              </Button>
              {doiReason && <p id={`${paper.id}-doi-unavailable`} className="st-paper-disabled-reason">{doiReason}</p>}
            </div>
            <div className="st-paper-action">
              <Button
                variant="secondary"
                size="small"
                disabled={opening || paper.linkAvailability.pdf !== "available"}
                aria-describedby={pdfReason ? `${paper.id}-pdf-unavailable` : undefined}
                onClick={() => void requestLink("zotero_pdf")}
              >
                {t("paper.open_pdf_zotero")}
              </Button>
              {pdfReason && <p id={`${paper.id}-pdf-unavailable`} className="st-paper-disabled-reason">{pdfReason}</p>}
            </div>
            <div className="st-paper-action">
              <Button
                variant="secondary"
                size="small"
                disabled={opening || paper.linkAvailability.item !== "available"}
                aria-describedby={zoteroReason ? `${paper.id}-zotero-unavailable` : undefined}
                onClick={() => void requestLink("zotero_select")}
              >
                {t("paper.show_zotero")}
              </Button>
              {zoteroReason && <p id={`${paper.id}-zotero-unavailable`} className="st-paper-disabled-reason">{zoteroReason}</p>}
            </div>
          </div>
        </div>

        {(onExportObsidian || onForgetPaper) && (
          <div className="st-paper-action-group st-paper-action-group-split">
            <span className="st-action-group-label">{t("paper.actions.history")}</span>
            <div className="st-paper-secondary-actions">
              {onExportObsidian && (
                <div className="st-obsidian-export-wrap">
                  <Button
                    variant="secondary"
                    size="small"
                    onClick={() => void handleExportObsidian()}
                    data-testid="export-obsidian-btn"
                  >
                    {t("obsidian.export.action")}
                  </Button>
                  <span className="st-field-hint" data-testid="obsidian-oneway-hint">
                    {t("obsidian.export.oneway")}
                  </span>
                </div>
              )}
              {onForgetPaper && !confirmForget && (
                <Button
                  variant="destructive"
                  size="small"
                  onClick={() => setConfirmForget(true)}
                  data-testid="forget-paper-btn"
                >
                  {t("forget.action")}
                </Button>
              )}
            </div>
          </div>
        )}
      </section>

      {confirmForget && onForgetPaper && (
        <section className="st-forget-confirm" role="alertdialog" aria-labelledby="forget-confirm-title">
          <h2 id="forget-confirm-title">{t("forget.confirm.title")}</h2>
          <p>{t("forget.confirm.body", { paper: paper.title })}</p>
          <div className="st-forget-confirm-actions">
            <Button variant="destructive" size="small" onClick={() => void handleForget()} data-testid="confirm-forget-btn">
              {t("forget.confirm.action")}
            </Button>
            <Button variant="secondary" size="small" onClick={() => setConfirmForget(false)}>
              {t("forget.cancel")}
            </Button>
          </div>
        </section>
      )}

      {/* Quote Preset Preview (R-15, R-38) */}
      <section className="st-quote-box" aria-label={t("quote.preset.label")}>
        <div className="st-quote-header">
          <label className="st-quote-preset-label">
            <span>{t("quote.preset.label")}</span>
            <select
              className="st-select"
              value={preset}
              onChange={(event) => setPreset(event.currentTarget.value as QuotePreset)}
              data-testid="quote-preset-select"
            >
              <option value="obsidian">{t("quote.preset.obsidian")}</option>
              <option value="pandoc">{t("quote.preset.pandoc")}</option>
              <option value="plain">{t("quote.preset.plain")}</option>
            </select>
          </label>
          <Button size="small" variant="secondary" onClick={() => void handleCopyQuote()} data-testid="copy-quote-btn">
            {t("quote.copy.action")}
          </Button>
        </div>
        <pre className="st-quote-preview" data-testid="quote-preview">{formattedQuote}</pre>
      </section>

      {/* Plain Markdown Notes (R-14) */}
      {(onSaveNoteStatus || onSaveNote) && (
        <section className="st-notes-box" aria-labelledby="paper-notes-title">
          <div className="st-notes-header">
            <h2 id="paper-notes-title">{t("notes.title")}</h2>
            <Button size="small" variant="accent" onClick={() => void handleSaveNote()} data-testid="save-note-btn">
              {t("notes.save.action")}
            </Button>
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
            rows={5}
            value={noteText}
            onChange={(event) => {
              setNoteText(event.currentTarget.value);
              if (noteTooLargeError) setNoteTooLargeError(false);
            }}
            placeholder={t("notes.placeholder")}
            data-testid="notes-textarea"
          />
        </section>
      )}
    </article>
  );
}
