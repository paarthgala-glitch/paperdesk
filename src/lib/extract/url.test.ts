import { describe, expect, it } from "vitest";
import { ReaderError } from "../types";
import { absolutize, normalizeUrl, sourceKeyForUrl } from "./url";

describe("normalizeUrl", () => {
  it("lower-cases the host, drops www., the fragment and the trailing slash", () => {
    expect(normalizeUrl("https://WWW.Example.COM/Path/To/#section")).toBe("https://example.com/Path/To");
    expect(normalizeUrl("https://example.com/")).toBe("https://example.com");
  });
  it("drops utm_*, fbclid, gclid, mc_* and ref but keeps other parameters in order", () => {
    expect(normalizeUrl("https://example.com/a?utm_source=x&b=2&fbclid=1&gclid=2&mc_cid=3&mc_eid=4&ref=hn&a=1")).toBe("https://example.com/a?b=2&a=1");
  });
  it("keeps WordPress-style ?p=123 links", () => {
    expect(normalizeUrl("http://blog.example.org/?p=123")).toBe("http://blog.example.org?p=123");
    expect(normalizeUrl("https://blog.example.org/?p=123&utm_medium=rss")).toBe("https://blog.example.org?p=123");
  });
  it("adds https:// to a bare address and keeps a port", () => {
    expect(normalizeUrl("example.com/story")).toBe("https://example.com/story");
    expect(normalizeUrl("example.com:8080/a/")).toBe("https://example.com:8080/a");
  });
  it("throws bad-url for nonsense and non-web schemes", () => {
    expect(() => normalizeUrl("not a url at all")).toThrow(ReaderError);
    expect(() => normalizeUrl("javascript:alert(1)")).toThrowError(/web addresses/);
    try { normalizeUrl("ftp://example.com/x"); } catch (e) { expect((e as ReaderError).code).toBe("bad-url"); }
  });
});

describe("sourceKeyForUrl", () => {
  it("is url: plus the normalized address without its scheme, so http and https match", () => {
    expect(sourceKeyForUrl("https://www.example.com/a/?utm_source=x#top")).toBe("url:example.com/a");
    expect(sourceKeyForUrl("http://example.com/a")).toBe(sourceKeyForUrl("https://example.com/a/"));
    expect(sourceKeyForUrl("https://example.com/?p=5")).toBe("url:example.com?p=5");
  });
});

describe("absolutize", () => {
  it("resolves relative and protocol-relative links", () => {
    expect(absolutize("/img/a.jpg", "https://site.com/story/1")).toBe("https://site.com/img/a.jpg");
    expect(absolutize("//cdn.site.com/a.jpg", "http://site.com/")).toBe("https://cdn.site.com/a.jpg");
    expect(absolutize("", "https://site.com/")).toBe("");
  });
});
