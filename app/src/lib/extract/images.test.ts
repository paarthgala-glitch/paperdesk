// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { bestCandidate, isTrackingPixel, parseSrcset, revealImages, unwrapNoscriptImages } from "./images";

const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("parseSrcset", () => {
  it("keeps commas inside URLs, as the HTML standard does", () => {
    const c = parseSrcset("https://media.wired.com/photos/x/master/w_320,c_limit/a.jpg 320w, https://media.wired.com/photos/x/master/w_1600,c_limit/a.jpg 1600w");
    expect(c.map((k) => k.url)).toEqual([
      "https://media.wired.com/photos/x/master/w_320,c_limit/a.jpg",
      "https://media.wired.com/photos/x/master/w_1600,c_limit/a.jpg",
    ]);
    expect(c.map((k) => k.w)).toEqual([320, 1600]);
  });
  it("reads x descriptors and URLs with no descriptor", () => {
    expect(parseSrcset("a.jpg, b.jpg 2x")).toEqual([{ url: "a.jpg", w: 0, x: 0 }, { url: "b.jpg", w: 0, x: 2 }]);
  });
});

describe("bestCandidate", () => {
  it("picks the widest up to 1600px, else the smallest", () => {
    expect(bestCandidate("s.jpg 400w, m.jpg 1200w, l.jpg 2400w")).toBe("m.jpg");
    expect(bestCandidate("xl.jpg 3000w, l.jpg 2400w")).toBe("l.jpg");
    expect(bestCandidate("")).toBe("");
  });
});

describe("revealImages", () => {
  it("keeps a working src and drops srcset", () => {
    const d = doc(`<img src="https://a.com/real.jpg" srcset="https://a.com/w_1,c_2/x.jpg 2000w" data-src="https://a.com/other.jpg">`);
    revealImages(d);
    const img = d.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("https://a.com/real.jpg");
    expect(img.hasAttribute("srcset")).toBe(false);
  });
  it("replaces placeholders with data-src or the best srcset candidate", () => {
    const d = doc(`<img id="a" src="data:image/gif;base64,R0lG" data-src="https://a.com/lazy.jpg">
      <img id="b" src="/spacer.gif" data-srcset="https://a.com/w_640,c_limit/p.jpg 640w, https://a.com/w_1280,c_limit/p.jpg 1280w">
      <picture><source srcset="https://a.com/pic.webp 800w"><img id="c"></picture>`);
    revealImages(d);
    expect(d.getElementById("a")!.getAttribute("src")).toBe("https://a.com/lazy.jpg");
    expect(d.getElementById("b")!.getAttribute("src")).toBe("https://a.com/w_1280,c_limit/p.jpg");
    expect(d.getElementById("c")!.getAttribute("src")).toBe("https://a.com/pic.webp");
    expect(d.querySelector("source")).toBeNull();
  });
  it("removes tracking pixels", () => {
    const d = doc(`<img src="https://a.com/p.gif" width="1" height="1"><img src="https://sb.scorecardresearch.com/p?c1=2"><img src="https://a.com/photo.jpg">`);
    revealImages(d);
    expect(Array.from(d.querySelectorAll("img")).map((i) => i.getAttribute("src"))).toEqual(["https://a.com/photo.jpg"]);
    expect(isTrackingPixel(doc(`<img width="2" height="2">`).querySelector("img")!)).toBe(true);
  });
});

describe("unwrapNoscriptImages", () => {
  it("gives a placeholder the noscript source, and skips beacons", () => {
    const d = doc(`<div><img src="data:image/gif;base64,R0lG"><noscript><img src="https://a.com/real.jpg"></noscript></div>
      <p><noscript><img src="https://sb.scorecardresearch.com/p?c=1" width="1" height="1"></noscript></p>`);
    unwrapNoscriptImages(d);
    expect(d.querySelector("div img")!.getAttribute("src")).toBe("https://a.com/real.jpg");
    expect(d.querySelectorAll("img").length).toBe(1);
  });
});
