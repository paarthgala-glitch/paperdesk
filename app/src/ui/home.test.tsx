// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
vi.mock("./deps", async () => (await import("./test-utils")).makeDeps());
import * as deps from "./deps";
import { Home } from "./Home";
import { cleanup, click, makeDoc, makeNote, render, submit, type } from "./test-utils";

beforeEach(() => {
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("saves a private note with editable paragraphs and a title", async () => {
  const el = await render(<Home />);
  await click(el.querySelector(".compose-trigger"));
  expect(el.querySelector(".compose-bottom .primary:disabled")).toBeTruthy();
  await type(el.querySelector("textarea"), "Reading list\n\nNext week");
  await submit(el.querySelector(".compose-dialog form"));
  expect(deps.saveNote).toHaveBeenCalledWith(expect.objectContaining({
    title: "Reading list", text: "Reading list\n\nNext week",
    doc: { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Reading list" }] },
      { type: "paragraph" },
      { type: "paragraph", content: [{ type: "text", text: "Next week" }] },
    ] },
  }));
  expect(el.querySelector(".compose-dialog")).toBeNull();
});

it("previews a sample without writing, then saves it on bookmark", async () => {
  const el = await render(<Home />);
  await click(el.querySelector(".feed-open"));
  expect(el.querySelector("#preview-title")?.textContent).toBeTruthy();
  expect(deps.saveDoc).not.toHaveBeenCalled();
  await click(el.querySelector('[aria-label="Close preview"]'));
  await click(el.querySelector(".feed-mark"));
  expect(deps.saveDoc).toHaveBeenCalledTimes(1);
  expect(deps.saveDoc).toHaveBeenCalledWith(expect.objectContaining({sourceKey: expect.stringMatching(/^edition:/)}));
});

it("shows saved items and standalone notes, and remembers likes across visits", async () => {
  vi.mocked(deps.listDocs).mockResolvedValue([makeDoc({ addedAt: 3 })]);
  vi.mocked(deps.listNotes).mockResolvedValue([makeNote(), makeNote({ id: "attached", docId: "d1" })]);
  let el = await render(<Home />);
  expect(el.querySelectorAll(".feed-post")).toHaveLength(2);
  await click(el.querySelector('[aria-label="Like"]'));
  cleanup();
  el = await render(<Home />);
  const mode = el.querySelector("select")!;
  await act(async () => { mode.value = "Liked"; mode.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(el.querySelectorAll(".feed-post")).toHaveLength(1);
  expect(el.querySelector(".feed-open")?.textContent).toContain("A title");
  await click(el.querySelector('[aria-label="Like"]'));
  expect(el.querySelector(".feed-post")).toBeNull();
});
