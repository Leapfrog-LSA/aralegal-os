// Checks that a passage quoted by the model is really in the document.
// Only differences that text extraction introduces are tolerated: spacing,
// letter case, typographic quotes and dashes, ligatures and hyphens between
// letters. Words, numbers and punctuation must match and be whole: "2 years"
// is not a quotation of "12 years".

/** "unreadable" means that no text was available, so nothing was checked. */
export type CitationCheck = "verified" | "wrong_page" | "not_found" | "unreadable";

const PAGE_BREAK = "[[PAGE_BREAK]]";
// chat: "[Page 3]"; tabular review: "## Page 3"
const PAGE_MARKER = /^(?:\[Page (\d+)\]|## Page (\d+))$/gm;

type Normalized = {
    /** Lower case, without spaces. */
    text: string;
    /** starts[i]: in the original, a word could start at text[i]. */
    starts: boolean[];
};

const WORD = /[\p{L}\p{N}]/u;
const LETTER = /\p{L}/u;
const DIGIT = /\p{N}/u;

function normalize(text: string): Normalized {
    const clean = text
        .normalize("NFKC")
        .replace(/\u00ad|\*\*/g, "")
        .replace(/^(?:#{1,6}|-)[^\S\n]+/gm, "") // Markdown of the tabular review
        .replace(/[\u2018\u2019\u201a\u201b\u2032`\u00b4]/g, "'")
        .replace(/[\u201c\u201d\u201e\u201f\u00ab\u00bb\u2033]/g, '"')
        .replace(/[\u2010-\u2015\u2212]/g, "-")
        .toLowerCase();
    // Extraction varies in spacing, also inside words, and adds hyphens at
    // line ends: compare without both, but remember where words start.
    let out = "";
    const starts: boolean[] = [];
    let boundary = true;
    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        if (/\s/.test(ch)) {
            boundary = true;
            continue;
        }
        if (ch === "-" && LETTER.test(out.at(-1) ?? "") && !boundary) {
            let next = i + 1;
            while (/\s/.test(clean[next] ?? "")) next++;
            if (LETTER.test(clean[next] ?? "")) {
                boundary = true;
                continue;
            }
        }
        out += ch;
        starts.push(boundary);
        boundary = false;
    }
    return { text: out, starts };
}

/** True when a word or number does not continue across position `at`. */
function isBoundary({ text, starts }: Normalized, at: number): boolean {
    if (at <= 0 || at >= text.length || starts[at]) return true;
    const before = text[at - 1];
    const after = text[at];
    if (WORD.test(before) && WORD.test(after)) return false;
    // 12.100 is one number: "12" and "100" are not in it.
    const separator = /[.,:/]/;
    if (separator.test(after) && DIGIT.test(before))
        return starts[at + 1] || !DIGIT.test(text[at + 1] ?? "");
    if (separator.test(before) && DIGIT.test(after))
        return starts[at - 1] || !DIGIT.test(text[at - 2] ?? "");
    return true;
}

// Longest omission, in characters, between two pieces of one quote.
const MAX_OMISSION = 3_000;
// Very common pieces ("a … il") could be combined forever: then give up.
const MAX_ATTEMPTS = 20_000;

/** Find the pieces as whole words, in order and near each other. */
function containsInOrder(doc: Normalized, pieces: string[]): boolean {
    let attempts = 0;
    const search = (index: number, from: number): boolean => {
        if (index === pieces.length) return true;
        const piece = pieces[index];
        // After the first piece, look only at the text within reach.
        const reach =
            index === 0
                ? doc.text
                : doc.text.slice(0, from + MAX_OMISSION + piece.length);
        for (
            let at = reach.indexOf(piece, from);
            at >= 0 && attempts++ < MAX_ATTEMPTS;
            at = reach.indexOf(piece, at + 1)
        ) {
            const end = at + piece.length;
            if (isBoundary(doc, at) && isBoundary(doc, end) && search(index + 1, end))
                return true;
        }
        return false;
    };
    return search(0, 0);
}

export type CheckableDocument = {
    full: Normalized;
    pages: Map<number, string>;
};

export function prepareDocument(text: string): CheckableDocument {
    const pages = new Map<number, string>();
    const marks = [...text.matchAll(PAGE_MARKER)];
    marks.forEach((m, i) => {
        pages.set(
            Number(m[1] ?? m[2]),
            text.slice(m.index + m[0].length, marks[i + 1]?.index),
        );
    });
    return { full: normalize(text.replace(PAGE_MARKER, "")), pages };
}

const OMISSION = /[[(]\s*(?:\.{3,}|\u2026|omissis)\s*[\])]|\.{3,}|\u2026/i;

export function checkCitation(
    doc: CheckableDocument,
    quote: string,
    page: number | string,
): CitationCheck {
    if (!doc.full.text) return "unreadable";
    // The prompt allows a page break inside a quote; models also shorten
    // with an omission mark. Each piece must be in the document.
    const pieces = quote
        .split(PAGE_BREAK)
        .flatMap((p) => p.split(OMISSION))
        .map((p) => normalize(p).text)
        .filter((p) => WORD.test(p));
    if (!pieces.length || !containsInOrder(doc.full, pieces)) return "not_found";
    if (!doc.pages.size) return "verified"; // Word files have no page markers

    const [first, last = first] = String(page).split("-").map(Number);
    let cited = "";
    for (let n = first; n <= last; n++) cited += (doc.pages.get(n) ?? "") + "\n";
    return containsInOrder(normalize(cited), pieces) ? "verified" : "wrong_page";
}

const CELL_CITATION = /\[\[page:(\d+)\|\|(?:quote:)?((?:[^\[\]]|\[[^\]]*\])+)\]\]/gi;

/** Mark the citations of a table cell: [[page:3||quote:\u2026||check:not_found]]. */
export function markCellCitations(text: string, doc: CheckableDocument): string {
    return text.replace(CELL_CITATION, (_, page: string, body: string) => {
        const quote = body.replace(/\|\|check:\w+$/, "").trim();
        return `[[page:${page}||quote:${quote}||check:${checkCitation(doc, quote, Number(page))}]]`;
    });
}

/** The marks of markCellCitations, written so that a model understands them. */
export function explainCellMarks(text: string): string {
    return text
        .replace(/\|\|check:not_found\]\]/g, "]] (QUOTE NOT FOUND IN THE DOCUMENT)")
        .replace(/\|\|check:\w+\]\]/g, "]]");
}
