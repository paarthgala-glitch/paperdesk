// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { notifyLocalWrite } from "./db";
import { setAutoSync, startAutoSync } from "./autoSync";
import { synchronize } from "./syncEngine";

vi.mock("./syncEngine", () => ({ synchronize: vi.fn(async () => ({ conflicts: 0, skipped: 0 })) }));
afterEach(() => { setAutoSync(false); vi.useRealTimers(); localStorage.clear(); });

it("waits for opt-in, coalesces writes, retries on reconnect, polls while open and stops on request", async () => {
  vi.useFakeTimers();
  startAutoSync();
  notifyLocalWrite();
  await vi.advanceTimersByTimeAsync(30000);
  expect(synchronize).not.toHaveBeenCalled();
  setAutoSync(true);
  await vi.advanceTimersByTimeAsync(10);
  expect(synchronize).toHaveBeenCalledTimes(1);
  notifyLocalWrite();
  notifyLocalWrite();
  vi.mocked(synchronize).mockRejectedValueOnce(new TypeError("offline"));
  await vi.advanceTimersByTimeAsync(1000);
  expect(synchronize).toHaveBeenCalledTimes(2);
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(10);
  expect(synchronize).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(20000);
  expect(synchronize).toHaveBeenCalledTimes(4);
  setAutoSync(false);
  notifyLocalWrite();
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(60000);
  expect(synchronize).toHaveBeenCalledTimes(4);
});
