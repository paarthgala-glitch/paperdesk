import { describe, expect, it } from "vitest";
import { decodeHtml, decodeWindows1252, decoderFor, headerCharset, metaCharset } from "./charset";

const bytes = (...parts: Array<string | number[]>) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? Array.from(p, (c) => c.charCodeAt(0)) : p)));
const utf8 = (s: string) => new TextEncoder().encode(s);

describe("headerCharset", () => {
  it.each([
    ["text/html; charset=ISO-8859-1", "ISO-8859-1"],
    ['text/html; charset="utf-8"', "utf-8"],
    ["text/html;charset=shift_jis; foo=bar", "shift_jis"],
    ["text/html", null],
    ["", null],
  ])("%s", (ct, want) => expect(headerCharset(ct)).toBe(want));
});

describe("metaCharset", () => {
  it("reads <meta charset>", () => expect(metaCharset(utf8('<html><head><meta charset="windows-1251">'))).toBe("windows-1251"));
  it("reads unquoted and single-quoted values", () => {
    expect(metaCharset(utf8("<meta charset=koi8-r>"))).toBe("koi8-r");
    expect(metaCharset(utf8("<META CHARSET='gbk'/>"))).toBe("gbk");
  });
  it("reads http-equiv content-type", () =>
    expect(metaCharset(utf8('<meta http-equiv="Content-Type" content="text/html; charset=iso-8859-2">'))).toBe("iso-8859-2"));
  it("ignores commented-out tags and unknown names", () => {
    expect(metaCharset(utf8('<!-- <meta charset="koi8-r"> --><meta charset="utf-8">'))).toBe("utf-8");
    expect(metaCharset(utf8('<meta charset="no-such-thing"><meta charset="windows-1252">'))).toBe("windows-1252");
  });
  it("only looks at the first 4 KB", () => {
    expect(metaCharset(utf8(" ".repeat(5000) + '<meta charset="koi8-r">'))).toBeNull();
  });
  it("reads a declared UTF-16 as UTF-8", () => expect(metaCharset(utf8('<meta charset="utf-16">'))).toBe("utf-8"));
  it("isn't fooled by <metadata>", () => expect(metaCharset(utf8('<metadata charset="koi8-r">'))).toBeNull());
  it("handles junk without hanging", () => {
    const t = performance.now();
    expect(metaCharset(utf8("<meta " + "a".repeat(4000)))).toBeNull();
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe("decoderFor", () => {
  it("returns null for unknown and replacement encodings", () => {
    expect(decoderFor("bogus-123")).toBeNull();
    expect(decoderFor("iso-2022-kr")).toBeNull();
    expect(decoderFor("")).toBeNull();
  });
  it("hand-decodes windows-1252 the same way TextDecoder does", () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(decodeWindows1252(all)).toBe(new TextDecoder("windows-1252").decode(all));
  });
});

describe("decodeHtml", () => {
  const cafe = "<p>café — “quoted”</p>";

  it("defaults to UTF-8", () => expect(decodeHtml(utf8(cafe), "text/html")).toBe(cafe));

  it("uses the header charset", () => {
    const latin = bytes("<p>caf", [0xe9], " ", [0x93], "q", [0x94], "</p>");
    expect(decodeHtml(latin, "text/html; charset=windows-1252")).toBe("<p>café “q”</p>");
    expect(decodeHtml(latin, "text/html; charset=iso-8859-1")).toBe("<p>café “q”</p>"); // browsers read Latin-1 as 1252
  });

  it("header beats meta", () => {
    const page = bytes('<meta charset="koi8-r"><p>caf', [0xe9], "</p>");
    expect(decodeHtml(page, "text/html; charset=windows-1252")).toContain("café");
  });

  it("uses <meta charset> when the header has none", () => {
    const page = bytes('<meta charset="windows-1251"><p>', [0xcf, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2], "</p>");
    expect(decodeHtml(page, "text/html")).toContain("Привет");
  });

  it("decodes Shift_JIS from meta", () => {
    const page = bytes('<meta http-equiv="content-type" content="text/html; charset=Shift_JIS"><p>', [0x93, 0xfa, 0x96, 0x7b], "</p>");
    expect(decodeHtml(page, "")).toContain("日本");
  });

  it("a BOM beats everything", () => {
    expect(decodeHtml(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8(cafe)]), "text/html; charset=windows-1252")).toBe(cafe);
    const le = Uint8Array.from([0xff, 0xfe, ...Array.from("<p>hé</p>").flatMap((c) => [c.charCodeAt(0), 0])]);
    expect(decodeHtml(le, "text/html; charset=utf-8")).toBe("<p>hé</p>");
    const be = Uint8Array.from([0xfe, 0xff, ...Array.from("<p>hé</p>").flatMap((c) => [0, c.charCodeAt(0)])]);
    expect(decodeHtml(be)).toBe("<p>hé</p>");
  });

  it("falls back to UTF-8 for unknown names", () => {
    expect(decodeHtml(utf8(cafe), "text/html; charset=x-unknown-thing")).toBe(cafe);
    expect(decodeHtml(utf8('<meta charset="nope">' + cafe), "text/html")).toBe('<meta charset="nope">' + cafe);
  });

  it("replaces bad bytes instead of failing", () => {
    expect(decodeHtml(Uint8Array.from([0x3c, 0xff, 0x3e]), "text/html")).toBe("<�>");
  });
});
