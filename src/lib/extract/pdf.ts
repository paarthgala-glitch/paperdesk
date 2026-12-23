// PDF → reflowable text with pdf.js (ported from prototypes/library.js: two-column order, drop caps,
// bold subheadings, page furniture and the fixed page-number filter).
import { ReaderError, type ExtractResult } from "../types";
import { sanitizeArticle } from "./sanitize";
import { countWords, esc, textOfHtml } from "./text";

export interface Part { x: number; y: number; w: number; h: number; s: string; f: string; mono: boolean; turned: boolean; row?: Line }
export interface Line {
  y: number; h: number; parts: Part[]; text: string; x: number; right: number; font: string; fontShare: number; mono: boolean;
  flow?: string; colLeft?: number; colRight?: number; edge?: boolean; furniture?: boolean; sub?: boolean;
}
export interface PdfTextItem { str?: string; transform: number[]; width?: number; height?: number; fontName?: string }
export interface PdfPageInput { items?: PdfTextItem[]; styles?: Record<string, { fontFamily?: string }>; parts?: Part[]; box?: number[] | null }
export interface PdfBlock { t: "h" | "h3" | "p"; s: string }

const median = (a: number[]): number => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
};

/** pdf.js text items → pieces of text with a position, size and font. Turned (vertical) text is marked. */
export function toParts(items: PdfTextItem[] | undefined, styles?: Record<string, { fontFamily?: string }>): Part[] {
  const parts: Part[] = [];
  for (const it of items || []) {
    if (!it.str || !it.str.trim()) continue;
    const t = it.transform;
    const f = it.fontName || "";
    parts.push({
      x: t[4], y: t[5], w: it.width || 0, h: Math.abs(t[3]) || it.height || 10, s: it.str, f,
      mono: !!(styles && styles[f] && styles[f].fontFamily === "monospace"), turned: Math.abs(t[1]) > Math.abs(t[0]),
    });
  }
  return parts;
}

function finishLine(l: Line): void {
  l.parts.sort((a, b) => a.x - b.x);
  let t = "";
  let prev: Part | null = null;
  for (const pt of l.parts) {
    if (prev && pt.x - (prev.x + prev.w) > l.h * 0.15 && !t.endsWith(" ") && !pt.s.startsWith(" ")) t += " ";
    t += pt.s;
    prev = pt;
  }
  l.text = t.replace(/\s+/g, " ").trim();
  l.x = l.parts[0].x;
  l.right = prev ? prev.x + prev.w : l.x;
  const n = new Map<string, number>();
  for (const pt of l.parts) n.set(pt.f, (n.get(pt.f) || 0) + pt.s.replace(/\s/g, "").length);
  const [font, most] = [...n].reduce((a, b) => (b[1] > a[1] ? b : a));
  const total = [...n.values()].reduce((a, b) => a + b, 0);
  l.font = font;
  l.fontShare = total ? most / total : 0;
  l.mono = l.parts.some((pt) => pt.f === font && pt.mono);
}

/** Pieces → lines by height on the page. */
export function toLines(parts: Part[]): Line[] {
  const lines: Line[] = [];
  for (const p of parts) {
    let line = lines.find((l) => Math.abs(l.y - p.y) < Math.max(2, p.h * 0.45));
    if (!line) { line = { y: p.y, h: p.h, parts: [], text: "", x: 0, right: 0, font: "", fontShare: 0, mono: false }; lines.push(line); }
    line.parts.push(p);
    line.h = Math.max(line.h, p.h);
  }
  lines.sort((a, b) => b.y - a.y);
  lines.forEach(finishLine);
  return lines.filter((l) => l.text);
}

interface SideRow { y: number; h: number; w: number; n: number; word: boolean; both: boolean }

/** Two-column pages: a vertical gutter in the middle that few lines cross, with column-like text on both sides. */
export function findGutter(rows: Line[], body: number): { X: number; gap: number } | null {
  if (rows.length < 8) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  for (const r of rows) for (const p of r.parts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x + p.w); }
  const W = maxX - minX;
  const BIN = 2;
  const n = Math.ceil(W / BIN) + 1;
  if (!(W > body * 16) || n > 5000) return null;
  const cover = new Array<number>(n).fill(0);
  for (const r of rows) {
    const hit = new Uint8Array(n);
    for (const p of r.parts) for (let b = Math.max(0, Math.floor((p.x - minX) / BIN)), e = Math.min(n - 1, Math.floor((p.x + p.w - minX) / BIN)); b <= e; b++) hit[b] = 1;
    for (let b = 0; b < n; b++) cover[b] += hit[b];
  }
  let best = -1;
  for (let b = Math.floor(n / 4); b <= Math.floor((n * 3) / 4); b++) if (best < 0 || cover[b] < cover[best]) best = b;
  if (best < 0 || cover[best] > rows.length * 0.6) return null;
  const near = cover[best] + Math.max(1, Math.floor(rows.length * 0.05));
  let lo = best;
  let hi = best;
  while (lo > 0 && cover[lo - 1] <= near) lo--;
  while (hi < n - 1 && cover[hi + 1] <= near) hi++;
  const g0 = minX + lo * BIN;
  const g1 = minX + (hi + 1) * BIN;
  const X = (g0 + g1) / 2;
  if (g1 - g0 < Math.max(body * 0.5, 4)) return null;
  const sides: Record<"L" | "R", SideRow[]> = { L: [], R: [] };
  for (const r of rows) {
    if (r.parts.some((p) => p.x < X && p.x + p.w > X)) continue;
    for (const s of ["L", "R"] as const) {
      const ps = r.parts.filter((p) => (p.x + p.w / 2 < X) === (s === "L"));
      if (ps.length) {
        sides[s].push({
          y: r.y, h: Math.max(...ps.map((p) => p.h)), w: Math.max(...ps.map((p) => p.x + p.w)) - Math.min(...ps.map((p) => p.x)),
          n: ps.reduce((a, p) => a + p.s.trim().length, 0), word: /[\p{L}\p{M}]{4}/u.test(ps.map((p) => p.s).join("")), both: ps.length < r.parts.length,
        });
      }
    }
  }
  const column = (s: "L" | "R", width: number) => {
    const a = sides[s];
    if (a.length < 4 || width < W * 0.25) return false;
    const gaps = a.slice(1).map((x, i) => a[i].y - x.y);
    return median(a.map((x) => x.w)) >= width * 0.6 && median(a.map((x) => x.n)) >= 15 && a.filter((x) => !x.word).length < a.length * 0.4 &&
      (median(gaps) <= median(a.map((x) => x.h)) * 2.5 || a.filter((x) => x.both).length >= a.length * 0.5);
  };
  return column("L", g0 - minX) && column("R", maxX - g1) && sides.L.length + sides.R.length >= 12 ? { X, gap: g1 - g0 } : null;
}

/** Reading order: each column top to bottom, left before right; lines across the gutter split the page into bands. */
export function layout(parts: Part[], body: number, depth = 0, rows: Line[] = toLines(parts)): Line[] {
  const straight = parts.filter((p) => !p.turned);
  const srows = straight.length === parts.length ? rows : toLines(straight);
  const g = depth < 2 ? findGutter(srows, body) : null;
  if (!g) return rows;
  const { X, gap } = g;
  const side = new Map<Part, string>();
  const spans: Line[] = [];
  for (const r of srows) {
    const ps = r.parts;
    const across = ps.some((p, i) => (p.x < X && p.x + p.w > X) ||
      (i > 0 && p.x >= X && ps[i - 1].x + ps[i - 1].w <= X && p.x - (ps[i - 1].x + ps[i - 1].w) < Math.min(gap * 0.75, body * 0.8)));
    if (across) spans.push(r);
    for (const p of ps) side.set(p, across ? "S" : p.x + p.w / 2 < X ? "L" : "R");
  }
  const bandOf = (y: number) => { let k = 0; while (k < spans.length && spans[k].y > y) k++; return k; };
  const out: Line[] = [];
  for (let k = 0; k <= spans.length; k++) {
    for (const s of ["L", "R"]) {
      const ps = straight.filter((p) => side.get(p) === s && bandOf(p.y) === k);
      if (ps.length) for (const l of layout(ps, body, depth + 1)) { l.flow = k + s + (l.flow ? "." + l.flow : ""); out.push(l); }
    }
    if (k < spans.length) { spans[k].flow = "s"; out.push(spans[k]); }
  }
  return out;
}

const CAP = /^["“‘'(]?\p{Lu}{1,2}$/u;
interface Cap { p: Part; quote?: Part; beside: Part[] }

/** Drop caps: one big capital set beside the first lines of a paragraph. */
export function dropCaps(parts: Part[], body: number): Cap[] {
  const caps: Cap[] = [];
  for (const p of parts) {
    if (p.h < body * 1.8 || !CAP.test(p.s.trim())) continue;
    const beside = parts.filter((q) => q !== p && Math.abs(q.h - body) <= body * 0.25 && q.x >= p.x + p.w * 0.5 &&
      q.x <= p.x + p.w + body * 3 && q.y >= p.y - body * 0.6 && q.y <= p.y + p.h);
    if (!beside.length) continue;
    const quote = parts.find((q) => q !== p && /^["“‘']$/.test(q.s.trim()) && q.h >= p.h * 0.6 && Math.abs(q.y - p.y) < p.h * 0.5 && Math.abs(q.x + q.w - p.x) < p.h * 0.5);
    caps.push({ p, quote, beside });
  }
  return caps;
}

function attachCap({ p, quote, beside }: Cap, lines: Line[], body: number): void {
  const by = lines.filter((l) => l.x >= p.x + p.w * 0.5 && l.x <= p.x + p.w + body * 3 && l.y >= p.y - body * 0.6 && l.y <= p.y + p.h);
  const top = beside.reduce((a, q) => (q.y > a.y ? q : a));
  const first = by.length ? by.reduce((a, l) => (l.y > a.y ? l : a)) : lines.find((l) => l.parts.includes(top));
  if (!first) return;
  const lead = first.parts[0];
  first.text = (quote ? quote.s.trim() : "") + p.s.trim() + (/^\s/.test(lead.s) || lead.x - (p.x + p.w) > body * 0.6 ? " " : "") + first.text;
  for (const l of by.length ? by : [first]) l.x = Math.min(l.x, (quote || p).x);
}

const ROMAN = /^(?=[ivxlc])c{0,3}(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/;
/** Page numbers: "12", "- 12 -", "Page 3 of 9", "12 / 300", or a lower-case roman numeral ("xiv"). */
export function isPageNumber(t: string): boolean {
  const s = t.trim().replace(/^[-–—•·|[(\s]+|[-–—•·|\])\s]+$/g, "");
  return /^(?:(?:page|pg\.?|p\.)\s*)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$/i.test(s) || ROMAN.test(s);
}
const BOLD = /bold|black|heavy|demi/i;
const PDFJS_FONT = /^g_d\d+_f\d+$/;
const SPAN = /(^|\.)s$/;

interface Page { parts: Part[]; box: number[] | null; rows: Line[]; lines: Line[] }

/** Pages of pdf.js text → blocks ({ t: "h" | "h3" | "p", s }). Throws ReaderError("no-article") for scanned PDFs. */
export function pdfBlocks(input: PdfPageInput[]): PdfBlock[] {
  const pages: Page[] = input.map((pg) => ({ parts: pg.parts || toParts(pg.items, pg.styles), box: pg.box || null, rows: [], lines: [] }));
  const pieces = pages.flatMap((pg) => pg.parts);
  const size0 = median(pieces.filter((p) => p.s.trim().length > 40).map((p) => p.h)) || median(pieces.map((p) => p.h)) || 10;
  for (const pg of pages) {
    const caps = dropCaps(pg.parts, size0);
    const taken = new Set(caps.flatMap((c) => (c.quote ? [c.p, c.quote] : [c.p])));
    const parts = taken.size ? pg.parts.filter((p) => !taken.has(p)) : pg.parts;
    pg.rows = toLines(parts);
    pg.lines = layout(parts, size0, 0, pg.rows);
    for (const c of caps) attachCap(c, pg.lines, size0);
    for (const l of pg.lines) l.flow = l.flow || "";
  }
  const allLines = pages.flatMap((pg) => pg.lines);
  if (allLines.length < 3) {
    throw new ReaderError("no-article", "This PDF has no selectable text. It’s probably scanned pages, which need text recognition (OCR).");
  }
  const body = median(allLines.filter((l) => l.text.length > 40).map((l) => l.h)) || median(allLines.map((l) => l.h));
  const gaps: number[] = [];
  for (const pg of pages) for (let i = 1; i < pg.lines.length; i++) {
    const a = pg.lines[i - 1];
    const b = pg.lines[i];
    const g = a.y - b.y;
    if (a.flow === b.flow && g > 0 && Math.abs(b.h - body) < 1) gaps.push(g);
  }
  const lineGap = median(gaps) || body * 1.3;
  const flatLines = allLines.filter((l) => !l.flow);
  const left = median((flatLines.length ? flatLines : allLines).filter((l) => Math.abs(l.h - body) < 1).map((l) => l.x));
  for (const pg of pages) {
    const cols = new Map<string, Line[]>();
    for (const l of pg.lines) if (l.flow) { if (!cols.has(l.flow)) cols.set(l.flow, []); cols.get(l.flow)!.push(l); }
    for (const ls of cols.values()) {
      const x = median(ls.filter((l) => Math.abs(l.h - body) < 1).map((l) => l.x)) || median(ls.map((l) => l.x));
      const right = Math.max(...ls.map((l) => l.right));
      for (const l of ls) { l.colLeft = x; l.colRight = right; }
    }
  }

  // Page furniture: page numbers (top or bottom two rows, no bigger than body text, in the margin or repeated),
  // and running headers/footers (the same words in those rows on most pages).
  const norm = (t: string) => t.toLowerCase().replace(/\d+/g, "#").trim();
  const edgeCount = new Map<string, number>();
  for (const pg of pages) {
    pg.rows.forEach((r, i) => { r.edge = i < 2 || i >= pg.rows.length - 2; for (const p of r.parts) p.row = r; });
    for (const l of pg.lines) l.edge = l.parts.some((p) => p.row && p.row.edge);
    for (const t of new Set([...pg.rows, ...pg.lines].filter((l) => l.edge).map((l) => norm(l.text)))) edgeCount.set(t, (edgeCount.get(t) || 0) + 1);
  }
  const repeated = (l: Line) => pages.length > 4 && (edgeCount.get(norm(l.text)) || 0) > pages.length * 0.3;
  const inMargin = (l: Line, box: number[] | null) => !box || l.y > box[3] - (box[3] - box[1]) * 0.1 || l.y < box[1] + (box[3] - box[1]) * 0.1;
  const isFurniture = (l: Line, box: number[] | null) => !!l.edge && (isPageNumber(l.text) ? l.h <= body * 1.15 && (inMargin(l, box) || repeated(l)) :
    !ROMAN.test(l.text.trim().toLowerCase()) && repeated(l));
  for (const pg of pages) for (const r of pg.rows) r.furniture = isFurniture(r, pg.box);
  const dropped = (l: Line, box: number[] | null) => isFurniture(l, box) || l.parts.every((p) => p.row && p.row.furniture);

  function markSubheads(lines: Line[], pageRight: number, box: number[] | null): void {
    const chars = new Map<string, number>();
    for (const l of lines) if (Math.abs(l.h - body) <= body * 0.15) for (const p of l.parts) chars.set(p.f, (chars.get(p.f) || 0) + p.s.trim().length);
    let bodyFont: string | null = null;
    let most = 0;
    for (const [f, c] of chars) if (c > most) { most = c; bodyFont = f; }
    if (!bodyFont) return;
    const strong = (l: Line) => l.font !== bodyFont && !l.mono && l.fontShare >= 0.9 && Math.abs(l.h - body) <= body * 0.15 && (BOLD.test(l.font) || PDFJS_FONT.test(l.font)) &&
      !(l.edge && box && inMargin(l, box)) && !/^((fig(ure)?|table|chart|plate|exhibit)\.?\s*\d|(photo|image|source|credit|note)s?\s*:)/i.test(l.text);
    for (let i = 0; i < lines.length;) {
      const a = lines[i];
      if (!strong(a)) { i++; continue; }
      let j = i;
      while (j + 1 < lines.length && j - i < 3 && strong(lines[j + 1]) && lines[j + 1].font === a.font && lines[j + 1].flow === a.flow &&
        lines[j].y - lines[j + 1].y > 0 && lines[j].y - lines[j + 1].y <= lineGap * 1.3) j++;
      const z = lines[j];
      const prev = lines[i - 1];
      const next = lines[j + 1];
      const text = lines.slice(i, j + 1).map((l) => l.text).join(" ");
      const above = !prev || prev.flow !== a.flow || prev.y - a.y > lineGap * 1.3;
      const below = !next || next.flow !== z.flow || z.y - next.y > lineGap * 1.15;
      const short = z.right < (z.colRight ?? pageRight) - body * 2;
      if (j - i < 3 && text.length <= 160 && /^[\p{Lu}\d]/u.test(text) && /\p{L}\p{L}/u.test(text) && !/[.,;:]$/.test(text) && above && below && short) {
        for (let x = i; x <= j; x++) lines[x].sub = true;
      }
      i = j + 1;
    }
  }

  const blocks: PdfBlock[] = [];
  let cur: string | null = null;
  let tail = "";
  let prevLine: Line | null = null;
  let prevPage = -1;
  const flush = () => { if (cur) { blocks.push({ t: "p", s: cur }); cur = null; } };
  pages.forEach((pg, pi) => {
    const pageRight = Math.max(...pg.lines.map((l) => l.right), 0);
    const lines = pg.lines.filter((l) => !dropped(l, pg.box));
    markSubheads(lines, pageRight, pg.box);
    lines.forEach((l) => {
      const t = l.text;
      const samePage = pi === prevPage && !!prevLine;
      const sameFlow = samePage && prevLine!.flow === l.flow;
      if ((l.h > body * 1.22 && t.length < 140) || l.sub) {
        flush();
        const kind = l.sub ? "h3" : "h";
        const last = blocks[blocks.length - 1];
        if (last && last.t === kind && sameFlow && (l.sub ? prevLine!.sub : prevLine!.y - l.y < l.h * 1.8)) last.s += " " + t;
        else blocks.push({ t: kind, s: t });
        prevLine = l;
        prevPage = pi;
        return;
      }
      const gap = sameFlow ? prevLine!.y - l.y : 0;
      const endedSentence = !!cur && /[.!?:”"’)]$/.test(tail);
      const shortPrev = !!prevLine && prevLine.right < (prevLine.colRight ?? pageRight) - body * 3;
      const indented = l.x > (l.colLeft ?? left) + body * 0.8;
      const spanGap = samePage && !sameFlow && (SPAN.test(prevLine!.flow || "") || SPAN.test(l.flow || "")) && prevLine!.y - l.y > lineGap * 1.45;
      const newPara = !cur || (sameFlow && gap > lineGap * 1.45) || spanGap || (endedSentence && (shortPrev || indented)) || (!sameFlow && endedSentence && indented);
      if (newPara) { flush(); cur = t; }
      else if (/[a-z]-$/.test(tail) && /^[a-z]/.test(t)) cur = cur!.slice(0, -1) + t;
      else cur += " " + t;
      tail = t;
      prevLine = l;
      prevPage = pi;
    });
  });
  flush();
  return blocks;
}

/** "pdf:<name>:<size>": lower-case name without a browser's " (1)" copy number, and the size in bytes. */
export function pdfSourceKey(file: { name: string; size: number }): string {
  return `pdf:${String(file.name || "").trim().toLowerCase().replace(/\s*\(\d+\)(?=\.pdf$)/, "")}:${file.size}`;
}

/** Blocks → HTML; a first heading that repeats the title is dropped. */
export function blocksToHtml(blocks: PdfBlock[], title: string): string {
  const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
  const bs = blocks[0] && blocks[0].t === "h" && same(blocks[0].s, title) ? blocks.slice(1) : blocks;
  return bs.map((b) => (b.t === "h" ? `<h2>${esc(b.s)}</h2>` : b.t === "h3" ? `<h3>${esc(b.s)}</h3>` : `<p>${esc(b.s)}</p>`)).join("\n");
}

type PdfJs = typeof import("pdfjs-dist");
let pdfjsPromise: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  pdfjsPromise ||= import("pdfjs-dist").then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    return pdfjs;
  }).catch((e) => { pdfjsPromise = null; throw e; });
  return pdfjsPromise;
}

/** Longer PDFs are cut here (with a note), so one huge file can't exhaust the tab's memory or the library's storage. */
export const MAX_PDF_PAGES = 2000;

/** Reads a PDF in the browser and turns it into reflowable text. `pages` tells the caller whether it's book-length. */
export async function pdfToResult(file: File, onProgress?: (done: number, total: number) => void): Promise<ExtractResult & { sourceKey: string; pages: number }> {
  const pdfjs = await loadPdfJs();
  // isEvalSupported is gone from pdf.js 6 (it no longer uses eval); it is still passed for older builds.
  const params = { data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, enableXfa: false };
  const task = pdfjs.getDocument(params);
  let pdf: Awaited<typeof task.promise>;
  try {
    pdf = await task.promise;
  } catch (e) {
    const name = (e as { name?: string })?.name || "";
    if (name === "PasswordException") throw new ReaderError("no-article", "This PDF is password-protected. Open it, save an unprotected copy, and add that.");
    throw new ReaderError("no-article", "Couldn’t read this PDF. The file may be damaged.");
  }
  try {
    const meta = await pdf.getMetadata().catch(() => null);
    const pages: PdfPageInput[] = [];
    const total = pdf.numPages;
    const read = Math.min(total, MAX_PDF_PAGES);
    for (let p = 1; p <= read; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      pages.push({ parts: toParts(tc.items as PdfTextItem[], tc.styles as Record<string, { fontFamily?: string }>), box: page.view });
      try { page.cleanup(); } catch { /* freeing the page's memory is only an optimisation */ }
      onProgress?.(p, read);
      if (p % 10 === 0) await new Promise((r) => setTimeout(r));
    }
    const blocks = pdfBlocks(pages);
    const info = ((meta && meta.info) || {}) as { Title?: string; Author?: string; CreationDate?: string };
    const metaTitle = typeof info.Title === "string" ? info.Title.trim() : "";
    const title = (metaTitle.length > 2 ? metaTitle : file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim()).slice(0, 160) || "Untitled PDF";
    const html = sanitizeArticle(blocksToHtml(blocks, title));
    const text = textOfHtml(html);
    if (!blocks.length || !text.trim()) throw new ReaderError("no-article", "No readable text came out of this PDF. It may be scanned pages or images, which need text recognition (OCR).");
    return {
      title,
      author: typeof info.Author === "string" ? info.Author.trim() : "",
      siteName: file.name,
      published: pdfDate(info.CreationDate),
      url: "",
      html,
      text,
      words: countWords(text),
      leadImage: "",
      previewOnly: false,
      extractor: "pdf",
      notes: total > read ? [`This PDF has ${total} pages; only the first ${read} were imported.`] : [],
      sourceKey: pdfSourceKey(file),
      pages: total,
    };
  } finally {
    void task.destroy();
  }
}

/** PDF dates look like "D:20240131120000Z". */
function pdfDate(v: unknown): string {
  const m = typeof v === "string" ? v.match(/^D:(\d{4})(\d{2})?(\d{2})?/) : null;
  if (!m) return "";
  return [m[1], m[2], m[3]].filter(Boolean).join("-");
}
