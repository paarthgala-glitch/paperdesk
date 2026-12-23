// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Highlight } from "../lib/types";
import { create, type KitApi, type CreateOptions } from "./kit";
import { toggleColor, validColors } from "../lib/palette";
import { installDomStubs, installHighlightAPI, removeHighlightAPI, settle, type FakeHighlight } from "./test-env";

const ARTICLE = `
<p>There is a small sound a pencil makes when it underlines a sentence.</p>
<h2>The margin was the first interface</h2>
<p>Medieval scribes left notes in the margins of manuscripts.</p>
<p>That habit survived the printing press, the paperback and the photocopier.</p>
<h2>Coming back</h2>
<p>The real test of a reading tool is not the first visit.</p>`;

let root: HTMLElement;
let api: KitApi | null = null;

function mount(opts: Partial<CreateOptions> = {}) {
  api = create({ root, docId: "doc1", article: { title: "The Long Way", author: "Mara" }, ...opts });
  return api;
}
function hl(text: string, extra: Partial<Highlight> = {}): Highlight {
  const full = root.textContent || "";
  const start = full.indexOf(text);
  return {
    id: "h-" + start, docId: "doc1", color: "yellow", note: "", start, end: start + text.length, text,
    prefix: full.slice(Math.max(0, start - 32), start), suffix: full.slice(start + text.length, start + text.length + 32),
    section: "Introduction", created: 1, updatedAt: 1, deleted: false, ...extra,
  };
}
const para = (i: number) => root.querySelectorAll("p")[i] as HTMLParagraphElement;

beforeEach(() => {
  installDomStubs();
  document.body.innerHTML = "";
  root = document.createElement("article");
  root.innerHTML = ARTICLE;
  document.body.append(root);
});
afterEach(() => {
  api?.destroy();
  api = null;
  removeHighlightAPI();
  vi.restoreAllMocks();
});

describe("removing a highlight", () => {
  it("offers Undo, which brings it back with its colour and note", () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ highlights: [hl("small sound", { color: "pink", note: "Mine" })], onHighlightsChange });
    const id = a.highlights[0].id;
    a.openHighlight(id);
    (document.querySelector('.kit-pop [data-x="delete"]') as HTMLButtonElement).click();
    expect(a.highlights).toHaveLength(0);
    const toastEl = document.querySelector(".kit-toast")!;
    expect(toastEl.textContent).toContain("Highlight removed");
    toastEl.querySelector("button")!.click();
    expect(a.highlights).toHaveLength(1);
    expect(a.highlights[0]).toMatchObject({ id, color: "pink", note: "Mine", deleted: false });
    expect(onHighlightsChange.mock.calls.map((c) => c[1].type)).toEqual(["remove", "add"]);
    expect(toastEl.querySelector("button")).toBeNull();
    expect(toastEl.textContent).toBe("Highlight restored");
  });
});

describe("create / destroy", () => {
  it("removes every listener, element, style, timer and observer it added", async () => {
    type Call = [EventTarget, string, unknown];
    const added: Call[] = [], removed: Call[] = [];
    for (const target of [window, document] as EventTarget[]) {
      const add = target.addEventListener.bind(target), rem = target.removeEventListener.bind(target);
      vi.spyOn(target, "addEventListener").mockImplementation((type: string, fn: unknown, o?: unknown) => { added.push([target, type, fn]); add(type, fn as EventListener, o as AddEventListenerOptions); });
      vi.spyOn(target, "removeEventListener").mockImplementation((type: string, fn: unknown, o?: unknown) => { removed.push([target, type, fn]); rem(type, fn as EventListener, o as EventListenerOptions); });
    }
    const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
    const before = document.head.querySelectorAll("style").length;
    const a = mount({ highlights: [hl("small sound")], position: { offset: 0, snippet: "" } });
    await settle();
    expect(added.length).toBeGreaterThan(8);
    expect(document.querySelector(".kit-toolbar")).not.toBeNull();
    expect(document.head.querySelectorAll("style").length).toBe(before + 1);
    a.toast("Hello");
    expect(document.querySelector(".kit-toast")).not.toBeNull();

    a.destroy();
    api = null;
    for (const [t, type, fn] of added) expect(removed.some(([t2, type2, fn2]) => t2 === t && type2 === type && fn2 === fn)).toBe(true);
    expect(document.querySelector(".kit-toolbar, .kit-pop, .kit-toast")).toBeNull();
    expect(document.head.querySelectorAll("style").length).toBe(before);
    expect(disconnect).toHaveBeenCalled();
    expect(a.isDestroyed()).toBe(true);
  });

  it("clears its timers (no toast or save fires after destroy)", async () => {
    // Every timer started from kit.js is either cleared by destroy or has already run.
    const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout;
    const live = new Set<unknown>();
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
      const fromKit = /kit\.js/.test(new Error().stack || "");
      const id: unknown = realSet(() => { live.delete(id); fn(); }, ms);
      if (fromKit) live.add(id);
      return id;
    }) as typeof setTimeout);
    vi.spyOn(globalThis, "clearTimeout").mockImplementation(((id: unknown) => { live.delete(id); realClear(id as number); }) as typeof clearTimeout);
    const onPosition = vi.fn();
    const a = mount({ onPosition });
    a.toast("x");
    window.dispatchEvent(new Event("scroll"));
    await settle(40);
    expect(live.size).toBeGreaterThan(0);
    a.destroy();
    api = null;
    expect(live.size).toBe(0);
    onPosition.mockClear();
    await settle(400);
    expect(onPosition).not.toHaveBeenCalled();
    expect(document.querySelector(".kit-toast")).toBeNull();
  });

  it("can be created twice on the same article, like React StrictMode does", async () => {
    const first = mount();
    first.destroy();
    const second = mount();
    await settle();
    expect(document.querySelectorAll(".kit-toolbar").length).toBe(1);
    expect(second.isDestroyed()).toBe(false);
  });

  it("removes the html data attributes it set", async () => {
    mount();
    window.dispatchEvent(new Event("scroll"));
    await settle(60);
    expect(document.documentElement.dataset.scroll).toBeDefined();
    api!.destroy();
    api = null;
    expect(document.documentElement.dataset.scroll).toBeUndefined();
  });
});

describe("highlights", () => {
  it("takes the injected highlights (ignoring deleted ones), in reading order", async () => {
    const onChange = vi.fn();
    const a = mount({ highlights: [hl("real test"), hl("small sound"), hl("Medieval scribes", { deleted: true })], onChange });
    expect(a.highlights.map((h) => h.text)).toEqual(["small sound", "real test"]);
    await settle();
    expect(onChange).toHaveBeenCalled();
    const list = onChange.mock.calls.at(-1)![0] as Highlight[];
    expect(list.map((h) => h.text)).toEqual(["small sound", "real test"]);
    expect("_pos" in list[0]).toBe(false);
  });

  it("add, update and remove each fire onHighlightsChange with one operation", () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ onHighlightsChange, settings: { colors: ["blue", "pink"] } });
    const anchor = a.anchorFrom(a.rangeAt(...((): [number, number] => { const s = a.text().indexOf("Medieval"); return [s, s + 16]; })())!)!;
    expect(anchor.text).toBe("Medieval scribes");
    expect(anchor.section).toBe("The margin was the first interface");

    const h = a.add(anchor);
    let [list, op] = onHighlightsChange.mock.calls.at(-1)!;
    expect(op.type).toBe("add");
    expect(op.highlight).toMatchObject({ id: h.id, docId: "doc1", color: "blue", text: "Medieval scribes", deleted: false });
    expect(op.highlight.updatedAt).toBeGreaterThan(0);
    expect(list).toHaveLength(1);

    a.update(h.id, { note: "Cold monks" });
    [list, op] = onHighlightsChange.mock.calls.at(-1)!;
    expect(op).toMatchObject({ type: "update", highlight: { id: h.id, note: "Cold monks" } });

    a.remove(h.id);
    [list, op] = onHighlightsChange.mock.calls.at(-1)!;
    expect(op).toMatchObject({ type: "remove", highlight: { id: h.id, deleted: true } });
    expect(list).toHaveLength(0);
    expect(a.highlights).toHaveLength(0);
  });

  it("a toolbar colour turns the selection into a highlight; the same words again change its colour", async () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ onHighlightsChange });
    const sel = window.getSelection()!;
    const pick = (text: string) => { const s = a.text().indexOf(text); sel.removeAllRanges(); sel.addRange(a.rangeAt(s, s + text.length)!); };
    pick("printing press");
    (document.querySelector('.kit-toolbar [data-color="mint"]') as HTMLButtonElement).click();
    expect(onHighlightsChange).toHaveBeenCalledTimes(1);
    expect(onHighlightsChange.mock.calls[0][1]).toMatchObject({ type: "add", highlight: { color: "mint", text: "printing press" } });
    expect(sel.isCollapsed).toBe(true);

    pick("printing press");
    (document.querySelector('.kit-toolbar [data-color="pink"]') as HTMLButtonElement).click();
    expect(onHighlightsChange.mock.calls[1][1]).toMatchObject({ type: "update", highlight: { color: "pink" } });
    expect(a.highlights).toHaveLength(1);
  });

  it("finds a passage again by its words when the offsets have moved", () => {
    const h = hl("printing press");
    const a = mount({ highlights: [{ ...h, start: h.start + 7, end: h.end + 7 }] });
    const r = a.rangeOf(a.highlights[0])!;
    expect(r.toString()).toBe("printing press");
  });

  it("setHighlights repaints with the new list", () => {
    const reg = installHighlightAPI();
    const onChange = vi.fn();
    const a = mount({ highlights: [hl("small sound")], onChange });
    const ranges = (name: string) => (reg.get(name) as FakeHighlight | undefined)?.ranges.map((r) => r.toString()) ?? [];
    expect(ranges("kit-yellow")).toEqual(["small sound"]);
    expect(ranges("kit-blue")).toEqual([]);

    a.setHighlights([hl("small sound", { deleted: true }), hl("real test", { color: "blue", note: "Yes" })]);
    expect(ranges("kit-yellow")).toEqual([]);
    expect(ranges("kit-blue")).toEqual(["real test"]);
    expect(ranges("kit-note")).toEqual(["real test"]);
    expect(onChange.mock.calls.at(-1)![0].map((h: Highlight) => h.text)).toEqual(["real test"]);

    a.destroy();
    api = null;
    expect([...reg.keys()].filter((k) => k.startsWith("kit-"))).toEqual([]);
  });

  it("keeps a change made here on screen until the store sends it back", () => {
    const a = mount();
    const s = a.text().indexOf("photocopier");
    const h = a.add(a.anchorFrom(a.rangeAt(s, s + 11)!)!);
    a.setHighlights([]); // an older list (the save hasn't landed yet)
    expect(a.highlights.map((x) => x.id)).toEqual([h.id]);
    a.setHighlights([{ ...a.get(h.id)!, updatedAt: h.updatedAt + 5 }]); // saved
    expect(a.highlights).toHaveLength(1);
    a.setHighlights([]); // then removed on another device
    expect(a.highlights).toHaveLength(0);
  });

  it("writes Markdown in reading order under each section", () => {
    const a = mount({ highlights: [hl("real test", { section: "Coming back", note: "Fourth visit" }), hl("small sound")] });
    const md = a.markdown({ title: "The Long Way", author: "Mara", source: "Sample", goal: "Find features" });
    expect(md).toContain("# The Long Way");
    expect(md).toContain("**Reading goal:** Find features");
    expect(md.indexOf("> small sound")).toBeLessThan(md.indexOf("> real test"));
    expect(md).toContain("## Coming back\n\n> real test\n\nFourth visit");
  });

  it("setSettings changes the toolbar's colours", () => {
    const a = mount();
    a.setSettings({ colors: ["coral", "lime"] });
    const ids = [...document.querySelectorAll<HTMLElement>(".kit-toolbar [data-color]")].map((b) => b.dataset.color);
    expect(ids).toEqual(["coral", "lime"]);
    expect(a.colors()).toEqual(["coral", "lime"]);
  });
});

describe("position", () => {
  // Block i (p or h2) sits at page y = 1000 * i; a range measures at its paragraph's y.
  function layout() {
    root.querySelectorAll("p, h2").forEach((el, i) => ((el as HTMLElement).dataset.y = String(1000 * i)));
    Range.prototype.getClientRects = function (this: Range) {
      const el = (this.startContainer.nodeType === 3 ? this.startContainer.parentElement : this.startContainer) as HTMLElement;
      const y = Number(el.closest<HTMLElement>("[data-y]")?.dataset.y ?? 0);
      return [{ top: y - window.scrollY, bottom: y + 20, left: 0, right: 10, width: 10, height: 20 }] as unknown as DOMRectList;
    };
  }

  it("restores the saved offset to the right place on the page", async () => {
    layout();
    const a0 = mount();
    const o = a0.offsetOf(para(2).firstChild!, 0); // "That habit…", the 4th block: y = 3000
    a0.destroy();
    mount({ position: { offset: o, snippet: a0.text().slice(o, o + 40) } });
    await settle();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 3000 - 72);
  });

  it("finds the spot by its words when the text has shifted", async () => {
    layout();
    const a0 = mount();
    const o = a0.offsetOf(para(3).firstChild!, 0); // "The real test…", y = 5000
    const snippet = a0.text().slice(o, o + 40);
    a0.destroy();
    mount({ position: { offset: 3, snippet } });
    await settle();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 5000 - 72);
  });

  it("doesn't move when the spot is near the start", async () => {
    layout();
    mount({ position: { offset: 5, snippet: "" } });
    await settle();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("saves the line under the header as offset + snippet", () => {
    const a = mount();
    root.getBoundingClientRect = () => ({ top: -900, bottom: 3000, left: 0, right: 600, width: 600, height: 3900, x: 0, y: -900, toJSON() {} });
    const node = para(2).firstChild as Text;
    (document as unknown as { caretPositionFromPoint: unknown }).caretPositionFromPoint = () => ({ offsetNode: node, offset: 5 });
    try {
      const p = a.position();
      expect(p.offset).toBe(a.offsetOf(node, 5));
      expect(p.snippet).toBe(a.text().slice(p.offset, p.offset + 40));
      expect(p.snippet.startsWith("habit survived")).toBe(true);
    } finally {
      delete (document as unknown as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
    }
  });

  it("saves after scrolling stops, and a pending save on destroy", async () => {
    const onPosition = vi.fn(), onProgress = vi.fn();
    const a = mount({ onPosition, onProgress });
    await settle();
    window.dispatchEvent(new Event("scroll"));
    await settle(60); // a frame: progress, then the 300 ms save timer starts
    expect(onProgress).toHaveBeenCalled();
    expect(onPosition).not.toHaveBeenCalled();
    a.destroy();
    api = null;
    expect(onPosition).toHaveBeenCalledTimes(1);
    expect(onPosition.mock.calls[0][0]).toEqual(expect.objectContaining({ offset: expect.any(Number), snippet: expect.any(String), progress: expect.any(Number) }));
  });
});

describe("keys", () => {
  it("Esc calls onEscape; F calls onToggleFocus; typing in a field does neither", () => {
    const onEscape = vi.fn(), onToggleFocus = vi.fn();
    mount({ onEscape, onToggleFocus });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true }));
    const ta = document.createElement("textarea");
    document.body.append(ta);
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true }));
    expect(onEscape).toHaveBeenCalledTimes(1);
    expect(onToggleFocus).toHaveBeenCalledTimes(1);
  });

  it("a note being typed is kept when the reader closes", () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ onHighlightsChange });
    const s = a.text().indexOf("paperback");
    a.openNote(a.anchorFrom(a.rangeAt(s, s + 9)!)!);
    (document.querySelector(".kit-pop textarea") as HTMLTextAreaElement).value = "Draft thought";
    a.destroy();
    api = null;
    expect(onHighlightsChange).toHaveBeenCalledTimes(1);
    expect(onHighlightsChange.mock.calls[0][1]).toMatchObject({ type: "add", highlight: { text: "paperback", note: "Draft thought" } });
  });
});

describe("colours", () => {
  it("keeps one to five known colours", () => {
    expect(validColors(undefined)).toEqual(["yellow", "mint", "blue", "pink", "purple"]);
    expect(validColors(["green", "nope", "blue"])).toEqual(["mint", "blue"]);
    expect(toggleColor(["yellow"], "yellow")).toEqual({ error: "Keep at least one colour" });
    expect(toggleColor(["yellow", "mint", "blue", "pink", "purple"], "lime").error).toMatch(/up to 5/);
    expect(toggleColor(["yellow"], "lime")).toEqual({ colors: ["yellow", "lime"] });
  });
});

describe("highlight popover", () => {
  it("never puts a hostile colour into the page (ignored, and escaped if it ever got through)", () => {
    const evil = `"><img src=x onerror="window.__pwned=1">`;
    const a = mount({ highlights: [hl("real test", { color: evil }), hl("small sound", { color: "constructor" })] });
    for (const h of a.highlights) {
      a.openHighlight(h.id);
      const pop = document.querySelector(".kit-pop")!;
      expect(pop).not.toBeNull();
      expect(pop.querySelector("img")).toBeNull();
      expect(pop.innerHTML).not.toContain("onerror");
      expect([...pop.querySelectorAll<HTMLElement>("[data-c]")].map((b) => b.dataset.c)).toEqual(a.colors());
      a.closePopover();
    }
  });

  it("Esc inside the popover's textarea closes it and keeps the typed note", () => {
    const onHighlightsChange = vi.fn();
    const a = mount({ highlights: [hl("real test")], onHighlightsChange });
    a.openHighlight(a.highlights[0].id);
    const ta = document.querySelector(".kit-pop textarea") as HTMLTextAreaElement;
    ta.value = "Kept thought";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".kit-pop")).toBeNull();
    expect(onHighlightsChange.mock.calls.at(-1)![1]).toMatchObject({ type: "update", highlight: { note: "Kept thought" } });
  });
});
