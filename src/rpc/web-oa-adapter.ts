export type PaperLinkResolution =
  | {
      kind: "oa_pdf";
      title: string;
      authors: string;
      year: string;
      doi: string | null;
      pdfUrl: string;
      sourceLabel: string;
      bodyParagraphs: string[];
    }
  | {
      kind: "closed_access";
      title: string;
      authors: string;
      year: string;
      doi: string | null;
      abstractText: string;
      bodyParagraphs: string[];
    };

export interface DirectPdfResolution {
  url: string;
  sourceLabel: string;
  isDirectPdf: boolean;
}

/** Converts any DOI, arXiv ID, or string into a path-safe PaperId (`[A-Za-z0-9_-]{1,128}`). */
export function normalizePaperId(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (cleaned || "paper_untitled").slice(0, 120);
}

/** Reconstructs readable paragraphs from an OpenAlex `abstract_inverted_index` map. */
export function reconstructOpenAlexAbstract(
  invertedIndex: Record<string, number[]> | null | undefined,
): string[] {
  if (!invertedIndex || typeof invertedIndex !== "object") return [];
  const words: string[] = [];
  for (const [token, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === "number" && pos >= 0 && pos < 4000) {
        words[pos] = token;
      }
    }
  }
  const text = words.filter(Boolean).join(" ").trim();
  if (!text) return [];
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z0-9])/);
  const paragraphs: string[] = [];
  for (let i = 0; i < sentences.length; i += 3) {
    const chunk = sentences.slice(i, i + 3).join(" ").trim();
    if (chunk) paragraphs.push(chunk);
  }
  return paragraphs.length > 0 ? paragraphs : [text];
}

/** Extracts a normalized arXiv ID or DOI from user input without issuing network calls. */
export function parsePaperIdentifier(
  rawInput: string,
): { kind: "arxiv"; id: string } | { kind: "doi"; doi: string } | { kind: "url"; url: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const arxivMatch =
    trimmed.match(/arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}(?:v[0-9]+)?)/i) ??
    trimmed.match(/^arxiv:([0-9]{4}\.[0-9]{4,5}(?:v[0-9]+)?)$/i) ??
    trimmed.match(/(?:https?:\/\/(?:dx\.)?doi\.org\/|^doi:\s*)?10\.48550\/arxiv\.([0-9]{4}\.[0-9]{4,5}(?:v[0-9]+)?)/i);
  if (arxivMatch?.[1]) {
    return { kind: "arxiv", id: arxivMatch[1] };
  }

  const doiMatch = trimmed.match(/(?:https?:\/\/(?:dx\.)?doi\.org\/|^doi:\s*)?(10\.\d{4,9}\/[^\s]+)/i);
  if (doiMatch?.[1]) {
    return { kind: "doi", doi: doiMatch[1].replace(/[.,;)]+$/, "") };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return { kind: "url", url: trimmed };
  }
  return null;
}

function pickHttpsPdfUrl(candidates: Array<string | null | undefined>): string | null {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const cleaned = candidate.trim();
    if (/^https:\/\//i.test(cleaned)) {
      return cleaned;
    }
  }
  return null;
}

/**
 * Resolves a paper DOI directly into an open-access `.pdf` URL whenever available
 * (instant direct URL for arXiv DOIs, OpenAlex OA PDF lookup for publisher DOIs,
 * or graceful fallback to `https://doi.org/...` if closed access).
 */
export async function resolveDirectPdfUrl(doi: string): Promise<DirectPdfResolution> {
  const parsed = parsePaperIdentifier(doi);
  if (parsed?.kind === "arxiv") {
    return {
      url: `https://arxiv.org/pdf/${parsed.id}.pdf`,
      sourceLabel: "arXiv Direct PDF",
      isDirectPdf: true,
    };
  }

  const normalizedDoi = parsed?.kind === "doi" ? parsed.doi : doi.trim();
  const fallbackDoiUrl = `https://doi.org/${encodeURI(normalizedDoi)}`;

  try {
    const apiUrl = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(normalizedDoi)}`;
    const response = await fetch(apiUrl, { headers: { Accept: "application/json" } });
    if (response.ok) {
      const data = (await response.json()) as {
        open_access?: { is_oa?: boolean; oa_url?: string | null };
        primary_location?: { pdf_url?: string | null } | null;
        best_oa_location?: { pdf_url?: string | null; landing_page_url?: string | null } | null;
        locations?: Array<{ pdf_url?: string | null; is_oa?: boolean }>;
      };
      const locationPdfs = (data.locations ?? [])
        .filter((loc) => loc.pdf_url)
        .map((loc) => loc.pdf_url);
      const pdfUrl = pickHttpsPdfUrl([
        data.best_oa_location?.pdf_url,
        data.primary_location?.pdf_url,
        ...locationPdfs,
        data.open_access?.is_oa && data.open_access.oa_url?.toLowerCase().includes(".pdf")
          ? data.open_access.oa_url
          : null,
      ]);
      if (pdfUrl) {
        return {
          url: pdfUrl,
          sourceLabel: "OpenAlex Direct PDF",
          isDirectPdf: true,
        };
      }
      const oaUrl = pickHttpsPdfUrl([data.open_access?.is_oa ? data.open_access.oa_url : null]);
      if (oaUrl) {
        return {
          url: oaUrl,
          sourceLabel: "Open Access Copy",
          isDirectPdf: false,
        };
      }
    }
  } catch {
    // Offline or blocked; fall back cleanly to the canonical DOI link.
  }

  return {
    url: fallbackDoiUrl,
    sourceLabel: "DOI Landing Page",
    isDirectPdf: false,
  };
}

interface OpenAlexWork {
  title?: string;
  publication_year?: number;
  authorships?: Array<{ author?: { display_name?: string } }>;
  abstract_inverted_index?: Record<string, number[]> | null;
  open_access?: { is_oa?: boolean; oa_url?: string | null };
  primary_location?: { pdf_url?: string | null } | null;
  best_oa_location?: { pdf_url?: string | null; landing_page_url?: string | null } | null;
  locations?: Array<{ pdf_url?: string | null }>;
}

/**
 * Resolves a pasted paper URL/DOI/arXiv identifier against OpenAlex (or arXiv OA directly).
 * Only this adapter file is permitted to call `fetch` for the Web Sandbox (R-41).
 */
export async function resolvePaperLink(
  rawInput: string,
  proxyBaseUrl?: string,
): Promise<PaperLinkResolution> {
  const parsed = parsePaperIdentifier(rawInput);
  if (!parsed) {
    throw new Error("Enter a valid DOI, arXiv link, or HTTPS paper URL.");
  }

  if (parsed.kind === "arxiv") {
    const directPdf = `https://arxiv.org/pdf/${parsed.id}.pdf`;
    const doi = `10.48550/arXiv.${parsed.id}`;
    let title = `arXiv:${parsed.id}`;
    let authors = "arXiv Preprint";
    let year = parsed.id.slice(0, 2) ? `20${parsed.id.slice(0, 2)}` : "n.d.";
    let bodyParagraphs: string[] = [
      `Direct Open-Access PDF resolved at ${directPdf}. Select any passage here to highlight, switch to Draw Ink for margin sketches, or open the native PDF viewer.`,
    ];

    try {
      const apiUrl = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}`;
      const response = await fetch(apiUrl, { headers: { Accept: "application/json" } });
      if (response.ok) {
        const data = (await response.json()) as OpenAlexWork;
        if (data.title) title = data.title;
        const firstAuthor = data.authorships?.[0]?.author?.display_name;
        if (firstAuthor) {
          authors = (data.authorships?.length ?? 0) > 1 ? `${firstAuthor} et al.` : firstAuthor;
        }
        if (data.publication_year) year = String(data.publication_year);
        const reconstructed = reconstructOpenAlexAbstract(data.abstract_inverted_index);
        if (reconstructed.length > 0) bodyParagraphs = reconstructed;
      }
    } catch {
      // Offline or blocked; arXiv direct PDF remains immediately available.
    }

    return {
      kind: "oa_pdf",
      title,
      authors,
      year,
      doi,
      pdfUrl: proxyBaseUrl ? `${proxyBaseUrl}?url=${encodeURIComponent(directPdf)}` : directPdf,
      sourceLabel: "arXiv Direct PDF",
      bodyParagraphs,
    };
  }

  if (parsed.kind === "doi") {
    const apiUrl = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(parsed.doi)}`;
    const response = await fetch(apiUrl, { headers: { Accept: "application/json" } });
    if (!response.ok) {
      throw new Error(`OpenAlex lookup returned HTTP ${response.status}`);
    }
    const data = (await response.json()) as OpenAlexWork;

    const title = data.title ?? parsed.doi;
    const firstAuthor = data.authorships?.[0]?.author?.display_name ?? "Unknown author";
    const authors = (data.authorships?.length ?? 0) > 1 ? `${firstAuthor} et al.` : firstAuthor;
    const year = data.publication_year ? String(data.publication_year) : "n.d.";
    const reconstructed = reconstructOpenAlexAbstract(data.abstract_inverted_index);
    const oaPdf = pickHttpsPdfUrl([
      data.best_oa_location?.pdf_url,
      data.primary_location?.pdf_url,
      ...(data.locations ?? []).map((loc) => loc.pdf_url),
      data.open_access?.oa_url,
    ]);

    if (data.open_access?.is_oa && oaPdf) {
      return {
        kind: "oa_pdf",
        title,
        authors,
        year,
        doi: parsed.doi,
        pdfUrl: proxyBaseUrl ? `${proxyBaseUrl}?url=${encodeURIComponent(oaPdf)}` : oaPdf,
        sourceLabel: "OpenAlex Verified OA",
        bodyParagraphs:
          reconstructed.length > 0
            ? reconstructed
            : [
                `Open-Access PDF resolved at ${oaPdf}. Highlight passages here or switch to PDF View to inspect the document directly.`,
              ],
      };
    }

    const abstractFallback =
      "No legal Open-Access PDF was found on OpenAlex. Drop your local PDF copy above or highlight this abstract directly.";
    return {
      kind: "closed_access",
      title,
      authors,
      year,
      doi: parsed.doi,
      abstractText: abstractFallback,
      bodyParagraphs: reconstructed.length > 0 ? reconstructed : [abstractFallback],
    };
  }

  const noticeText =
    "Paste a DOI or arXiv link for automatic Open-Access lookup, or open a local PDF directly.";
  return {
    kind: "closed_access",
    title: parsed.url,
    authors: "External link",
    year: "n.d.",
    doi: null,
    abstractText: noticeText,
    bodyParagraphs: [noticeText],
  };
}

/**
 * Dispatches a strictly anonymous Web Edition engagement counter event (`keepalive: true`,
 * `credentials: "omit"`). Never executes inside Tauri desktop builds.
 */
export async function postWebEngagementPayload(
  endpointUrl: string,
  payloadJson: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
    return false;
  }
  const url = endpointUrl.trim();
  if (
    !/^https:\/\//i.test(url) &&
    !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(url)
  ) {
    return false;
  }
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      mode: "cors",
      credentials: "omit",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: payloadJson,
    });
    return response.ok;
  } catch {
    return false;
  }
}
