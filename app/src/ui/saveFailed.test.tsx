// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("./download", () => ({ downloadBlob: vi.fn(), stamp: () => "2026-01-01" }));
import { SaveFailed } from "./SaveFailed";
import { downloadBlob } from "./download";
import { byText, cleanup, click, render } from "./test-utils";

const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Unsaved thoughts" }] }] };
const editor = { current: { flush: vi.fn(async () => {}), current: () => ({ doc, text: "Unsaved thoughts", title: "Unsaved thoughts", empty: false }) } } as never;
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("save failed actions", () => {
  it("copies the note text, downloads it as .md and can try saving again", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const el = await render(<SaveFailed editor={editor} />);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain("couldn’t be saved");
    await click(byText(el, "button", "Copy note text"));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("Unsaved thoughts"));
    await click(byText(el, "button", "Download .md"));
    expect(downloadBlob).toHaveBeenCalledWith(expect.any(Blob), expect.stringMatching(/\.md$/));
    await click(byText(el, "button", "Try saving again"));
    expect((editor as { current: { flush: () => void } }).current.flush).toHaveBeenCalled();
  });
});
