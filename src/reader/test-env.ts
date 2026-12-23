// jsdom stubs for the reader's tests (layout APIs jsdom doesn't have). Not a test file itself.
import { vi } from "vitest";

export function stubMatchMedia(matches: (query: string) => boolean = () => false) {
  window.matchMedia = ((query: string) => ({
    matches: matches(query),
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() { return false; },
  })) as unknown as typeof window.matchMedia;
}

const box = (top = 0, height = 0) => ({ top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON() {} }) as DOMRect;

/** Ranges measure as empty boxes unless a test says otherwise; scrolling does nothing. */
export function installDomStubs() {
  stubMatchMedia();
  Range.prototype.getBoundingClientRect = function () { return box(); };
  Range.prototype.getClientRects = function () { return [] as unknown as DOMRectList; };
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo;
  Element.prototype.scrollIntoView = vi.fn();
}

/** A fake CSS Custom Highlight API, so paint() runs: CSS.highlights is a Map of name → { ranges }. */
export class FakeHighlight {
  ranges: Range[];
  priority = 0;
  constructor(...ranges: Range[]) { this.ranges = ranges; }
}
export function installHighlightAPI() {
  const g = globalThis as unknown as { CSS?: Record<string, unknown>; Highlight?: unknown };
  if (!g.CSS) g.CSS = {};
  const registry = new Map<string, FakeHighlight>();
  g.CSS.highlights = registry;
  g.Highlight = FakeHighlight;
  return registry;
}
export function removeHighlightAPI() {
  const g = globalThis as unknown as { CSS?: Record<string, unknown>; Highlight?: unknown };
  if (g.CSS) delete g.CSS.highlights;
  delete g.Highlight;
}

/** Lets promises (document.fonts.ready) and a frame or two run. */
export const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
