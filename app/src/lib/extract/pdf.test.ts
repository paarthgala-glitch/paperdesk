// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

const item = (str: string, x: number, y: number, h = 10, fontName = "g_d0_f1") => ({ str, transform: [h, 0, 0, h, x, y], width: str.length * h * 0.5, height: h, fontName });
const LONG = "This is a long line of body text that goes across the whole column of the page";

const pdf = vi.hoisted(() => ({ numPages: 2, blank: false, cleaned: 0 }));

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: (params: { isEvalSupported?: boolean; enableXfa?: boolean }) => {
    if (params.enableXfa !== false || params.isEvalSupported !== false) throw new Error("unsafe options");
    const page = (n: number) => ({
      view: [0, 0, 600, 800],
      cleanup: () => { pdf.cleaned++; return true; },
      getTextContent: async () => ({
        items: pdf.blank ? [] : [item("Report Title", 50, 760, 20), item(LONG, 50, 700), item("and it ends here.", 50, 686), item(LONG, 70, 660), item("closing words.", 50, 646), item(String(n), 300, 30)],
        styles: {},
      }),
    });
    return {
      promise: Promise.resolve({ numPages: pdf.numPages, getMetadata: async () => ({ info: { Title: "Report Title", Author: "A. Writer", CreationDate: "D:20240131120000Z" } }), getPage: async (p: number) => page(p) }),
      destroy: async () => {},
    };
  },
}));

import { MAX_PDF_PAGES, isPageNumber, pdfBlocks, pdfSourceKey, pdfToResult, toParts } from "./pdf";

describe("pdfBlocks", () => {
  it("joins lines into paragraphs, finds headings and drops page numbers", () => {
    const pages = [1, 2, 3].map((n) => ({ items: [item("Chapter One", 50, 760, 20), item(LONG, 50, 700), item("and it ends here.", 50, 686), item(LONG, 70, 660), item("closing words.", 50, 646), item(String(n), 300, 30)], box: [0, 0, 600, 800] }));
    const blocks = pdfBlocks(pages);
    expect(blocks[0]).toEqual({ t: "h", s: "Chapter One" });
    expect(blocks[1]).toEqual({ t: "p", s: `${LONG} and it ends here.` });
    expect(blocks[2]).toEqual({ t: "p", s: `${LONG} closing words.` });
    expect(blocks.some((b) => /^\d$/.test(b.s))).toBe(false);
  });
  it("throws no-article for scanned PDFs with no text", () => {
    expect(() => pdfBlocks([{ items: [], box: [0, 0, 600, 800] }])).toThrowError(/no selectable text/);
  });
  it("reads two-column pages column by column", () => {
    const items = [];
    for (let i = 0; i < 12; i++) {
      items.push(item(`Left column line ${i} with plenty of words in it`, 50, 700 - i * 14));
      items.push(item(`Right column line ${i} with plenty of words in it`, 330, 700 - i * 14));
    }
    const text = pdfBlocks([{ items, box: [0, 0, 600, 800] }]).map((b) => b.s).join(" ");
    expect(text.indexOf("Left column line 11")).toBeLessThan(text.indexOf("Right column line 0"));
  });
  it("knows page numbers and keeps chapter words", () => {
    for (const t of ["12", "- 12 -", "Page 3 of 9", "12 / 300", "xiv"]) expect(isPageNumber(t), t).toBe(true);
    for (const t of ["Civic", "II", "1984 was a year"]) expect(isPageNumber(t), t).toBe(false);
  });
  it("skips empty items", () => {
    expect(toParts([{ str: " ", transform: [10, 0, 0, 10, 0, 0] }])).toEqual([]);
  });
});

describe("pdfToResult", () => {
  it("reads the PDF with safe options and returns text, a source key and the page count", async () => {
    const file = new File([new Uint8Array([37, 80, 68, 70])], "Annual Report (1).pdf", { type: "application/pdf" });
    const progress: number[][] = [];
    const r = await pdfToResult(file, (d, t) => progress.push([d, t]));
    expect(r.title).toBe("Report Title");
    expect(r.author).toBe("A. Writer");
    expect(r.published).toBe("2024-01-31");
    expect(r.sourceKey).toBe(`pdf:annual report.pdf:${file.size}`);
    expect(r.pages).toBe(2);
    expect(r.extractor).toBe("pdf");
    expect(r.html.startsWith("<p>")).toBe(true); // the repeated title heading is dropped
    expect(r.text).toContain("and it ends here.");
    expect(progress).toEqual([[1, 2], [2, 2]]);
  });
  it("frees each page after reading it", async () => {
    pdf.numPages = 2; pdf.cleaned = 0;
    await pdfToResult(new File([new Uint8Array([37])], "a.pdf"));
    expect(pdf.cleaned).toBe(2);
  });
  it("reads at most MAX_PDF_PAGES pages and says so", async () => {
    pdf.numPages = MAX_PDF_PAGES + 50; pdf.cleaned = 0;
    try {
      const progress: number[][] = [];
      const r = await pdfToResult(new File([new Uint8Array([37])], "huge.pdf"), (d, t) => progress.push([d, t]));
      expect(pdf.cleaned).toBe(MAX_PDF_PAGES);
      expect(progress.at(-1)).toEqual([MAX_PDF_PAGES, MAX_PDF_PAGES]);
      expect(r.pages).toBe(MAX_PDF_PAGES + 50);
      expect(r.notes[0]).toMatch(/only the first 2000/);
    } finally { pdf.numPages = 2; }
  }, 60_000);
  it("rejects a PDF that yields no text with a clear error", async () => {
    pdf.blank = true;
    try { await expect(pdfToResult(new File([new Uint8Array([37])], "scan.pdf"))).rejects.toThrow(/no selectable text|No readable text/); }
    finally { pdf.blank = false; }
  });
  it("makes the documented source key", () => {
    expect(pdfSourceKey({ name: "Paper.PDF", size: 10 })).toBe("pdf:paper.pdf:10");
  });
});
