// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
vi.mock("./Recovery", () => ({ Recovery: () => { throw new Error("recovery is broken"); } }));
import { App } from "../App";
import * as deps from "./deps";
import { byText, cleanup, click, flush, render } from "./test-utils";

afterEach(() => { cleanup(); location.hash = ""; vi.restoreAllMocks(); });
async function go(hash: string) {
  await act(async () => { location.hash = hash; window.dispatchEvent(new HashChangeEvent("hashchange")); });
  await flush();
}

describe("App error boundaries", () => {
  it("loads the reading screen afresh on Try again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const Good = deps.readerScreen.get();
    let failed = true;
    vi.spyOn(deps.readerScreen, "get").mockImplementation(() => { if (failed) throw new Error("Failed to fetch dynamically imported module"); return Good; });
    const reset = vi.spyOn(deps.readerScreen, "reset").mockImplementation(() => {});
    const el = await render(<App />);
    await go("#/read/a1");
    expect(el.textContent).toContain("couldn't be loaded");
    failed = false;
    reset.mockClear();
    await click(byText(el, "button", "Try again"));
    expect(reset).toHaveBeenCalled();
    expect(el.textContent).toContain("Reading a1");
  });

  it("keeps the navigation when one screen fails, and recovers when you go elsewhere", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const el = await render(<App />);
    await go("#/recovery");
    expect(el.textContent).toContain("couldn't open this view");
    expect(el.querySelector("nav.nav")).not.toBeNull();
    await go("#/settings");
    expect(el.textContent).not.toContain("couldn't open this view");
    expect(el.querySelector("h1")?.textContent).toBe("Settings");
  });
});
