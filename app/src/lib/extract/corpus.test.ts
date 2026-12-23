// @vitest-environment jsdom
// Corpus test over saved real pages (data only: parsed, never executed). Skipped unless READER_CORPUS points at
// a folder with pages/<n>.html, results.json (fetch metadata and the manual review) and out/<n>.<extractor>.txt
// (reference outputs), e.g.  READER_CORPUS=/path/to/extract-test npx vitest run src/lib/extract/corpus.test.ts
import { describe, expect, it, vi } from "vitest";

vi.mock("../auth", () => ({ getAccessToken: async () => null }));

import { extractArticleDetailed, parsePage, recall, runDefuddle, runReadability, type Extracted } from "./article";
import { isBlockPage } from "./blocked";
import { parseSrcset, revealImages } from "./images";
import { readMeta } from "./meta";
import { sanitizeArticle } from "./sanitize";
import { countWords, textOfHtml } from "./text";
import { absolutize } from "./url";

// Node's fs is loaded at run time, so the app's type check needs no Node type definitions.
declare const process: { env: Record<string, string | undefined> };
interface FsLike { existsSync(p: string): boolean; readFileSync(p: string, enc?: string): string & Uint8Array }
const fs: FsLike = await import(/* @vite-ignore */ ["node", "fs"].join(":"));
const path = { join: (...p: string[]) => p.join("/") };

const DIR = process.env.READER_CORPUS || "";
const HAVE = !!DIR && fs.existsSync(path.join(DIR, "pages")) && fs.existsSync(path.join(DIR, "results.json"));

interface Row {
  n: number; category: string; site: string;
  fetch?: { status?: string; httpStatus?: number; finalUrl?: string; savedAs?: string };
  raw?: { charset?: string };
  manualReview?: Record<string, { verdict?: string }>;
}

const rows: Row[] = HAVE ? JSON.parse(fs.readFileSync(path.join(DIR, "results.json"), "utf8")) : [];
const NON_ARTICLE = new Set(["non-article", "substack-feed"]);
const saved = (r: Row) => r.fetch?.savedAs && fs.existsSync(path.join(DIR, r.fetch.savedAs)) && /\.html$/.test(r.fetch.savedAs);
const articleRows = rows.filter((r) => saved(r) && r.fetch?.httpStatus === 200 && !NON_ARTICLE.has(r.category));
const blockRows = rows.filter((r) => saved(r) && r.fetch?.status === "fetched" && r.fetch.httpStatus !== 200);

function load(r: Row): string {
  const buf = fs.readFileSync(path.join(DIR, r.fetch!.savedAs!));
  try { return new TextDecoder(r.raw?.charset || "utf-8").decode(buf); } catch { return new TextDecoder("utf-8").decode(buf); }
}

/** Reference texts: the saved extractor outputs that the manual review called complete. */
function references(r: Row): string[] {
  const out: string[] = [];
  for (const x of ["defuddle", "readability"]) {
    const v = r.manualReview?.[x]?.verdict || "";
    const f = path.join(DIR, "out", `${r.n}.${x}.txt`);
    if (v.startsWith("full") && fs.existsSync(f)) out.push(fs.readFileSync(f, "utf8"));
  }
  return out;
}

const fullness = (refs: string[], text: string) => (refs.length ? Math.max(...refs.map((t) => recall(t, text))) : 0);
const TAIL_JUNK = /\b(subscribe|newsletter|sign up|log ?in|cookies?|privacy policy|follow topics|download (the|our)|related|read more|advertisement)\b|ऐप|suscr[ií]b|pol[ií]tica de privacidad/i;

/** The old rule: Defuddle, falling back to Readability under 200 words; "not free" alone meant preview-only. */
function oldPipeline(html: string, url: string) {
  const doc = parsePage(html, url);
  revealImages(doc);
  const d = runDefuddle(doc, url);
  let text = d ? textOfHtml(sanitizeArticle(d.html, url)) : "";
  if (countWords(text) < 200) {
    const r = runReadability(doc);
    if (r) text = textOfHtml(sanitizeArticle(r.html, url));
  }
  return { text, previewOnly: readMeta(parsePage(html, url)).notFree };
}

const results = new Map<number, Extracted>();
function run(r: Row): Extracted {
  if (!results.has(r.n)) results.set(r.n, extractArticleDetailed(load(r), r.fetch!.finalUrl!));
  return results.get(r.n)!;
}

describe.skipIf(!HAVE)("saved-page corpus", () => {
  it("detects every saved block or challenge page, and no article page", () => {
    for (const r of blockRows) expect(isBlockPage(parsePage(load(r), r.fetch!.finalUrl!), load(r)), `row ${r.n} ${r.site}`).toBe(true);
    for (const r of articleRows) expect(isBlockPage(parsePage(load(r), r.fetch!.finalUrl!), load(r)), `row ${r.n} ${r.site}`).toBe(false);
  }, 120000);

  it("gets full text on more pages than the old Defuddle-then-Readability rule", () => {
    let before = 0, after = 0, cleanBefore = 0, cleanAfter = 0, judged = 0;
    const lines: string[] = [];
    for (const r of articleRows) {
      const refs = references(r);
      let res: Extracted | null = null;
      try { res = run(r); } catch { res = null; }
      const old = oldPipeline(load(r), r.fetch!.finalUrl!);
      const a = res ? fullness(refs, res.text) : 0;
      const b = fullness(refs, old.text);
      if (refs.length) judged++;
      const fullA = a >= 0.9, fullB = b >= 0.9;
      after += +fullA; before += +fullB;
      cleanAfter += +(fullA && !TAIL_JUNK.test((res?.text || "").slice(-300)));
      cleanBefore += +(fullB && !TAIL_JUNK.test(old.text.slice(-300)));
      const c = res?.candidates;
      lines.push([
        String(r.n).padStart(2), r.site.slice(0, 22).padEnd(22), (res?.extractor || "error").slice(0, 13).padEnd(13),
        String(res?.words ?? 0).padStart(6), `D${c?.defuddle?.quality.score.toFixed(2) ?? "-"} R${c?.readability?.quality.score.toFixed(2) ?? "-"}`.padEnd(14),
        `new ${a.toFixed(2)} old ${b.toFixed(2)}`, res?.previewOnly ? "PREVIEW" : "", old.previewOnly ? "(old: preview)" : "",
      ].join(" "));
    }
    console.log(
      `\nCorpus: ${articleRows.length} fetched article pages, ${judged} with a complete reference.\n` +
      `Full text (≥90% of the reference): new pipeline ${after}/${articleRows.length}, old rule ${before}/${articleRows.length}.\n` +
      `Full and no boilerplate in the last 300 characters: new ${cleanAfter}, old ${cleanBefore}.\n` + lines.join("\n"),
    );
    expect(after).toBeGreaterThanOrEqual(before);
    expect(cleanAfter).toBeGreaterThan(cleanBefore);
  }, 600000);

  it("does not mark full articles as previews (CNN, The Hindu, The Verge, El País), but does mark real teasers", () => {
    for (const n of [7, 8, 21, 40]) {
      const r = rows.find((x) => x.n === n);
      if (r && saved(r)) expect(run(r).previewOnly, `row ${n} ${r.site}`).toBe(false);
    }
    for (const n of [13, 14]) {
      const r = rows.find((x) => x.n === n);
      if (r && saved(r)) expect(run(r).previewOnly, `row ${n} ${r.site}`).toBe(true);
    }
  }, 300000);

  it("keeps the tables on the Wikipedia pages", () => {
    const wiki = articleRows.filter((r) => /wikipedia\.org/.test(r.fetch!.finalUrl!));
    expect(wiki.length).toBeGreaterThan(0);
    for (const r of wiki) {
      const ref = path.join(DIR, "out", `${r.n}.defuddle.html`);
      const want = fs.existsSync(ref) ? (fs.readFileSync(ref, "utf8").match(/<table[\s>]/g) || []).length : 0;
      const got = (run(r).html.match(/<table[\s>]/g) || []).length;
      expect(got, `row ${r.n} ${r.site}`).toBeGreaterThanOrEqual(want);
    }
    const list = articleRows.find((r) => r.n === 46);
    if (list) {
      const d = new DOMParser().parseFromString(run(list).html, "text/html");
      const biggest = Math.max(0, ...Array.from(d.querySelectorAll("table")).map((t) => t.querySelectorAll("tr").length));
      expect(biggest).toBeGreaterThanOrEqual(80);
    }
  }, 300000);

  it("leaves no stray <br> between blocks", () => {
    for (const r of articleRows) {
      let res: Extracted;
      try { res = run(r); } catch { continue; }
      const d = new DOMParser().parseFromString(`<body>${res.html}`, "text/html");
      const stray = Array.from(d.querySelectorAll("br")).filter((br) => br.parentElement?.tagName !== "P" && /^(P|H\d|UL|OL|FIGURE|TABLE|BLOCKQUOTE|PRE)$/.test((br.previousElementSibling || br.nextElementSibling)?.tagName || ""));
      expect(stray.length, `row ${r.n} ${r.site}`).toBe(0);
      expect(/<p>\s*(<br>\s*){2,}/.test(res.html) || /(<br>\s*){3,}/.test(res.html), `row ${r.n} br runs`).toBe(false);
    }
  }, 300000);

  it("has no broken image addresses on Wired and The New Yorker (rows 16, 19, 44)", () => {
    for (const n of [16, 19, 44]) {
      const r = rows.find((x) => x.n === n);
      if (!r || !saved(r)) continue;
      const html = load(r);
      const url = r.fetch!.finalUrl!;
      const page = new DOMParser().parseFromString(html, "text/html");
      // Every address the page offers for its images, read the way the HTML standard reads srcset.
      const ok = new Set<string>();
      page.querySelectorAll("img, source").forEach((el) => {
        for (const a of ["src", "data-src", "data-lazy-src", "data-original", "data-url"]) { const v = absolutize(el.getAttribute(a), url); if (v) ok.add(v); }
        for (const a of ["srcset", "data-srcset"]) for (const c of parseSrcset(el.getAttribute(a))) { const v = absolutize(c.url, url); if (v) ok.add(v); }
      });
      const out = new DOMParser().parseFromString(run(r).html, "text/html");
      const imgs = Array.from(out.querySelectorAll("img")).map((i) => i.getAttribute("src") || "");
      expect(imgs.length, `row ${n} keeps images`).toBeGreaterThan(0);
      const broken = imgs.filter((s) => !ok.has(s));
      expect(broken, `row ${n} ${r.site}`).toEqual([]);
    }
  }, 300000);
});
