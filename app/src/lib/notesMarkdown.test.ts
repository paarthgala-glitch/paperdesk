import { describe, it, expect } from "vitest";
import { countWords, docToMarkdown, docToText, fileNameFor, isEmptyDoc, markdownToDoc, parseInline, previewFromText, quotesInDoc, titleFromText } from "./notesMarkdown";

const t = (text: string, ...marks: (string | { type: string; attrs: Record<string, unknown> })[]) => ({ type: "text", text, ...(marks.length ? { marks: marks.map((m) => (typeof m === "string" ? { type: m } : m)) } : {}) });
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const h = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [t(text)] });
const li = (...content: unknown[]) => ({ type: "listItem", content });
const task = (checked: boolean, ...content: unknown[]) => ({ type: "taskItem", attrs: { checked }, content });
const row = (type: "tableHeader" | "tableCell", ...cells: unknown[]) => ({ type: "tableRow", content: cells.map((c) => ({ type, content: Array.isArray(c) ? c : [c] })) });
const doc = (...content: unknown[]) => ({ type: "doc", content });

describe("docToMarkdown", () => {
  it("writes headings, paragraphs and marks", () => {
    const md = docToMarkdown(doc(
      h(1, "Title"),
      p(t("Plain, "), t("bold", "bold"), t(" and "), t("both", "bold", "italic"), t(", "), t("gone", "strike"), t(", "), t("under", "underline"), t(", "), t("marked", "highlight"), t(", "), t("x = 1", "code"), t(".")),
      h(3, "Smaller"),
      p(t("See "), t("the site", { type: "link", attrs: { href: "https://example.com/a (b)" } }), t(".")),
    ));
    expect(md).toBe([
      "# Title", "",
      "Plain, **bold** and ***both***, ~~gone~~, <u>under</u>, <mark>marked</mark>, `x = 1`.", "",
      "### Smaller", "",
      "See [the site](https://example.com/a%20%28b%29).", "",
    ].join("\n"));
  });

  it("keeps one bold run across differently marked pieces, and spaces outside the markers", () => {
    expect(docToMarkdown(doc(p(t("a "), t("big ", "bold"), t("deal", "bold", "italic"), t(" b"))))).toBe("a **big *deal*** b\n");
  });

  it("escapes characters that would become formatting", () => {
    expect(docToMarkdown(doc(p(t("2 * 3 = 6, a_b, [x], <b>")), p(t("# not a heading")), p(t("- not a list")), p(t("1. not a list")), p(t("> not a quote")))))
      .toBe("2 \\* 3 = 6, a\\_b, \\[x\\], \\<b>\n\n\\# not a heading\n\n\\- not a list\n\n\\1. not a list\n\n\\> not a quote\n");
  });

  it("writes bullet, numbered and nested lists", () => {
    const md = docToMarkdown(doc(
      { type: "bulletList", content: [li(p(t("One"))), li(p(t("Two")), { type: "orderedList", attrs: { start: 1 }, content: [li(p(t("Two a"))), li(p(t("Two b")))] })] },
      { type: "orderedList", attrs: { start: 3 }, content: [li(p(t("Third"))), li(p(t("Fourth")))] },
    ));
    expect(md).toBe("- One\n- Two\n  1. Two a\n  2. Two b\n\n3. Third\n4. Fourth\n");
  });

  it("writes a check list", () => {
    const md = docToMarkdown(doc({ type: "taskList", content: [task(true, p(t("Read chapter 1"))), task(false, p(t("Write the summary")), { type: "taskList", content: [task(false, p(t("Outline")))] })] }));
    expect(md).toBe("- [x] Read chapter 1\n- [ ] Write the summary\n  - [ ] Outline\n");
  });

  it("writes a table with its header row, escaping pipes and keeping line breaks", () => {
    const md = docToMarkdown(doc(
      p(t("Before")),
      { type: "table", content: [
        row("tableHeader", p(t("Term")), p(t("Meaning", "bold"))),
        row("tableCell", p(t("a | b")), [p(t("first")), p(t("second"))]),
        row("tableCell", p(), p(t("line"), { type: "hardBreak" }, t("break"))),
      ] },
      p(t("After")),
    ));
    expect(md).toBe([
      "Before", "",
      "| Term | **Meaning** |",
      "| --- | --- |",
      "| a \\| b | first<br>second |",
      "|   | line<br>break |", "",
      "After", "",
    ].join("\n"));
  });

  it("gives a table without a header row an empty header, and pads short rows", () => {
    const md = docToMarkdown(doc({ type: "table", content: [row("tableCell", p(t("a")), p(t("b"))), row("tableCell", p(t("c")))] }));
    expect(md).toBe("|   |   |\n| --- | --- |\n| a | b |\n| c |   |\n");
  });

  it("writes quotes, code blocks, dividers and line breaks", () => {
    const md = docToMarkdown(doc(
      { type: "blockquote", content: [p(t("Quoted")), p(t("twice"))] },
      { type: "codeBlock", attrs: { language: "js" }, content: [t("const a = `1`;\n*not bold*")] },
      { type: "horizontalRule" },
      p(t("one"), { type: "hardBreak" }, t("two")),
    ));
    expect(md).toBe("> Quoted\n>\n> twice\n\n```js\nconst a = `1`;\n*not bold*\n```\n\n---\n\none  \ntwo\n");
    expect(docToMarkdown(doc({ type: "codeBlock", content: [t("```\ninner\n```")] }))).toBe("````\n```\ninner\n```\n````\n");
  });

  it("copes with nothing, junk and unknown nodes", () => {
    expect(docToMarkdown(null)).toBe("");
    expect(docToMarkdown("text")).toBe("");
    expect(docToMarkdown(doc(p()))).toBe("");
    expect(docToMarkdown(doc({ type: "mystery", content: [p(t("still here"))] }, null, 5))).toBe("still here\n");
  });
});

describe("plain text helpers", () => {
  const sample = doc(
    h(1, "  Study   plan "),
    p(t("Read "), t("two", "bold"), t(" chapters")),
    { type: "taskList", content: [task(false, p(t("Flashcards")))] },
    { type: "table", content: [row("tableHeader", p(t("Day")), p(t("Topic"))), row("tableCell", p(t("Mon")), p(t("Memory")))] },
  );

  it("puts each block on a line and table cells on one line", () => {
    expect(docToText(sample)).toBe("  Study   plan\nRead two chapters\nFlashcards\nDay\tTopic\nMon\tMemory");
    expect(docToText(null)).toBe("");
  });

  it("takes the title from the first line with text, and the preview from the rest", () => {
    const text = docToText(sample);
    expect(titleFromText(text)).toBe("Study plan");
    expect(titleFromText("\n\n  \nsecond")).toBe("second");
    expect(titleFromText("")).toBe("");
    expect(titleFromText("x".repeat(200)).length).toBe(120);
    expect(previewFromText(text)).toBe("Read two chapters Flashcards Day Topic Mon Memory");
    expect(previewFromText("only a title")).toBe("");
  });

  it("counts words", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("  one two\nthree\tfour ")).toBe(4);
  });

  it("knows an empty note from one with only a table or a divider", () => {
    expect(isEmptyDoc(doc(p()))).toBe(true);
    expect(isEmptyDoc(doc(p(t("   ")), { type: "bulletList", content: [li(p())] }))).toBe(true);
    expect(isEmptyDoc(null)).toBe(true);
    expect(isEmptyDoc(doc(p(t("a"))))).toBe(false);
    expect(isEmptyDoc(doc({ type: "horizontalRule" }))).toBe(false);
    expect(isEmptyDoc(doc({ type: "table", content: [row("tableCell", p())] }))).toBe(false);
  });

  it("makes a safe file name", () => {
    expect(fileNameFor("Study plan: week 1/2?")).toBe("Study-plan-week-12");
    expect(fileNameFor("   ")).toBe("note");
    expect(fileNameFor("../../etc")).toBe("etc");
  });
});

// ── Step 2: quote cards, collapsible sections, Markdown → document ──
const card = (attrs: Record<string, unknown>) => ({ type: "quoteCard", attrs: { highlightId: "h1", docId: "d1", color: "mint", text: "Words *as* read", note: "", title: "The Article", ...attrs } });
const fold = (open: boolean, title: string, ...body: unknown[]) => ({ type: "collapsible", attrs: { open }, content: [{ type: "collapsibleSummary", content: [t(title)] }, { type: "collapsibleContent", content: body }] });

describe("quote cards", () => {
  it("are written as a quote with the note and a linked source, and read back as the same card", () => {
    const d = doc(card({ note: "Remember this" }));
    const md = docToMarkdown(d);
    expect(md).toBe(["> Words \\*as\\* read", ">", "> *Note:* Remember this", ">", '> — The Article [↗](#/read/d1?h=h1 "mint")', ""].join("\n"));
    expect(markdownToDoc(md)).toEqual(d);
  });

  it("keep several lines, and a card without a note or title survives too", () => {
    const d = doc(card({ text: "one\ntwo", title: "" }), p(t("after")));
    expect(markdownToDoc(docToMarkdown(d))).toEqual(d);
  });

  it("show in plain text with their note and source", () => {
    expect(docToText(doc(p(t("Intro")), card({ note: "mine" })))).toBe("Intro\n“Words *as* read”\nNote: mine\n— The Article");
  });

  it("count as content, and their highlight ids are listed once each", () => {
    expect(isEmptyDoc(doc(card({})))).toBe(false);
    expect(quotesInDoc(doc(card({ highlightId: "a" }), p(t("x")), fold(true, "S", card({ highlightId: "b" })), card({ highlightId: "a" })))).toEqual(["a", "b"]);
    expect(quotesInDoc(doc(p(t("none"))))).toEqual([]);
  });

  it("an ordinary quote ending with a dash line is still a quote", () => {
    expect(markdownToDoc("> To be\n>\n> — Hamlet").content![0].type).toBe("blockquote");
  });
});

describe("collapsible sections", () => {
  it("become <details> and come back, open or folded", () => {
    const d = doc(fold(false, "More", p(t("Hidden "), t("text", "bold"))), fold(true, "Open one", { type: "bulletList", content: [li(p(t("a")))] }));
    const md = docToMarkdown(d);
    expect(md).toContain("<details>\n<summary>More</summary>\n\nHidden **text**\n\n</details>");
    expect(md).toContain("<details open>");
    expect(markdownToDoc(md)).toEqual(d);
    expect(docToText(d)).toBe("More\nHidden text\nOpen one\na");
  });
});

describe("markdownToDoc", () => {
  it("reads headings (three levels), paragraphs with marks and links", () => {
    expect(markdownToDoc("# One\n\n#### Four\n\nSome **bold**, *it*, ~~gone~~, `x*y`, [site](https://example.com) and [bad](javascript:alert(1)).")).toEqual(doc(
      h(1, "One"), h(3, "Four"),
      p(t("Some "), t("bold", "bold"), t(", "), t("it", "italic"), t(", "), t("gone", "strike"), t(", "), t("x*y", "code"), t(", "), t("site", { type: "link", attrs: { href: "https://example.com" } }), t(" and "), t("bad"), t(".")),
    ));
  });

  it("reads nested and numbered lists and check lists", () => {
    expect(markdownToDoc("- a\n  - b\n- c\n\n3. x\n4. y\n\n- [ ] todo\n- [x] done")).toEqual(doc(
      { type: "bulletList", content: [li(p(t("a")), { type: "bulletList", content: [li(p(t("b")))] }), li(p(t("c")))] },
      { type: "orderedList", attrs: { start: 3 }, content: [li(p(t("x"))), li(p(t("y")))] },
      { type: "taskList", content: [task(false, p(t("todo"))), task(true, p(t("done")))] },
    ));
  });

  it("reads quotes, fenced code, dividers and line breaks", () => {
    expect(markdownToDoc("> quoted **bit**\n> more\n\n```js\nconst a = 1;\n```\n\n---\n\nline one  \nline two")).toEqual(doc(
      { type: "blockquote", content: [p(t("quoted "), t("bit", "bold"), t(" more"))] },
      { type: "codeBlock", attrs: { language: "js" }, content: [t("const a = 1;")] },
      { type: "horizontalRule" },
      p(t("line one"), { type: "hardBreak" }, t("line two")),
    ));
  });

  it("reads tables with a header row, escaped pipes and short rows", () => {
    const cell = (type: string, ...c: unknown[]) => ({ type, content: [c.length ? p(...c) : { type: "paragraph" }] });
    expect(markdownToDoc("| Name | Note |\n| --- | :-: |\n| a \\| b | **x** |\n| c |")).toEqual(doc({ type: "table", content: [
      { type: "tableRow", content: [cell("tableHeader", t("Name")), cell("tableHeader", t("Note"))] },
      { type: "tableRow", content: [cell("tableCell", t("a | b")), cell("tableCell", t("x", "bold"))] },
      { type: "tableRow", content: [cell("tableCell", t("c")), cell("tableCell")] },
    ] }));
  });

  it("round-trips a note through Markdown", () => {
    const d = doc(
      h(2, "Plan"),
      p(t("A "), t("link", { type: "link", attrs: { href: "https://example.com/x" } }), t(" and "), t("code", "code"), t(".")),
      { type: "bulletList", content: [li(p(t("one")), { type: "orderedList", attrs: { start: 1 }, content: [li(p(t("inner")))] }), li(p(t("two")))] },
      { type: "taskList", content: [task(true, p(t("done")))] },
      { type: "blockquote", content: [p(t("q"))] },
      { type: "codeBlock", attrs: { language: null }, content: [t("x  = 1\n  y")] },
      { type: "horizontalRule" },
      { type: "table", content: [row("tableHeader", p(t("H1")), p(t("H2"))), row("tableCell", p(t("a")), p(t("b")))] },
      card({}),
      fold(true, "Fold", p(t("in"))),
    );
    expect(markdownToDoc(docToMarkdown(d))).toEqual(d);
  });

  it("never throws and keeps odd input as text", () => {
    for (const md of ["", "**", "[a](", "<details>", "| a |\n|", "```", "- ", "> ", "\\", "*a **b* c**"]) expect(() => markdownToDoc(md)).not.toThrow();
    expect(markdownToDoc("")).toEqual(doc({ type: "paragraph" }));
    expect(parseInline("2 * 3 * 4")).toEqual([t("2 * 3 * 4")]);
    expect(parseInline("snake_case_name")).toEqual([t("snake_case_name")]);
    expect(parseInline("see https://example.com/a.")).toEqual([t("see "), t("https://example.com/a", { type: "link", attrs: { href: "https://example.com/a" } }), t(".")]);
  });
});

describe("code survives a round trip", () => {
  const code = (text: string, language: string | null = null) => ({ type: "codeBlock", attrs: { language }, content: [t(text)] });
  const same = (...nodes: unknown[]) => { const d = doc(...nodes); expect(markdownToDoc(docToMarkdown(d))).toEqual(d); };

  it("keeps blank lines, trailing spaces, tabs and # lines in a code block", () => {
    same(code("a\n\n\n\nb   \n   \n\tif x:\n\t\ty\tz\n# not a heading\n", "py"));
    same(code("```js\nnested\n```"), p(t("after")));
  });

  it("keeps them in lists, check lists and quotes too", () => {
    const text = "one\n\n\n\ttwo  \n   \n- three\n> four";
    same({ type: "bulletList", content: [li(p(t("a")), code(text)), li(p(t("b")))] });
    same({ type: "orderedList", attrs: { start: 9 }, content: [li(p(t("a")), code(text)), li(p(t("b")), code(text))] });
    same({ type: "taskList", content: [task(true, p(t("a")), code(text))] });
    same({ type: "blockquote", content: [p(t("q")), code(text)] });
  });

  it("a collapsible section isn't ended by </details> in code or in plain words", () => {
    same(fold(true, "Tags", code("<details>\n</details>\n</details>", "html"), p(t("then "), t("</details>", "code"), t(" and </details> here"))), p(t("outside")));
    same(fold(false, "Outer", fold(true, "Inner", code("</details>")), { type: "bulletList", content: [li(p(t("x")), code("</details>\n\n\n</summary>"))] }), p(t("outside")));
    same({ type: "collapsible", attrs: { open: true }, content: [{ type: "collapsibleSummary", content: [t("</summary>", "code"), t(" explained")] }, { type: "collapsibleContent", content: [p(t("in"))] }] });
  });

  it("keeps runs of backticks in inline code", () => {
    same(p(t("use "), t("a `` b ` c", "code"), t(" here")));
  });

  it("shifts headings, not # lines in code", () => {
    expect(docToMarkdown(doc(h(1, "Top"), code("# comment")), { shiftHeadings: 2 })).toBe("### Top\n\n```\n# comment\n```\n");
    expect(docToMarkdown(doc(h(1, "Top")))).toBe("# Top\n");
  });

  it("reads tab-indented lists and code written elsewhere", () => {
    expect(markdownToDoc("- a\n\t- b\n\n```make\nall:\n\techo hi\n```")).toEqual(doc(
      { type: "bulletList", content: [li(p(t("a")), { type: "bulletList", content: [li(p(t("b")))] })] },
      code("all:\n\techo hi", "make"),
    ));
  });
});
