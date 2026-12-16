"use client";

/** Result of looking for the quote in the document (backend citationCheck.ts). */
export type CitationCheck = "verified" | "wrong_page" | "not_found" | "unreadable";

const CHECK_WARNINGS: Partial<Record<CitationCheck, string>> = {
    not_found: "QUOTE NOT FOUND in the document. Check it before use.",
    wrong_page: "Quote found in the document, but on another page.",
    unreadable: "Quote not checked: the document has no readable text.",
};

/** Tooltip prefix and badge colors for a citation. */
export function citationWarning(check?: CitationCheck): {
    text: string;
    className: string;
} | null {
    const text = check && CHECK_WARNINGS[check];
    if (!text) return null;
    return {
        text,
        className:
            check === "not_found"
                ? "bg-red-600 text-white hover:bg-red-700"
                : "bg-amber-300 text-gray-900 hover:bg-amber-400",
    };
}

const PAGE_CITATION_RE = /\[\[page:(\d+)\|\|(?:quote:)?((?:[^\[\]]|\[[^\]]*\])+)\]\]/gi;

export interface ParsedCitation {
    page: number;
    quote: string;
    check?: CitationCheck;
}

/**
 * Replaces [[page:n||quote:...]] markers with `§idx§` placeholders.
 * Returns the processed string and an ordered array of extracted citation data.
 */
export function preprocessCitations(text: string): {
    processed: string;
    citations: ParsedCitation[];
} {
    const citations: ParsedCitation[] = [];
    PAGE_CITATION_RE.lastIndex = 0;
    const processed = text.replace(PAGE_CITATION_RE, (_, page, quote) => {
        const idx = citations.length;
        const check = quote.match(/\|\|check:(\w+)$/);
        citations.push({
            page: parseInt(page, 10),
            quote: (check ? quote.slice(0, check.index) : quote).trim(),
            check: check?.[1] as CitationCheck | undefined,
        });
        return `§${idx}§`;
    });
    return { processed, citations };
}
