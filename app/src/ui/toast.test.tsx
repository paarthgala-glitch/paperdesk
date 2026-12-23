// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import "./test-utils"; // sets up the act environment

const roots: { root: Root; el: HTMLElement }[] = [];
// Not test-utils' render(): its flush waits on real timers, and these tests use fake ones.
async function render(ui: ReactNode) {
  const el = document.createElement("div");
  document.body.append(el);
  const root = createRoot(el);
  roots.push({ root, el });
  await act(async () => { root.render(ui); });
  return el;
}
const cleanup = () => { for (const { root, el } of roots.splice(0)) { act(() => root.unmount()); el.remove(); } };

let mod: typeof import("./toast");
beforeEach(async () => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }); vi.resetModules(); mod = await import("./toast"); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("toasts", () => {
  it("keeps the last message sent before the Toaster mounted, until it runs out", async () => {
    mod.toast("early one"); mod.toast("the last one");
    const el = await render(<mod.Toaster />);
    expect(el.querySelector(".toast.is-on")?.textContent).toBe("the last one");
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(el.querySelector(".toast.is-on")).toBeNull();
  });

  it("drops a message that already ran out before the Toaster mounted", async () => {
    mod.toast("stale");
    vi.advanceTimersByTime(3000);
    const el = await render(<mod.Toaster />);
    expect(el.querySelector(".toast.is-on")).toBeNull();
  });

  it("announces warnings as alerts and keeps them about 8 seconds", async () => {
    const el = await render(<mod.Toaster />);
    await act(async () => { mod.toast("Plain"); });
    expect(el.querySelector('[role="status"]')?.textContent).toBe("Plain");
    await act(async () => { mod.toast("Careful", true); });
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("Careful");
    await act(async () => { vi.advanceTimersByTime(7000); });
    expect(el.querySelector('[role="alert"]')?.textContent).toBe("Careful");
    await act(async () => { vi.advanceTimersByTime(1500); });
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });
});
