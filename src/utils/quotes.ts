import type { MilestoneDiff, PaperItem } from "../rpc/types.ts";

export type QuotePreset = "obsidian" | "pandoc" | "plain";

/** Formats a highlighted quote with its citation according to the selected preset (R-15, R-38). */
export function formatQuoteWithPreset(
  paper: PaperItem,
  quoteText: string,
  pageNumber: number | null,
  preset: QuotePreset,
): string {
  const author = paper.authors ?? "Unknown author";
  const year = paper.year ?? "n.d.";
  const pageSuffix = pageNumber !== null ? `, p. ${pageNumber}` : "";
  const citeBase = `${author} (${year})${pageSuffix}`;

  if (preset === "obsidian") {
    const doiLine = paper.doiDisplay ? ` · DOI: ${paper.doiDisplay}` : "";
    return `> [!quote] ${citeBase}\n> "${quoteText}"\n> — *${paper.title}*${doiLine}`;
  }

  if (preset === "pandoc") {
    const firstWord = author.split(/[\s,]+/)[0]?.toLowerCase().replace(/[^a-z0-9]/g, "") || "ref";
    const key = `${firstWord}${year}`;
    return `"${quoteText}" [@${key}${pageSuffix}]`;
  }

  const doiPart = paper.doiDisplay ? ` (DOI: ${paper.doiDisplay})` : "";
  return `"${quoteText}" — ${citeBase}, "${paper.title}"${doiPart}`;
}

/** Formats a MilestoneDiff into a clean Markdown summary ready to paste into Obsidian or notes. */
export function formatMilestoneDiffMarkdown(paperTitle: string, diff: MilestoneDiff): string {
  const lines: string[] = [
    `## Reading Changes: ${paperTitle}`,
    `- Comparing \`${diff.from}\` -> \`${diff.to}\``,
    `- Summary: +${diff.added.length} added, -${diff.removed.length} removed, ~${diff.edited.length} edited`,
    "",
  ];

  for (const mark of diff.added) {
    const page = mark.page_index !== null ? ` (p. ${mark.page_index + 1})` : "";
    lines.push(`- **Added${page}:** "${mark.text ?? mark.kind}"`);
  }
  for (const mark of diff.removed) {
    const page = mark.page_index !== null ? ` (p. ${mark.page_index + 1})` : "";
    lines.push(`- **Removed${page}:** "${mark.text ?? mark.kind}"`);
  }
  for (const edited of diff.edited) {
    const page = edited.after.page_index !== null ? ` (p. ${edited.after.page_index + 1})` : "";
    lines.push(`- **Edited${page}:** "${edited.after.text ?? edited.after.kind}"`);
  }

  return lines.join("\n");
}
