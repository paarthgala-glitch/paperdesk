// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { namedAnchorsToIds, restoreFootnoteTargets } from "./article";

const page = (body: string) => new DOMParser().parseFromString(`<!doctype html><html><body>${body}</body></html>`, "text/html");

describe("footnote targets", () => {
  it("turns <a name> targets into ids before extraction", () => {
    const doc = page('<p>x<a href="#f1n">1</a></p><p><a name="f1n">1</a> note</p>');
    namedAnchorsToIds(doc);
    expect(doc.getElementById("f1n")?.textContent).toBe("1");
  });

  it("gives a dropped target's id to the matching note paragraph", () => {
    const source = page('<p><a name="f1n" id="f1n">1</a></p>');
    const out = restoreFootnoteTargets('<p>Text [<a href="#rd-f1n">1</a>]</p><p>[1] The note.</p><p>[2] Other.</p>', source);
    const d = page(out);
    expect(d.getElementById("rd-f1n")?.textContent).toBe("[1] The note.");
  });

  it("leaves links alone when the target already exists or isn't a number", () => {
    const source = page('<p><a id="intro">Intro</a></p>');
    const html = '<p><a href="#rd-intro">see</a></p><p>Intro text</p>';
    expect(restoreFootnoteTargets(html, source)).toBe(html);
  });
});
