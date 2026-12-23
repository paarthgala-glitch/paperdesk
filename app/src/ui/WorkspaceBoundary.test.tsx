// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Suspense } from "react";
import { act } from "react";
import { retryableLazy, WorkspaceBoundary } from "./WorkspaceBoundary";
import { cleanup, click, flush, render, byText } from "./test-utils";
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
describe("workspace recovery boundary", () => {
  it("offers non-destructive recovery after a view fails and can retry it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    function View() { if (fail) throw new Error("storage problem"); return <h1>Library restored</h1>; }
    const el = await render(<WorkspaceBoundary><View /></WorkspaceBoundary>);
    expect(el.textContent).toContain("Your stored library has not been cleared");
    expect(el.textContent).toContain("Download recovery backup");
    fail = false; await click(byText(el, "button", "Try again")); expect(el.textContent).toContain("Library restored");
  });
});

describe("workspace boundary navigation and chunk errors", () => {
  it("resets on hashchange and offers Go to library and Reload", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    function View() { if (fail) throw new Error("storage problem"); return <h1>Fresh page</h1>; }
    const el = await render(<WorkspaceBoundary><View /></WorkspaceBoundary>);
    expect(el.querySelector('a[href="#/inbox"]')?.textContent).toBe("Go to library");
    expect(byText(el, "button", "Reload")).not.toBeNull();
    fail = false;
    await act(async () => { window.dispatchEvent(new HashChangeEvent("hashchange")); });
    await flush();
    expect(el.textContent).toContain("Fresh page");
    expect(el.textContent).not.toContain("couldn't open");
  });

  it("re-creates a lazy screen on Try again, so a failed chunk can load", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const load = vi.fn()
      .mockRejectedValueOnce(new Error("Failed to fetch dynamically imported module: /assets/notes.js"))
      .mockResolvedValue({ default: () => <h1>Notes loaded</h1> });
    const screen = retryableLazy(load);
    function Route() { const S = screen.get(); return <Suspense fallback="Loading"><S /></Suspense>; }
    const el = await render(<WorkspaceBoundary onReset={screen.reset}><Route /></WorkspaceBoundary>);
    expect(el.textContent).toContain("couldn't open");
    expect(el.textContent).toContain("couldn't be loaded");
    await click(byText(el, "button", "Try again"));
    await flush();
    expect(el.textContent).toContain("Notes loaded");
    expect(load).toHaveBeenCalledTimes(2);
  });
});
