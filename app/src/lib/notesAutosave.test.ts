import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAutosave, type SaveStatus } from "./notesAutosave";

describe("createAutosave", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("saves once, 800 ms after typing stops, with the newest content", async () => {
    const save = vi.fn(async (_v: string) => {});
    const seen: SaveStatus[] = [];
    const a = createAutosave<string>({ save, onStatus: (s) => seen.push(s) });
    a.change("a");
    await vi.advanceTimersByTimeAsync(500);
    a.change("ab");
    await vi.advanceTimersByTimeAsync(799);
    expect(save).not.toHaveBeenCalled();
    expect(a.busy()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("ab");
    expect(a.busy()).toBe(false);
    expect(seen).toEqual(["pending", "pending", "saving", "saved"]);
  });

  it("flush saves straight away and does nothing when there is nothing new", async () => {
    const save = vi.fn(async (_v: string) => {});
    const a = createAutosave<string>({ save });
    await a.flush();
    expect(save).not.toHaveBeenCalled();
    a.change("x");
    await a.flush();
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    await a.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("keeps saves in order when one is slow", async () => {
    const order: string[] = [];
    let release!: () => void;
    const save = vi.fn((v: string) => (v === "first" ? new Promise<void>((r) => { release = () => { order.push(v); r(); }; }) : Promise.resolve().then(() => { order.push(v); })));
    const a = createAutosave<string>({ save });
    a.change("first");
    const one = a.flush();
    a.change("second");
    const two = a.flush();
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual([]);
    release();
    await Promise.all([one, two]);
    expect(order).toEqual(["first", "second"]);
  });

  it("keeps the draft and tries again after a failed save", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    const save = vi.fn(async (_v: string) => { if (fail) throw new Error("disk"); });
    const seen: SaveStatus[] = [];
    const a = createAutosave<string>({ save, onStatus: (s) => seen.push(s) });
    a.change("draft");
    await a.flush();
    expect(seen.at(-1)).toBe("error");
    expect(a.busy()).toBe(true);
    fail = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith("draft");
    expect(seen.at(-1)).toBe("saved");
    expect(a.busy()).toBe(false);
  });

  it("ends in a terminal failed status when the retries run out, and a manual flush can still try again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    const save = vi.fn(async (_v: string) => { if (fail) throw new Error("disk"); });
    const seen: SaveStatus[] = [];
    const a = createAutosave<string>({ save, onStatus: (s) => seen.push(s) });
    a.change("draft");
    await a.flush();
    await vi.advanceTimersByTimeAsync(5000 * 6);
    expect(save).toHaveBeenCalledTimes(7); // the first try and six retries
    expect(seen.at(-1)).toBe("failed");
    expect(seen.filter((s) => s === "failed")).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(save).toHaveBeenCalledTimes(7); // no more timers
    expect(a.busy()).toBe(true); // the draft is still held
    fail = false;
    await a.flush();
    expect(save).toHaveBeenLastCalledWith("draft");
    expect(seen.at(-1)).toBe("saved");
    expect(a.busy()).toBe(false);
  });

  it("never retries an older failed draft after a newer save was queued", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let rejectFirst!: (error: Error) => void;
    const save = vi.fn((v: string) => v === "old"
      ? new Promise<void>((_, reject) => { rejectFirst = reject; })
      : Promise.resolve());
    const a = createAutosave<string>({ save });
    a.change("old");
    const first = a.flush();
    await vi.advanceTimersByTimeAsync(0);
    a.change("new");
    const second = a.flush();
    rejectFirst(new Error("disk"));
    await Promise.all([first, second]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save.mock.calls.map(([v]) => v)).toEqual(["old", "new"]);
    expect(a.busy()).toBe(false);
  });

  it("does not start retry timers if an in-flight save fails after disposal", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let rejectSave!: (error: Error) => void;
    const save = vi.fn(() => new Promise<void>((_, reject) => { rejectSave = reject; }));
    const a = createAutosave<string>({ save });
    a.change("draft");
    const pending = a.flush();
    await vi.advanceTimersByTimeAsync(0);
    a.dispose();
    rejectSave(new Error("disk"));
    await pending;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("dispose stops a waiting save (the caller flushes first)", async () => {
    const save = vi.fn(async (_v: string) => {});
    const a = createAutosave<string>({ save });
    a.change("x");
    a.dispose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).not.toHaveBeenCalled();
    await a.flush();
    expect(save).toHaveBeenCalledWith("x");
  });
  it("unsaved() holds the content until it is stored, and again after a failed save", async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error("disk")).mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const a = createAutosave<string>({ save, delay: 10 });
    expect(a.unsaved()).toBeUndefined();
    a.change("one");
    expect(a.unsaved()).toBe("one");
    await a.flush();
    expect(a.unsaved()).toBe("one"); // the save failed, so it is still held
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(a.unsaved()).toBeUndefined();
    a.dispose();
  });
});
