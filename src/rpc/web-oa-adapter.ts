export type PaperLinkResolution =
  | {
      kind: "oa_pdf";
      title: string;
      authors: string;
      year: string;
      doi: string | null;
      pdfUrl: string;
      sourceLabel: string;
    }
  | {
      kind: "closed_access";
      title: string;
      authors: string;
      year: string;
      doi: string | null;
      abstractText: string;
    };

/** Extracts a normalized arXiv ID or DOI from user input without issuing network calls. */
export function parsePaperIdentifier(rawInput: string): { kind: "arxiv"; id: string } | { kind: "doi"; doi: string } | { kind: "url"; url: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const arxivMatch = trimmed.match(/arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}(?:v[0-9]+)?)/i)
    ?? trimmed.match(/^arxiv:([0-9]{4}\.[0-9]{4,5}(?:v[0-9]+)?)$/i);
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
    return {
      kind: "oa_pdf",
      title: `arXiv:${parsed.id}`,
      authors: "arXiv Preprint",
      year: parsed.id.slice(0, 2) ? `20${parsed.id.slice(0, 2)}` : "n.d.",
      doi: `10.48550/arXiv.${parsed.id}`,
      pdfUrl: proxyBaseUrl ? `${proxyBaseUrl}?url=${encodeURIComponent(directPdf)}` : directPdf,
      sourceLabel: "arXiv Open Access",
    };
  }

  if (parsed.kind === "doi") {
    const apiUrl = `https://api.openalex.org/works/https://doi.org/${encodeURIComponent(parsed.doi)}`;
    const response = await fetch(apiUrl, { headers: { Accept: "application/json" } });
    if (!response.ok) {
      throw new Error(`OpenAlex lookup returned HTTP ${response.status}`);
    }
    const data = (await response.json()) as {
      title?: string;
      publication_year?: number;
      authorships?: Array<{ author?: { display_name?: string } }>;
      open_access?: { is_oa?: boolean; oa_url?: string | null };
      best_oa_location?: { pdf_url?: string | null; landing_page_url?: string | null } | null;
    };

    const title = data.title ?? parsed.doi;
    const firstAuthor = data.authorships?.[0]?.author?.display_name ?? "Unknown author";
    const authors = (data.authorships?.length ?? 0) > 1 ? `${firstAuthor} et al.` : firstAuthor;
    const year = data.publication_year ? String(data.publication_year) : "n.d.";
    const oaPdf = data.best_oa_location?.pdf_url ?? data.open_access?.oa_url ?? null;

    if (data.open_access?.is_oa && oaPdf) {
      return {
        kind: "oa_pdf",
        title,
        authors,
        year,
        doi: parsed.doi,
        pdfUrl: proxyBaseUrl ? `${proxyBaseUrl}?url=${encodeURIComponent(oaPdf)}` : oaPdf,
        sourceLabel: "OpenAlex Verified OA",
      };
    }

    return {
      kind: "closed_access",
      title,
      authors,
      year,
      doi: parsed.doi,
      abstractText: "No legal Open-Access PDF was found on OpenAlex. Drop your local PDF copy below to view and trace reading milestones.",
    };
  }

  return {
    kind: "closed_access",
    title: parsed.url,
    authors: "External link",
    year: "n.d.",
    doi: null,
    abstractText: "Paste a DOI or arXiv link for automatic Open-Access lookup, or drop your local PDF directly below.",
  };
}
