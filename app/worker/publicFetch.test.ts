import { afterEach, describe, expect, it, vi } from "vitest";
import { lookup } from "node:dns/promises";
import type { LookupAddress, LookupOptions } from "node:dns";
import { fetch as undiciFetch } from "undici";
import { publicFetch, publicLookup } from "./publicFetch";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
// Pass-through spy: lets a test assert which fetch implementation publicFetch really uses.
vi.mock("undici", async (importOriginal) => {
  const actual = await importOriginal<typeof import("undici")>();
  return { ...actual, fetch: vi.fn(actual.fetch) };
});
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); });

const resolve = (options: LookupOptions = {}) => new Promise<{ address: string | LookupAddress[]; family?: number }>((ok, fail) => {
  publicLookup("article.example", options, (error, address, family) => error ? fail(error) : ok({ address, family }));
});

describe("public socket DNS lookup", () => {
  it.each([
    [{ address: "127.0.0.1", family: 4 }],
    [{ address: "10.1.2.3", family: 4 }],
    [{ address: "169.254.169.254", family: 4 }],
    [{ address: "::ffff:127.0.0.1", family: 6 }],
    [{ address: "fd00::1", family: 6 }],
    [{ address: "93.184.216.34", family: 4 }, { address: "192.168.1.1", family: 4 }],
    [],
  ])("rejects non-public or mixed DNS answers: %j", async (...addresses) => {
    vi.mocked(lookup).mockResolvedValue(addresses as never);
    await expect(resolve({ all: true })).rejects.toMatchObject({ code: "not-public" });
  });

  it("returns only validated addresses directly to the connector in both lookup modes", async () => {
    const addresses = [{ address: "93.184.216.34", family: 4 }, { address: "2606:4700:4700::1111", family: 6 }];
    vi.mocked(lookup).mockResolvedValue(addresses as never);
    expect(await resolve()).toEqual({ address: addresses[0].address, family: 4 });
    expect(await resolve({ all: true })).toEqual({ address: addresses });
    expect(await resolve({ family: 6 })).toEqual({ address: addresses[1].address, family: 6 });
    expect(lookup).toHaveBeenCalledTimes(3);
  });

  it("does not cache DNS validation across new connections", async () => {
    vi.mocked(lookup).mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }] as never)
      .mockResolvedValueOnce([{ address: "127.0.0.1", family: 4 }] as never);
    await resolve();
    await expect(resolve()).rejects.toMatchObject({ code: "not-public" });
  });

  it("propagates DNS errors and handles an unavailable address family", async () => {
    vi.mocked(lookup).mockRejectedValueOnce(Object.assign(new Error("missing"), { code: "ENOTFOUND" }));
    await expect(resolve()).rejects.toMatchObject({ code: "ENOTFOUND" });
    vi.mocked(lookup).mockResolvedValueOnce([{ address: "93.184.216.34", family: 4 }] as never);
    await expect(resolve({ family: 6 })).rejects.toMatchObject({ code: "ENOTFOUND" });
  });

  it("refuses a private DNS answer through the real fetch connector before opening a socket", async () => {
    vi.mocked(lookup).mockResolvedValue([{ address: "127.0.0.1", family: 4 }] as never);
    await expect(publicFetch("http://article.example/", { signal: AbortSignal.timeout(1000) })).rejects.toMatchObject({ code: "not-public" });
    expect(lookup).toHaveBeenCalled();
  });

  // Regression: on Node 24 the built-in fetch is undici 7 and cannot run the installed undici 8 Agent
  // ("invalid onRequestStart method"), so every request failed as "network" in the container.
  it("sends requests with the fetch from the installed undici, the one that matches our Agent", async () => {
    vi.mocked(lookup).mockResolvedValue([{ address: "127.0.0.1", family: 4 }] as never);
    await expect(publicFetch("http://article.example/", {})).rejects.toMatchObject({ code: "not-public" });
    expect(undiciFetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(undiciFetch).mock.calls[0][1]).toMatchObject({ redirect: "manual", dispatcher: expect.anything() });
  });

  it("accepts duplicated public DNS answers (Docker/Railway resolvers return the same address twice)", async () => {
    const dup = [{ address: "103.102.166.224", family: 4 }, { address: "103.102.166.224", family: 4 }];
    vi.mocked(lookup).mockResolvedValue(dup as never);
    expect(await resolve({ all: true })).toEqual({ address: dup });
    expect(await resolve()).toEqual({ address: "103.102.166.224", family: 4 });
  });
});
