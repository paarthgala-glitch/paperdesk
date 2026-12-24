// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useRef, useState } from "react";
import { ChatInput, useChatOptions } from "./ChatInput";
import { Dictation } from "./Dictation";
import { cleanup, click, flush, render } from "./test-utils";
import * as voice from "../lib/dictation";
import * as toasts from "./toast";
import type { DictationDraft } from "../lib/db";
vi.mock("../lib/dictation", () => ({ startRecording: vi.fn(), transcribeDraft: vi.fn(), saveAudioFile: vi.fn(), voiceProblem: (e: Error) => e.message }));
const draft: DictationDraft = { id: "voice-test", noteId: "target", createdAt: 1, audio: new Blob(["synthetic audio"]), text: "", error: "" };
beforeEach(() => { vi.stubGlobal("fetch", vi.fn(async () => Response.json({ available: true }))); });
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); });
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

it("lets you review a spoken addition alongside typed text before asking", async () => {
  const submit = vi.fn();
  function Chat() {
    const [text, setText] = useState("Explain");
    const [options, onOptions] = useChatOptions();
    const input = useRef<HTMLTextAreaElement>(null);
    return <form onSubmit={e => { e.preventDefault(); submit(text); }}>
      <ChatInput draft={text} onDraft={setText} options={options} onOptions={onOptions}
        input={input} placeholder="Ask" busy={false} stop={() => {}} />
    </form>;
  }
  vi.mocked(voice.startRecording).mockImplementation(async (_id, c) => ({ stop: () => c.onStopped(draft) }));
  let complete!: (result: DictationDraft) => void;
  vi.mocked(voice.transcribeDraft).mockReturnValue(new Promise(resolve => { complete = resolve; }));
  const el = await render(<Chat />);
  await click(el.querySelector('[aria-label="Dictate question"]'));
  const card = el.querySelector(".voice-card")!;
  expect(el.querySelectorAll(".voice-card")).toHaveLength(1);
  expect(el.querySelector(".chat-shell")?.hasAttribute("hidden")).toBe(true);
  expect(card.querySelector("canvas")).toBeTruthy();
  await click(el.querySelector('[title="Stop and transcribe"]'));
  expect(card.textContent).toContain("Transcribing");
  expect(el.querySelector(".voice-card")).toBe(card);
  await act(async () => complete({ ...draft, text: "this idea" }));
  expect(el.querySelectorAll(".voice-card")).toHaveLength(1);
  expect(el.querySelector(".voice-card")).toBe(card);
  expect(submit).not.toHaveBeenCalled();
  expect(el.querySelector("textarea")!.value).toBe("Explain this idea");
  expect(el.querySelector(".voice-words")?.textContent).toContain("this idea");
});

it("explains a missing key before requesting mic access and lets the user save audio locally", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ available: false })));
  vi.mocked(voice.startRecording).mockImplementation(async (_, c) => ({ stop: () => c.onStopped(draft) }));
  const el = await render(<Dictation noteId="target" onInsert={async () => {}} />);
  await click(el.querySelector('[title="Dictate"]'));
  expect(voice.startRecording).not.toHaveBeenCalled();
  expect(el.querySelector('[role="alert"]')?.textContent).toContain("OPENAI_API_KEY in .env.local");
  expect(el.querySelector(".voice-setup a")?.getAttribute("href")).toBe("#/recovery");
  await click(el.querySelector(".voice-setup button"));
  expect(voice.startRecording).toHaveBeenCalledOnce();
  await click(el.querySelector('[title="Stop and save"]'));
  expect(voice.transcribeDraft).not.toHaveBeenCalled();
  expect(el.querySelector('[title="Dictate"]')).toBeTruthy();
});

it("allows canceling the mic permission wait and ignores late results", async () => {
  let finish!: (c: {stop(): void}) => void;
  const stop = vi.fn();
  vi.mocked(voice.startRecording).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const el = await render(<Dictation noteId="target" onInsert={async () => {}} />);
  await click(el.querySelector('[title="Dictate"]'));
  expect(el.textContent).toContain("Allow microphone access");
  await click(el.querySelector('[aria-label="Cancel microphone"]'));
  expect(vi.mocked(voice.startRecording).mock.calls[0][1].signal?.aborted).toBe(true);
  await act(async () => finish({ stop }));
  expect(stop).toHaveBeenCalledOnce();
  expect(el.querySelector('[title="Dictate"]')).toBeTruthy();
});
