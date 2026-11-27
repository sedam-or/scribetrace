import { useEffect, useState } from "react";

import type { ExternalOpenOutcome, ObsidianExportReport, PaperItem, PaperLinkKind } from "../rpc/types.ts";
import { t } from "../strings.ts";
import { formatQuoteWithPreset, type QuotePreset } from "../utils/quotes.ts";
import { Button } from "./Button.tsx";
import { ErrorBanner } from "./ErrorBanner.tsx";
import { ToastNotice } from "./ToastNotice.tsx";

export interface PaperPageError {
  title: string;
  body: string;
}

export interface PaperPageProps {
  paper: PaperItem;
  onOpenExternal: (paperId: string, kind: PaperLinkKind) => Promise<ExternalOpenOutcome>;
  onShowHistory: (paperId: string) => void;
  onReadNote?: (paperId: string) => Promise<string>;
  onSaveNote?: (paperId: string, content: string) => Promise<void>;
  onExportObsidian?: (paperId: string, title: string) => Promise<ObsidianExportReport | null>;
  onForgetPaper?: (paperId: string) => Promise<number>;
  error?: PaperPageError | null;
}

export function PaperPage({
  paper,
  onOpenExternal,
  onShowHistory,
  onReadNote,
  onSaveNote,
  onExportObsidian,
  onForgetPaper,
  error,
}: PaperPageProps) {
  const [opening, setOpening] = useState(false);
  const [preset, setPreset] = useState<QuotePreset>("obsidian");
  const [noteText, setNoteText] = useState("");
  const [confirmForget, setConfirmForget] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setConfirmForget(false);
    setNotice(null);
    if (!onReadNote) {
      setNoteText("");
      return () => { cancelled = true; };
    }
    void onReadNote(paper.id).then((text) => {
      if (!cancelled) setNoteText(text);
    });
    return () => { cancelled = true; };
  }, [paper.id, onReadNote]);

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

  const sampleQuoteText = `${paper.title} — reading quote`;
  const formattedQuote = formatQuoteWithPreset(paper, sampleQuoteText, 1, preset);

  const handleCopyQuote = async () => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(formattedQuote);
    }
    setNotice(t("quote.copy.done"));
  };

  const handleSaveNote = async () => {
    if (!onSaveNote) return;
    await onSaveNote(paper.id, noteText);
    setNotice(t("notes.saved"));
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

  return (
    <article className="st-paper-page" data-testid="paper-page">
      <header className="st-paper-header">
        <h1 id="paper-page-title">{paper.title}</h1>
        <dl className="st-paper-meta">
          {paper.authors && (
            <div>
              <dt>{t("paper.authors")}</dt>
              <dd>{paper.authors}</dd>
            </div>
          )}
          <div>
            <dt>{t("paper.doi")}</dt>
            <dd>{paper.doiDisplay ?? t("paper.no_doi")}</dd>
          </div>
        </dl>
        <p className="st-paper-marks-count">
          {paper.marksCount === 1
            ? t("paper.marks_count.one")
            : t("paper.marks_count", { count: paper.marksCount })}
        </p>
      </header>

      {error && <ErrorBanner title={error.title} body={error.body} />}

      <section className="st-paper-actions" aria-labelledby="paper-page-title">
        <div className="st-paper-action">
          <Button
            variant="primary"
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
            disabled={opening || paper.linkAvailability.item !== "available"}
            aria-describedby={zoteroReason ? `${paper.id}-zotero-unavailable` : undefined}
            onClick={() => void requestLink("zotero_select")}
          >
            {t("paper.show_zotero")}
          </Button>
          {zoteroReason && <p id={`${paper.id}-zotero-unavailable`} className="st-paper-disabled-reason">{zoteroReason}</p>}
        </div>
      </section>

      <div className="st-paper-secondary-actions">
        <Button variant="ghost" onClick={() => onShowHistory(paper.id)}>
          {t("history.timeline.open")}
        </Button>
        {onExportObsidian && (
          <Button
            variant="secondary"
            size="small"
            onClick={() => void handleExportObsidian()}
            data-testid="export-obsidian-btn"
          >
            {t("obsidian.export.action")}
          </Button>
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

      {notice && <ToastNotice message={notice} visible />}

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
      {onSaveNote && (
        <section className="st-notes-box" aria-labelledby="paper-notes-title">
          <div className="st-notes-header">
            <h2 id="paper-notes-title">{t("notes.title")}</h2>
            <Button size="small" variant="primary" onClick={() => void handleSaveNote()} data-testid="save-note-btn">
              {t("notes.save.action")}
            </Button>
          </div>
          <textarea
            className="st-notes-textarea"
            rows={5}
            value={noteText}
            onChange={(event) => setNoteText(event.currentTarget.value)}
            placeholder={t("notes.placeholder")}
            data-testid="notes-textarea"
          />
        </section>
      )}

    </article>
  );
}
