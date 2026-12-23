import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetLimitWarnings } from "./models";
import { readUsage, resetUsageMemory, takeUsage, utcDay } from "./usage";

const who = { id: "local" };
const limits = { quick: 2, deeper: 1, web: 0 };

beforeEach(() => { resetUsageMemory(); resetLimitWarnings(); });
afterEach(() => vi.restoreAllMocks());

describe("local usage", () => {
  it("counts per UTC day and resets the next day", async () => {
    const day1 = Date.UTC(2026, 10, 10, 23, 59);
    const day2 = Date.UTC(2026, 10, 11, 0, 1);
    expect(utcDay(day1)).toBe("2026-11-10");
    expect(await takeUsage({}, who, "quick", 2, day1)).toBe(1);
    expect(await takeUsage({}, who, "quick", 2, day1)).toBe(2);
    await expect(takeUsage({}, who, "quick", 2, day1)).rejects.toMatchObject({ code: "limit", status: 429 });
    expect((await readUsage({}, who, limits, day1)).quick).toEqual({ used: 2, limit: 2 });
    expect(await takeUsage({}, who, "quick", 2, day2)).toBe(1);
    expect(await readUsage({}, who, limits, day2)).toEqual({ day: "2026-11-11", quick: { used: 1, limit: 2 }, deeper: { used: 0, limit: 1 }, web: { used: 0, limit: 0 }, voice: { used: 0, limit: 20 } });
  });

  it("reports voice usage with its own limit, failing closed on a bad VOICE_LIMIT", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await readUsage({ VOICE_LIMIT: "12" }, who, limits)).voice).toEqual({ used: 0, limit: 12 });
    expect((await readUsage({ VOICE_LIMIT: "lots" }, who, limits)).voice.limit).toBe(0);
  });

  it("keeps people apart and a zero limit means none", async () => {
    await takeUsage({}, { id: "a" }, "deeper", 1);
    expect(await takeUsage({}, { id: "b" }, "deeper", 1)).toBe(1);
    await expect(takeUsage({}, who, "web", 0)).rejects.toMatchObject({ code: "limit", message: expect.stringMatching(/web searches/) });
  });
});
