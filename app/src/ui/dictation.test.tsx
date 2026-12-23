// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { Dictation } from "./Dictation";
import { cleanup, click, flush, render } from "./test-utils";
import * as voice from "../lib/dictation";
import * as toasts from "./toast";
import type { DictationDraft } from "../lib/db";
vi.mock("../lib/dictation", () => ({ startRecording: vi.fn(), transcribeDraft: vi.fn(), saveAudioFile: vi.fn(), voiceProblem: (e: Error) => e.message }));
const draft: DictationDraft = { id: "voice-test", noteId: "target", createdAt: 1, audio: new Blob(["synthetic audio"]), text: "", error: "" };
afterEach(() => { cleanup(); vi.resetAllMocks(); });
describe("voice dictation controls", () => {
  it("records only after a click, stops, and inserts the saved transcript", async () => {
    let callbacks!: Parameters<typeof voice.startRecording>[1]; const stop = vi.fn(() => callbacks.onStopped(draft));
    vi.mocked(voice.startRecording).mockImplementation(async (_id, c) => { callbacks = c; return { stop }; });
    vi.mocked(voice.transcribeDraft).mockResolvedValue({ ...draft, text: "My spoken note" });
    const insert = vi.fn(async () => {}); const el = await render(<Dictation noteId="target" onInsert={insert} />);
    expect(voice.startRecording).not.toHaveBeenCalled();
    await click([...el.querySelectorAll("button")].find((b) => b.textContent === "Dictate")!);
    expect(el.textContent).toContain("Listening");
    await click([...el.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Stop and transcribe"))!); await flush();
    expect(stop).toHaveBeenCalledOnce(); expect(voice.transcribeDraft).toHaveBeenCalledWith("voice-test"); expect(insert).toHaveBeenCalledWith("My spoken note");
  });
  it("stops on navigation and leaves the draft for recovery instead of inserting into another note", async () => {
    let callbacks!: Parameters<typeof voice.startRecording>[1]; const stop = vi.fn(() => callbacks.onStopped(draft));
    vi.mocked(voice.startRecording).mockImplementation(async (_id, c) => { callbacks = c; return { stop }; });
    const insert = vi.fn(async () => {}); const el = await render(<Dictation noteId="target" onInsert={insert} />);
    const say = vi.spyOn(toasts, "toast");
    await click(el.querySelector("button")!); cleanup(); await flush();
    expect(say).toHaveBeenCalledWith(expect.stringContaining("saved in Recovery"));
    expect(stop).toHaveBeenCalledOnce(); expect(voice.transcribeDraft).not.toHaveBeenCalled(); expect(insert).not.toHaveBeenCalled();
  });
  it("explains microphone refusal and offers audio upload", async () => {
    vi.mocked(voice.startRecording).mockRejectedValue(new Error("Microphone access denied"));
    const el = await render(<Dictation noteId="target" onInsert={async () => {}} />); await click(el.querySelector("button")!);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain("Microphone access denied"); expect(el.textContent).toContain("Upload audio");
  });
});
