import { describe, expect, it } from "vitest";
import { classify, GENRES } from "./classify";
import { countWords, normalizeDate, textToHTML } from "./text";

describe("classify", () => {
  it("sorts by keywords and gives tags, a summary and a level", () => {
    const text = "The software model learns from data. Machine learning code runs online. An algorithm on a computer is digital technology.\n\nMore about the app.";
    const r = classify({ title: "AI and software", text });
    expect(r.genre).toBe("Technology & AI");
    expect(r.tags.length).toBeGreaterThan(0);
    expect(r.summary).toBe("The software model learns from data. Machine learning code runs online.");
    expect(["Easy", "Medium", "Dense"]).toContain(r.level);
  });
  it("falls back to General and spots fiction", () => {
    expect(classify({ title: "", text: "Zzz qqq." }).genre).toBe("General");
    const dialogue = Array.from({ length: 12 }, () => `“We should go now,” she said. “Not yet,” he replied.`).join(" ");
    expect(classify({ title: "", text: dialogue }).genre).toBe("Fiction");
  });
  it("lists every genre", () => {
    expect(GENRES).toHaveLength(12);
    expect(GENRES).toContain("Fiction");
    expect(GENRES.at(-1)).toBe("General");
  });
});

describe("text helpers", () => {
  it("counts words in any script", () => {
    expect(countWords("one two  three")).toBe(3);
    expect(countWords("東京で地震がありました")).toBeGreaterThan(2);
  });
  it("normalizes dates", () => {
    expect(normalizeDate("2026/11/5")).toBe("2026-11-05");
    expect(normalizeDate("2026-11-07T15:15:47.276Z")).toBe("2026-11-07T15:15:47.276Z");
    expect(normalizeDate("not a date")).toBe("");
  });
  it("escapes text when making HTML", () => {
    expect(textToHTML("a <b> & c, done.")).toBe("<p>a &lt;b&gt; &amp; c, done.</p>");
  });
});
