// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { embedLink, sanitizeArticle } from "./sanitize";

const dom = (html: string) => new DOMParser().parseFromString(`<body>${html}`, "text/html").body;

describe("sanitizeArticle", () => {
  it("removes script, style, forms, svg and event/style attributes", () => {
    const out = sanitizeArticle(`<p onclick="x()" style="color:red" class="c">Hi<script>alert(1)</script></p><style>p{}</style>
      <form><input value="x"><button>Go</button></form><svg><circle/></svg><object data="x.swf"></object>`);
    expect(out).toBe("<p>Hi</p>");
  });
  it("keeps article structure: headings, lists, quotes, code, tables, figures, sup/sub", () => {
    const html = `<h2>A</h2><ul><li>one</li></ul><ol start="3"><li>three</li></ol><blockquote>q</blockquote><pre><code>let x = 1;</code></pre>
      <table><thead><tr><th scope="col">h</th></tr></thead><tbody><tr><td colspan="2">d</td></tr></tbody></table>
      <figure><img src="https://a.com/i.jpg" alt="alt"><figcaption>Cap</figcaption></figure><p>E=mc<sup>2</sup> H<sub>2</sub>O</p>`;
    const b = dom(sanitizeArticle(html));
    for (const sel of ["h2", "ul li", "ol[start='3']", "blockquote", "pre code", "th[scope]", "td[colspan='2']", "figure img", "figcaption", "sup", "sub"]) {
      expect(b.querySelector(sel), sel).not.toBeNull();
    }
  });
  it("turns h1 into h2 and math into its TeX", () => {
    const b = dom(sanitizeArticle(`<h1>Title</h1><p>Let <math alttext="x^2"><mi>x</mi></math> be.</p>`));
    expect(b.querySelector("h1")).toBeNull();
    expect(b.querySelector("h2")!.textContent).toBe("Title");
    expect(b.querySelector("p code")!.textContent).toBe("x^2");
  });
  it("only allows http(s) and data:image sources and web/mail/fragment links", () => {
    const b = dom(sanitizeArticle(`<p><img src="javascript:alert(1)"><img src="data:image/png;base64,iVBOR"><img src="data:text/html,x">
      <img src="https://a.com/ok.jpg"><a href="javascript:alert(1)">bad</a> <a href="mailto:a@b.c">mail</a></p>`));
    expect(Array.from(b.querySelectorAll("img")).map((i) => i.getAttribute("src"))).toEqual(["data:image/png;base64,iVBOR", "https://a.com/ok.jpg"]);
    expect(b.querySelector("a:not([href])")).toBeNull(); // the bad link is unwrapped to text
    expect(b.textContent).toContain("bad");
    expect(b.querySelector('a[href="mailto:a@b.c"]')).not.toBeNull();
  });
  it("opens external links in a new tab without a referrer", () => {
    const a = dom(sanitizeArticle(`<p><a href="https://x.com/">x</a></p>`)).querySelector("a")!;
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    const img = dom(sanitizeArticle(`<p><img src="https://a.com/i.jpg"></p>`)).querySelector("img")!;
    expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(img.getAttribute("loading")).toBe("lazy");
  });
  it("keeps footnote links, with prefixed ids that can't clash with the app", () => {
    const out = sanitizeArticle(`<p>Text<sup><a href="#fn1" id="ref1">1</a></sup></p><ol><li id="fn1">Note <a href="#ref1">↩</a></li></ol>`);
    const b = dom(out);
    expect(b.querySelector('a[href="#rd-fn1"]')).not.toBeNull();
    expect(b.querySelector('li[id="rd-fn1"]')).not.toBeNull();
    expect(b.querySelector('a[href="#rd-fn1"]')!.hasAttribute("target")).toBe(false);
    expect(sanitizeArticle(out)).toBe(out); // safe to run again at render time
  });
  it("makes links and images absolute against the page, and same-page links into #fragments", () => {
    const b = dom(sanitizeArticle(`<p><a href="/other">o</a> <a href="https://site.com/story#fn2">n</a><img src="img/a.jpg"></p>`, "https://site.com/story"));
    expect(b.querySelector("a")!.getAttribute("href")).toBe("https://site.com/other");
    expect(b.querySelectorAll("a")[1].getAttribute("href")).toBe("#rd-fn2");
    expect(b.querySelector("img")!.getAttribute("src")).toBe("https://site.com/img/a.jpg");
    // Without a page address, relative links can't be kept.
    expect(dom(sanitizeArticle(`<p><img src="img/a.jpg">x</p>`)).querySelector("img")).toBeNull();
  });
  it("replaces videos and embeds with a plain link paragraph", () => {
    const b = dom(sanitizeArticle(`<p>Watch:</p><iframe src="https://www.youtube.com/embed/abcDEF12345?rel=0"></iframe>
      <video src="https://a.com/v.mp4"></video><iframe src="https://datawrapper.dwcdn.net/xyz/1/"></iframe><iframe></iframe>`));
    const ps = Array.from(b.querySelectorAll("p")).map((p) => p.textContent);
    expect(ps).toEqual(["Watch:", "Video: https://www.youtube.com/watch?v=abcDEF12345", "Video: https://a.com/v.mp4", "Embedded content: https://datawrapper.dwcdn.net/xyz/1/"]);
    expect(b.querySelector("iframe, video")).toBeNull();
  });
  it("turns text-only layout divs into paragraphs and splits <br><br> runs", () => {
    const b = dom(sanitizeArticle(`<div>Just text</div><div>One<br><br>Two<br>still two<h2>H</h2>tail text</div>`));
    expect(Array.from(b.querySelectorAll("p")).map((p) => p.textContent)).toEqual(["Just text", "One", "Twostill two", "tail text"]);
  });
});

describe("embedLink", () => {
  it("maps YouTube and Vimeo players to their pages", () => {
    expect(embedLink("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(embedLink("https://player.vimeo.com/video/12345?h=1")).toBe("https://vimeo.com/12345");
    expect(embedLink("javascript:x")).toBe("");
  });
});

describe("line breaks", () => {
  it("drops <br> between paragraphs (paulgraham.com shape) and splits paragraphs on <br><br>", () => {
    const pg = `<div><p>July 2010</p><br><p>First paragraph.</p>\n<br>\n<p>Second paragraph.</p><br><br><h2>Part</h2><br><p>One line<br>same para<br><br>New para<br> <br>Third</p><br></div>`;
    const b = dom(sanitizeArticle(pg));
    expect(b.querySelectorAll("p > br, div > br, body > br").length).toBe(1); // only the single break inside a paragraph
    expect(Array.from(b.querySelectorAll("p")).map((p) => p.textContent)).toEqual(["July 2010", "First paragraph.", "Second paragraph.", "One linesame para", "New para", "Third"]);
    expect(sanitizeArticle(sanitizeArticle(pg))).toBe(sanitizeArticle(pg));
  });
});
