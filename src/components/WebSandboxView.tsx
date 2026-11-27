import { useEffect, useState, type ChangeEvent } from "react";

import { resolvePaperLink, type PaperLinkResolution } from "../rpc/web-oa-adapter.ts";
import { t } from "../strings.ts";
import { Button } from "./Button.tsx";
import { ErrorBanner } from "./ErrorBanner.tsx";
import { ToastNotice } from "./ToastNotice.tsx";

interface WebMark {
  id: string;
  ts: string;
  text: string;
}

async function computeFingerprint(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle?.digest) {
    const hash = await crypto.subtle.digest("SHA-256", buffer);
    const hex = Array.from(new Uint8Array(hash))
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return `sha256:${hex}`;
  }
  return `size:${buffer.byteLength}`;
}

export interface WebSandboxViewProps {
  oaProxyUrl?: string;
}

/** Client-side Web Sandbox for local PDF reading, Open-Access link resolution, and milestone export (R-40..R-43). */
export function WebSandboxView({ oaProxyUrl }: WebSandboxViewProps) {
  const [linkInput, setLinkInput] = useState("");
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"pdf" | "reflow">("pdf");
  const [paperTitle, setPaperTitle] = useState<string | null>(null);
  const [paperMeta, setPaperMeta] = useState<string | null>(null);
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [closedNotice, setClosedNotice] = useState<string | null>(null);
  const [marks, setMarks] = useState<WebMark[]>([]);
  const [markDraft, setMarkDraft] = useState("");

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (!file) return;
    setError(null);
    setClosedNotice(null);

    const buffer = await file.arrayBuffer();
    const fp = await computeFingerprint(buffer);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    const blobUrl = URL.createObjectURL(file);

    setObjectUrl(blobUrl);
    setPdfUrl(blobUrl);
    setFingerprint(fp);
    setPaperTitle(file.name);
    setPaperMeta(`${Math.round(file.size / 1024)} KB · Local OPFS/Memory`);
  };

  const handleOpenLink = async () => {
    setError(null);
    setClosedNotice(null);
    setResolving(true);
    try {
      const result: PaperLinkResolution = await resolvePaperLink(linkInput, oaProxyUrl);
      setPaperTitle(result.title);
      setPaperMeta(`${result.authors} · ${result.year}${result.doi ? ` · ${result.doi}` : ""}`);
      if (result.kind === "oa_pdf") {
        setPdfUrl(result.pdfUrl);
        setFingerprint(`oa:${result.doi ?? result.title.slice(0, 16)}`);
      } else {
        setPdfUrl(null);
        setClosedNotice(result.abstractText);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setResolving(false);
    }
  };

  const handleAddMark = () => {
    const text = markDraft.trim();
    if (!text) return;
    setMarks((prev) => [
      { id: `web-${Date.now()}`, ts: new Date().toISOString(), text },
      ...prev,
    ]);
    setMarkDraft("");
  };

  const handleCopyMarkdown = async () => {
    const lines = [
      `# ${paperTitle ?? "Web Sandbox Paper"}`,
      fingerprint ? `- Fingerprint: \`${fingerprint}\`` : "",
      "",
      ...marks.map((m) => `> ${m.text}\n> — ${m.ts}`),
    ].filter(Boolean);
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(lines.join("\n"));
    }
    setNotice(t("quote.copy.done"));
  };

  const handleDownloadJsonl = () => {
    const jsonl = marks
      .map((m, idx) =>
        JSON.stringify({
          v: 1,
          id: m.id,
          device: "web-sandbox",
          seq: idx + 1,
          ts: m.ts,
          author: "Me",
          type: "mark_import",
          payload: { key: m.id, kind: "highlight", text: m.text, comment: null, color: "#ffd400", page_index: 0 },
        }),
      )
      .join("\n");
    const blob = new Blob([jsonl + (jsonl ? "\n" : "")], { type: "application/x-ndjson" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "scribetrace-web.jsonl";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="st-web-sandbox" data-testid="web-sandbox-view" aria-labelledby="web-sandbox-title">
      <header className="st-web-header">
        <h1 id="web-sandbox-title">{t("web.title")}</h1>
        <p className="st-setup-intro">{t("web.intro")}</p>
      </header>

      <div className="st-web-controls">
        <input
          type="text"
          className="st-input st-web-link-input"
          value={linkInput}
          onChange={(event) => setLinkInput(event.currentTarget.value)}
          placeholder={t("web.link.placeholder")}
          aria-label={t("web.link.placeholder")}
          data-testid="web-link-input"
        />
        <Button size="small" variant="primary" disabled={resolving} onClick={() => void handleOpenLink()} data-testid="web-open-link-btn">
          {t("web.link.open")}
        </Button>
        <label className="st-btn st-btn-secondary st-btn-sm">
          <span>{t("web.drop.label")}</span>
          <input type="file" accept=".pdf,application/pdf" className="st-sr-only-input" onChange={(e) => void handleFileChange(e)} data-testid="web-pdf-file-input" />
        </label>
      </div>

      {error && <ErrorBanner title={t("paper.error.title")} body={error} />}
      {notice && <ToastNotice message={notice} visible />}

      {closedNotice && (
        <div className="st-web-closed" role="status" data-testid="web-closed-notice">
          <strong>{t("web.closed.notice")}</strong>
          <p>{closedNotice}</p>
        </div>
      )}

      {(paperTitle || pdfUrl) && (
        <div className="st-web-reader-meta">
          <div>
            <strong>{paperTitle}</strong>
            {paperMeta && <span className="st-web-meta-sub"> · {paperMeta}</span>}
            {fingerprint && <span className="st-web-meta-sub"> · {t("web.fingerprint.label")}: <code>{fingerprint}</code></span>}
          </div>
          <div className="st-web-mode-bar">
            <Button size="small" variant={viewMode === "pdf" ? "primary" : "secondary"} onClick={() => setViewMode("pdf")}>
              {t("web.mode.pdf")}
            </Button>
            <Button size="small" variant={viewMode === "reflow" ? "primary" : "secondary"} onClick={() => setViewMode("reflow")}>
              {t("web.mode.reflow")}
            </Button>
          </div>
        </div>
      )}

      {pdfUrl && viewMode === "pdf" && (
        <object data={pdfUrl} type="application/pdf" className="st-web-pdf-frame" aria-label={paperTitle ?? "PDF"} data-testid="web-pdf-frame">
          <p>{paperTitle}</p>
        </object>
      )}

      <section className="st-web-marks">
        <div className="st-web-mark-form">
          <input
            type="text"
            className="st-input"
            value={markDraft}
            onChange={(event) => setMarkDraft(event.currentTarget.value)}
            placeholder={t("web.mark.placeholder")}
            aria-label={t("web.mark.placeholder")}
            data-testid="web-mark-input"
          />
          <Button size="small" variant="primary" onClick={handleAddMark} data-testid="web-mark-add-btn">
            {t("web.mark.add")}
          </Button>
          <Button size="small" variant="secondary" onClick={() => void handleCopyMarkdown()} disabled={marks.length === 0}>
            {t("web.export.markdown")}
          </Button>
          <Button size="small" variant="secondary" onClick={handleDownloadJsonl} disabled={marks.length === 0}>
            {t("web.export.jsonl")}
          </Button>
        </div>

        <ul className="st-web-mark-list">
          {marks.map((mark) => (
            <li key={mark.id} className="st-web-mark-item">
              <p>{mark.text}</p>
              <span>{mark.ts}</span>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}
