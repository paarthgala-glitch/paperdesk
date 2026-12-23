import { describe, expect, it, vi } from "vitest";
vi.mock("../lib/repo", () => ({ getDoc: vi.fn(), searchAll: vi.fn() }));
import { findAll } from "./SearchTab";

describe("findAll", () => {
  it("finds matches ignoring case", () => {
    expect(findAll("Pencils and PENCIL cases", "pencil")).toEqual([[0, 6], [12, 18]]);
    expect(findAll("anything", "  ")).toEqual([]);
  });

  it("keeps offsets aligned with the original text when lower-casing would change its length", () => {
    // "İ".toLowerCase() is two characters, which used to shift every later match.
    const text = "İİİ then Istanbul and the end";
    for (const [a, b] of findAll(text, "the")) expect(text.slice(a, b).toLowerCase()).toBe("the");
    expect(findAll(text, "end")).toEqual([[text.indexOf("end"), text.indexOf("end") + 3]]);
  });
});
