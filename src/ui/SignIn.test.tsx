// @vitest-environment jsdom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { AccessGate } from "./SignIn";
import { signOut } from "../lib/workspace";
import { byText, cleanup, click, render } from "./test-utils";

afterEach(() => {
  cleanup();
  window.dispatchEvent(new StorageEvent("storage", { key: "paperdesk:logout" }));
  vi.unstubAllGlobals();
});

it("only mounts private content after password and session verification, then unmounts on sign-out", async () => {
  vi.stubGlobal("location", { hostname: "paperdesk.example" });
  const session = () => Response.json({ expires: Date.now() + 60000 });
  const denied = () => new Response(null, { status: 401 });
  const f = vi.fn().mockResolvedValueOnce(denied()).mockResolvedValueOnce(denied())
    .mockResolvedValueOnce(session()).mockResolvedValueOnce(session()).mockResolvedValueOnce(Response.json({ expires: 0 }));
  vi.stubGlobal("fetch", f);
  const Private = vi.fn(() => <p>Saved reading</p>);
  const el = await render(<AccessGate><Private /></AccessGate>);
  expect(Private).not.toHaveBeenCalled();
  const field = el.querySelector<HTMLInputElement>('input[type="password"]')!;
  field.value = "synthetic-key".padEnd(43, "a");
  await click(byText(el, "button", "Sign in"));
  expect(el.textContent).toContain("Incorrect");
  expect(Private).not.toHaveBeenCalled();
  await click(byText(el, "button", "Sign in"));
  expect(el.textContent).toContain("Saved reading");
  await act(async () => { await signOut(); });
  expect(el.textContent).not.toContain("Saved reading");
  expect(el.querySelector<HTMLInputElement>('input[type="password"]')?.value).toBe("");
});

it("offers retry instead of rendering private content without a server check", async () => {
  vi.stubGlobal("location", { hostname: "paperdesk.example" });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(Response.json({ expires: Date.now() + 60000 })));
  const el = await render(<AccessGate>Saved reading</AccessGate>);
  expect(el.textContent).not.toContain("Saved reading");
  await click(byText(el, "button", "Try again"));
  expect(el.textContent).toContain("Saved reading");
});
