import {
  extractTextFromPdfBuffer,
  parseArxivHtmlToParagraphs,
  parseEuropePmcXmlToParagraphs,
} from "../utils/fullPaperExtractor.ts";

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

export function normalizeDirectArxivPdfUrl(rawUrl: string): string {
  return rawUrl
    .trim()
    .replace(
      /^(https:\/\/(?:export\.)?arxiv\.org\/pdf\/[0-9]{4}\.[0-9]{4,5}(?:v[0-9]+)?)\.pdf$/i,
      "$1",
    );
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
      url: `https://arxiv.org/pdf/${parsed.id}`,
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
  ids?: { pmcid?: string | null; pmid?: string | null; arxiv?: string | null };
  authorships?: Array<{ author?: { display_name?: string } }>;
  abstract_inverted_index?: Record<string, number[]> | null;
  open_access?: { is_oa?: boolean; oa_url?: string | null };
  primary_location?: { pdf_url?: string | null; landing_page_url?: string | null } | null;
  best_oa_location?: { pdf_url?: string | null; landing_page_url?: string | null } | null;
  locations?: Array<{ pdf_url?: string | null; landing_page_url?: string | null }>;
}

const MAX_REMOTE_PDF_PREVIEW_BYTES = 20 * 1024 * 1024;

function extractArxivIdFromStrings(candidates: Array<string | null | undefined>): string | null {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const m = candidate.match(/arxiv\.org\/(?:abs|pdf|html)\/([0-9]{4}\.[0-9]{4,5}(?:v[0-9]+)?)/i);
    if (m?.[1]) return m[1];
  }
  return null;
}

function extractPmcIdFromStrings(candidates: Array<string | null | undefined>): string | null {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const m = candidate.match(/\b(PMC\d{4,10})\b/i);
    if (m?.[1]) return m[1].toUpperCase();
  }
  return null;
}

/** Fetches full semantic article paragraphs directly from `arxiv.org/html/<id>` (CORS `*`). */
export async function fetchArxivHtmlParagraphs(
  arxivId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  try {
    const cleanId = encodeURIComponent(arxivId.trim());
    const response = await fetchImpl(`https://arxiv.org/html/${cleanId}`, {
      headers: { Accept: "text/html" },
    });
    if (!response.ok) return [];
    const html = await response.text();
    if (!html || html.length < 80) return [];
    return parseArxivHtmlToParagraphs(html);
  } catch {
    return [];
  }
}

/** Fetches full Open-Access JATS XML paragraphs directly from Europe PMC (CORS `*`). */
export async function fetchEuropePmcParagraphs(
  pmcId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string[]> {
  try {
    const normalized = pmcId.trim().toUpperCase();
    if (!/^PMC\d{4,10}$/.test(normalized)) return [];
    const response = await fetchImpl(
      `https://www.ebi.ac.uk/europepmc/webservices/rest/${normalized}/fullTextXML`,
      { headers: { Accept: "application/xml, text/xml" } },
    );
    if (!response.ok) return [];
    const xml = await response.text();
    if (!xml || xml.length < 40) return [];
    return parseEuropePmcXmlToParagraphs(xml);
  } catch {
    return [];
  }
}

/**
 * Fetches an HTTPS PDF (CORS-enabled OA repository or `oa-proxy`) into a local same-origin
 * `blob:` URL for seamless multi-page browser PDF rendering and optional text extraction.
 * Returns `null` cleanly if blocked by remote CORS rules.
 */
export async function fetchPdfForBrowserView(
  pdfUrl: string,
  options: { extractText?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<{ blobUrl: string; extractedParagraphs: string[] } | null> {
  const cleanUrl = normalizeDirectArxivPdfUrl(pdfUrl);
  if (!/^https:\/\//i.test(cleanUrl)) return null;
  const fetchImpl = options.fetchImpl ?? fetch;

  try {
    const response = await fetchImpl(cleanUrl, {
      method: "GET",
      mode: "cors",
      credentials: "omit",
      headers: { Accept: "application/pdf" },
    });
    if (!response.ok) return null;
    const lenHeader = response.headers.get("content-length");
    if (lenHeader && Number(lenHeader) > MAX_REMOTE_PDF_PREVIEW_BYTES) return null;

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_REMOTE_PDF_PREVIEW_BYTES) return null;

    const bytes = new Uint8Array(buffer);
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    const hasPdfMagic =
      bytes.byteLength >= 4 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46;
    if (!hasPdfMagic && !contentType.includes("application/pdf")) {
      return null;
    }

    const extractedParagraphs = options.extractText ? await extractTextFromPdfBuffer(bytes) : [];
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    return { blobUrl, extractedParagraphs };
  } catch {
    return null;
  }
}

/**
 * Resolves a pasted paper URL/DOI/arXiv identifier against OpenAlex + full-text OA sources
 * (`arxiv.org/html`, Europe PMC `fullTextXML`, and CORS PDF extraction fallback).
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
    const directPdf = `https://arxiv.org/pdf/${parsed.id}`;
    const resolvedPdfUrl = proxyBaseUrl ? `${proxyBaseUrl}?url=${encodeURIComponent(directPdf)}` : directPdf;
    const doi = `10.48550/arXiv.${parsed.id}`;
    let title = `arXiv:${parsed.id}`;
    let authors = "arXiv Preprint";
    let year = parsed.id.slice(0, 2) ? `20${parsed.id.slice(0, 2)}` : "n.d.";
    let sourceLabel = "arXiv Direct PDF";
    let bodyParagraphs: string[] = [
      `Direct Open-Access PDF resolved at ${directPdf}. Switch to PDF View to read every page directly, or wait for full text extraction.`,
    ];

    const [oaResult, htmlParagraphs] = await Promise.all([
      fetch(`https://api.openalex.org/works/https://doi.org/${encodeURIComponent(doi)}`, {
        headers: { Accept: "application/json" },
      }).catch(() => null),
      fetchArxivHtmlParagraphs(parsed.id),
    ]);

    if (oaResult?.ok) {
      try {
        const data = (await oaResult.json()) as OpenAlexWork;
        if (data.title) title = data.title;
        const firstAuthor = data.authorships?.[0]?.author?.display_name;
        if (firstAuthor) {
          authors = (data.authorships?.length ?? 0) > 1 ? `${firstAuthor} et al.` : firstAuthor;
        }
        if (data.publication_year) year = String(data.publication_year);
        const reconstructed = reconstructOpenAlexAbstract(data.abstract_inverted_index);
        if (reconstructed.length > 0) bodyParagraphs = reconstructed;
      } catch {
        // Ignore partial OpenAlex parse errors.
      }
    }

    if (htmlParagraphs.length >= 4) {
      bodyParagraphs = htmlParagraphs;
      sourceLabel = "arXiv Full Paper + PDF";
    } else {
      const pdfExtract = await fetchPdfForBrowserView(resolvedPdfUrl, { extractText: true });
      if (pdfExtract && pdfExtract.extractedParagraphs.length >= 4) {
        URL.revokeObjectURL(pdfExtract.blobUrl);
        bodyParagraphs = pdfExtract.extractedParagraphs;
        sourceLabel = "arXiv PDF Full Text";
      } else if (pdfExtract) {
        URL.revokeObjectURL(pdfExtract.blobUrl);
      }
    }

    return {
      kind: "oa_pdf",
      title,
      authors,
      year,
      doi,
      pdfUrl: resolvedPdfUrl,
      sourceLabel,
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
    const allLocationUrls = [
      data.ids?.arxiv,
      data.ids?.pmcid,
      data.open_access?.oa_url,
      data.best_oa_location?.pdf_url,
      data.best_oa_location?.landing_page_url,
      data.primary_location?.pdf_url,
      data.primary_location?.landing_page_url,
      ...(data.locations ?? []).flatMap((loc) => [loc.pdf_url, loc.landing_page_url]),
    ];

    const oaPdf = pickHttpsPdfUrl([
      data.best_oa_location?.pdf_url,
      data.primary_location?.pdf_url,
      ...(data.locations ?? []).map((loc) => loc.pdf_url),
      data.open_access?.oa_url,
    ]);

    const linkedArxiv = extractArxivIdFromStrings(allLocationUrls);
    const linkedPmc = extractPmcIdFromStrings(allLocationUrls);

    let fullParagraphs: string[] = [];
    let sourceLabel = "OpenAlex Verified OA";
    if (linkedArxiv) {
      fullParagraphs = await fetchArxivHtmlParagraphs(linkedArxiv);
      if (fullParagraphs.length >= 4) sourceLabel = "arXiv Full Paper + OA";
    }
    if (fullParagraphs.length < 4 && linkedPmc) {
      fullParagraphs = await fetchEuropePmcParagraphs(linkedPmc);
      if (fullParagraphs.length >= 4) sourceLabel = "Europe PMC Full Text";
    }

    const resolvedPdfUrl = oaPdf
      ? proxyBaseUrl
        ? `${proxyBaseUrl}?url=${encodeURIComponent(oaPdf)}`
        : oaPdf
      : null;

    if (fullParagraphs.length < 4 && resolvedPdfUrl) {
      const pdfExtract = await fetchPdfForBrowserView(resolvedPdfUrl, { extractText: true });
      if (pdfExtract) {
        URL.revokeObjectURL(pdfExtract.blobUrl);
        if (pdfExtract.extractedParagraphs.length >= 4) {
          fullParagraphs = pdfExtract.extractedParagraphs;
          sourceLabel = "OA PDF Full Text";
        }
      }
    }

    if (fullParagraphs.length >= 4 && !resolvedPdfUrl && linkedArxiv) {
      const directArxivPdf = `https://arxiv.org/pdf/${linkedArxiv}`;
      return {
        kind: "oa_pdf",
        title,
        authors,
        year,
        doi: parsed.doi,
        pdfUrl: proxyBaseUrl ? `${proxyBaseUrl}?url=${encodeURIComponent(directArxivPdf)}` : directArxivPdf,
        sourceLabel,
        bodyParagraphs: fullParagraphs,
      };
    }

    if ((data.open_access?.is_oa && resolvedPdfUrl) || fullParagraphs.length >= 4) {
      const chosenParagraphs =
        fullParagraphs.length >= 4
          ? fullParagraphs
          : reconstructed.length > 0
            ? reconstructed
            : [
                `Open-Access PDF resolved at ${resolvedPdfUrl ?? oaPdf ?? parsed.doi}. Switch to PDF View above to read the complete paper.`,
              ];
      if (resolvedPdfUrl) {
        return {
          kind: "oa_pdf",
          title,
          authors,
          year,
          doi: parsed.doi,
          pdfUrl: resolvedPdfUrl,
          sourceLabel,
          bodyParagraphs: chosenParagraphs,
        };
      }
      return {
        kind: "closed_access",
        title,
        authors,
        year,
        doi: parsed.doi,
        abstractText: "Full OA text loaded directly in Interactive Paper.",
        bodyParagraphs: chosenParagraphs,
      };
    }

    const abstractFallback =
      "No legal Open-Access PDF was found on OpenAlex. Drop your local PDF copy above to read the full paper and annotate.";
    return {
      kind: "closed_access",
      title,
      authors,
      year,
      doi: parsed.doi,
      abstractText: abstractFallback,
      bodyParagraphs: reconstructed.length > 0 ? ["Abstract", ...reconstructed] : [abstractFallback],
    };
  }

  const noticeText =
    "Paste a DOI or arXiv link for automatic Open-Access lookup, or open a local PDF directly to read the full document.";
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
