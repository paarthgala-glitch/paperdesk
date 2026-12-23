// Plain-text helpers shared by the extractors.

export const esc = (s: string): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

type Segmenter = { segment(s: string): Iterable<{ isWordLike?: boolean }> };
let seg: Segmenter | null | undefined;
function segmenter(): Segmenter | null {
  if (seg === undefined) {
    const S = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => Segmenter }).Segmenter;
    seg = S ? new S(undefined, { granularity: "word" }) : null;
  }
  return seg;
}

/** Words in a text. Uses Intl.Segmenter, so Japanese and Chinese are counted too. */
export function countWords(text: string): number {
  const t = text || "";
  const s = segmenter();
  if (!s) return (t.match(/\S+/g) || []).length;
  let n = 0;
  for (const part of s.segment(t)) if (part.isWordLike) n++;
  return n;
}

export const flat = (t: string | null | undefined): string => (t || "").replace(/\s+/g, " ").trim();

const BLOCK = new Set([
  "P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "LI", "UL", "OL", "PRE", "BLOCKQUOTE", "FIGURE", "FIGCAPTION",
  "TABLE", "TR", "SECTION", "ARTICLE", "HEADER", "FOOTER", "ASIDE", "NAV", "DL", "DT", "DD", "HR", "MAIN",
  "DETAILS", "SUMMARY", "ADDRESS", "THEAD", "TBODY", "TFOOT", "CAPTION",
]);

function walk(node: Node, out: string[]): void {
  for (const c of Array.from(node.childNodes)) {
    if (c.nodeType === 3) out.push(c.nodeValue || "");
    else if (c.nodeType === 1) {
      const tag = (c as Element).tagName.toUpperCase();
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEMPLATE" || tag === "NOSCRIPT") continue;
      if (tag === "BR") { out.push("\n"); continue; }
      if (tag === "TD" || tag === "TH") { walk(c, out); out.push("\t"); continue; }
      const block = BLOCK.has(tag);
      if (block) out.push("\n\n");
      if (tag === "PRE") out.push(c.textContent || "");
      else walk(c, out);
      if (block) out.push("\n\n");
    }
  }
}

/** Block-aware plain text: paragraphs separated by a blank line. */
export function textOfNode(root: Node): string {
  const out: string[] = [];
  walk(root, out);
  return out
    .join("")
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function textOfHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}`, "text/html");
  return textOfNode(doc.body);
}

/** Plain text → paragraphs; short lines without end punctuation become headings (prototype rule). */
export function textToHTML(text: string): string {
  return String(text || "")
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b) =>
      b.length < 80 && !/[.!?:,;”"’)]$/.test(b) && b.split(/\s+/).length < 12 && !b.includes("\n")
        ? `<h2>${esc(b)}</h2>`
        : `<p>${esc(b.replace(/\s*\n\s*/g, " "))}</p>`,
    )
    .join("\n");
}

/** Normalizes a date string to ISO (keeps date-only values as YYYY-MM-DD); "" when it isn't a date. */
export function normalizeDate(s: string | null | undefined): string {
  const v = String(s ?? "").trim();
  if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(v)) return v.replace(" ", "T");
  const ymd = v.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
  if (/^\d{4}$/.test(v)) return v;
  const t = Date.parse(v);
  if (!Number.isNaN(t) && /\d{4}/.test(v)) return new Date(t).toISOString();
  return "";
}
