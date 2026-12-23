// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch, consumeSetupLink } from "./workspace";
beforeEach(() => { localStorage.clear(); history.replaceState(null, "", "/"); });
afterEach(() => vi.unstubAllGlobals());
describe("local-only workspace", () => {
  it("discards retired device keys and scrubs setup links without connecting anywhere", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    localStorage.setItem("reader:device-key", "retired-private-key");
    history.replaceState(null, "", "/#/connect?key=retired-private-key");
    await consumeSetupLink();
    expect(localStorage.getItem("reader:device-key")).toBeNull();
    expect(location.hash).toBe("#/settings?section=devices");
    expect(f).not.toHaveBeenCalled();
  });
  it("never sends an old database key to local APIs", async () => {
    localStorage.setItem("reader:device-key", "retired-private-key");
    const f = vi.fn(async () => new Response("{}")); vi.stubGlobal("fetch", f);
    await apiFetch("/api/transcribe", { method: "POST", body: "sample" });
    const init = (f.mock.calls[0] as any)[1];
    expect(init.credentials).toBe("omit");
    expect(new Headers(init.headers).get("authorization")).toBeNull();
  });
});

describe("hosted private API setup", () => {
  const KEY = "synthetic-hosted-api-key-".padEnd(43, "x");
  function hosted(hash = "") {
    vi.stubGlobal("location", { origin: "https://reader.example.com", hostname: "reader.example.com", pathname: "/", search: "", hash });
  }
  it("validates API access before remembering a key, without contacting library sync", async () => {
    hosted();
    const { connectApi, getApiKey } = await import("./workspace");
    const f = vi.fn(async () => Response.json({ available: true })); vi.stubGlobal("fetch", f);
    await connectApi(`https://reader.example.com/#/connect?key=${KEY}`);
    expect(getApiKey()).toBe(KEY);
    const call = (f.mock.calls[0] as any); expect(call[0]).toBe("/api/access");
    expect(new Headers(call[1].headers).get("authorization")).toBe(`Bearer ${KEY}`);
    expect(localStorage.getItem("reader:device-key")).toBeNull();
  });
  it("scrubs the hosted link before contacting the backend and sends its key only in the header", async () => {
    hosted(`#/connect?key=${KEY}`);
    const replace = vi.spyOn(history, "replaceState");
    const f = vi.fn(async (_url: string, init: RequestInit) => {
      expect(replace).toHaveBeenCalledWith(null, "", "/#/settings?section=devices");
      expect(new Headers(init.headers).get("authorization")).toBe(`Bearer ${KEY}`);
      return Response.json({ available: true });
    }); vi.stubGlobal("fetch", f);
    try { await consumeSetupLink(); expect(localStorage.getItem("reader:api-key")).toBe(KEY); }
    finally { replace.mockRestore(); }
  });
  it("keeps an existing key if replacement is refused", async () => {
    hosted(); const { connectApi, getApiKey } = await import("./workspace");
    localStorage.setItem("reader:api-key", KEY);
    vi.stubGlobal("fetch", async () => Response.json({ error: "Invalid private link" }, { status: 401 }));
    await expect(connectApi("wrong-key".padEnd(43, "x"))).rejects.toThrow("Invalid private link");
    expect(getApiKey()).toBe(KEY);
  });
  it("rejects a setup link belonging to another deployment", async () => {
    hosted(); const { connectApi } = await import("./workspace");
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    await expect(connectApi(`https://other.example/#/connect?key=${KEY}`)).rejects.toThrow(/own Paperdesk address/);
    expect(f).not.toHaveBeenCalled();
  });
});
