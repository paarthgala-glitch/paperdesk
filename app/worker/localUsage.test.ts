import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { drainUsage, readLocalUsage, STALE_LOCK_MS, takeLocalUsage } from "./localUsage";
import { handleRequest } from "./index";
import { takeUsage } from "./usage";
let dir: string, path: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "reader-usage-")); path = join(dir, "usage.json"); });
afterEach(async () => { vi.unstubAllGlobals(); await rm(dir, { recursive: true, force: true }); });
describe("durable local OpenAI limits", () => {
  it("serializes concurrent claims, persists across module reloads, and resets per UTC day", async () => {
    const now = Date.UTC(2026, 11, 4);
    expect(await Promise.all(Array.from({ length: 4 }, () => takeLocalUsage(path, "voice", 2, now)))).toEqual([1, 2, -1, -1]);
    vi.resetModules();
    const fresh = await import("./localUsage");
    expect((await fresh.readLocalUsage(path, now)).voice).toBe(2);
    expect(await fresh.takeLocalUsage(path, "voice", 2, now)).toBe(-1);
    expect(await takeLocalUsage(path, "voice", 2, now + 86400000)).toBe(1);
  });
  it("fails closed for corrupt files and an existing process lock", async () => {
    await writeFile(path, '{"day":"2026-12-04"}');
    await expect(takeLocalUsage(path, "quick", 2)).rejects.toMatchObject({ code: "server" });
    await expect(readLocalUsage(path)).rejects.toMatchObject({ code: "server" });
    await rm(path); await writeFile(path + ".lock", "");
    await expect(takeLocalUsage(path, "quick", 2)).rejects.toMatchObject({ code: "server" });
  });
  it("names the lock file when a fresh lock blocks a claim, and leaves it alone", async () => {
    await writeFile(path + ".lock", "");
    const err = await takeLocalUsage(path, "quick", 2).catch((e) => e);
    expect(err).toMatchObject({ code: "server" });
    expect(err.message).toContain("usage.json.lock");
    expect(err.message).not.toContain(dir);
    await expect(stat(path + ".lock")).resolves.toBeTruthy();
  });

  it("reclaims a lock left by a crashed server after 30 seconds", async () => {
    expect(STALE_LOCK_MS).toBe(30_000);
    await writeFile(path + ".lock", "");
    const old = new Date(Date.now() - 60_000);
    await utimes(path + ".lock", old, old);
    expect(await takeLocalUsage(path, "quick", 2)).toBe(1);
    await expect(stat(path + ".lock")).rejects.toMatchObject({ code: "ENOENT" });
    expect(JSON.parse(await readFile(path, "utf8")).counts.quick).toBe(1);
    // A lock that is only 10 seconds old is still respected.
    await writeFile(path + ".lock", "");
    const recent = new Date(Date.now() - 10_000);
    await utimes(path + ".lock", recent, recent);
    await expect(takeLocalUsage(path, "quick", 2)).rejects.toMatchObject({ code: "server" });
  });

  it("treats a kind missing from an older file as 0, but still fails closed on bad values", async () => {
    const day = "2026-12-04", now = Date.UTC(2026, 11, 4);
    await writeFile(path, JSON.stringify({ day, counts: { quick: 3, deeper: 1, web: 0 } }));
    expect(await readLocalUsage(path, now)).toEqual({ quick: 3, deeper: 1, web: 0, voice: 0 });
    expect(await takeLocalUsage(path, "voice", 2, now)).toBe(1);
    expect(JSON.parse(await readFile(path, "utf8")).counts).toEqual({ quick: 3, deeper: 1, web: 0, voice: 1 });
    await writeFile(path, JSON.stringify({ day, counts: {} }));
    expect((await readLocalUsage(path, now)).quick).toBe(0);
    for (const counts of [{ quick: 1, voice: -1 }, { quick: "2", deeper: 0 }, { quick: null }, { quick: 1.5 }, { quick: 1e300 }, [], "text", null]) {
      await writeFile(path, JSON.stringify({ day, counts }));
      await expect(readLocalUsage(path, now)).rejects.toMatchObject({ code: "server" });
      await expect(takeLocalUsage(path, "quick", 5, now)).rejects.toMatchObject({ code: "server" });
    }
  });

  it("waits for a claim in progress before a shutdown", async () => {
    const claim = takeLocalUsage(path, "quick", 5);
    await drainUsage(5000);
    expect(JSON.parse(await readFile(path, "utf8")).counts.quick).toBe(1);
    await claim;
    await expect(drainUsage(50)).resolves.toBeUndefined();
  });

  it("uses OpenAI transcription without a database or device key, counting before payment", async () => {
    const f = vi.fn(async (_url: string) => {
      expect((await readLocalUsage(path)).voice).toBe(1);
      return Response.json({ text: "My personal note" });
    }); vi.stubGlobal("fetch", f);
    const env = { LOCAL_ONLY: "true", REQUIRE_AUTH: "true", READER_USAGE_FILE: path, OPENAI_API_KEY: "synthetic", VOICE_LIMIT: "1" };
    const request = () => new Request("http://localhost:5173/api/transcribe", { method: "POST", headers: { "content-type": "audio/webm", origin: "http://localhost:5173" }, body: "synthetic audio" });
    const res = await handleRequest(request(), env);
    expect(res.status).toBe(200); expect((await res.json()).text).toBe("My personal note");
    expect((await handleRequest(request(), env)).status).toBe(429);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe("https://api.openai.com/v1/audio/transcriptions");
  });
  it("uses the same durable file for text AI and exposes no key in usage reports", async () => {
    const env = { LOCAL_ONLY: "true", READER_USAGE_FILE: path, OPENAI_API_KEY: "synthetic-secret" };
    await takeUsage(env, { id: "personal" }, "quick", 1);
    await expect(takeUsage(env, { id: "personal" }, "quick", 1)).rejects.toMatchObject({ code: "limit" });
    const res = await handleRequest(new Request("http://localhost:5173/api/ai/usage"), env);
    expect(res.status).toBe(200);
    const data = await res.json(); expect(data.quick.used).toBe(1);
    expect(JSON.stringify(data)).not.toContain("synthetic-secret");
  });
});
