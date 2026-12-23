import { describe, expect, it, vi, afterEach } from "vitest";
import { handleRequest } from "./index";
afterEach(() => vi.unstubAllGlobals());
describe("local API access without sign-in", () => {
  const env = { LOCAL_ONLY: "true", REQUIRE_AUTH: "true" };
  it.each([
    ["http://evil.example/api/transcribe", {}],
    ["http://localhost:5173/api/transcribe", { origin: "https://evil.example" }],
    ["http://localhost:5173/api/transcribe", { origin: "null" }],
    ["http://localhost:5173/api/transcribe", { "sec-fetch-site": "cross-site" }],
    ["http://localhost:5173/api/transcribe", { "sec-fetch-site": "same-site" }],
    ["http://localhost:5173/api/transcribe", { referer: "http://localhost:9999/" }],
  ])("blocks untrusted requests before a paid call: %s %j", async (url, headers) => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    const res = await handleRequest(new Request(url as string, { method: "POST", headers: headers as HeadersInit, body: "audio" }), env);
    expect(res.status).toBe(403); expect(f).not.toHaveBeenCalled();
  });
  it("allows same-origin localhost without pairing, then explains the missing OpenAI key", async () => {
    const res = await handleRequest(new Request("http://localhost:5173/api/transcribe", { method: "POST", headers: { origin: "http://localhost:5173", "sec-fetch-site": "same-origin" }, body: "audio" }), env);
    expect(res.status).toBe(503); expect((await res.json()).code).toBe("not-set-up");
  });
  it("forwards local sync only to the configured HTTPS server with the server-side key", async () => {
    const f = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ library: "my-library", changes: [], more: false }));
    vi.stubGlobal("fetch", f);
    const config = { ...env, READER_ACCESS_KEY: "x".repeat(43), READER_SYNC_ORIGIN: "https://reader.example" };
    const local = "http://localhost:5173";
    const sync = (origin = local) => new Request(local + "/api/sync", {
      method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ action: "pull", library: "", after: 0 })
    });
    expect((await handleRequest(sync(), env)).status).toBe(503);
    expect((await handleRequest(sync(), { ...config, READER_SYNC_ORIGIN: "http://unsafe.example" })).status).toBe(503);
    expect((await handleRequest(sync("https://other.example"), config)).status).toBe(403);
    expect(f).not.toHaveBeenCalled();
    const result = await handleRequest(sync(), config);
    expect(result.status).toBe(200);
    expect(await result.text()).not.toContain(config.READER_ACCESS_KEY);
    const [target, init] = f.mock.calls[0];
    expect(target).toBe("https://reader.example/api/sync");
    expect(init.redirect).toBe("error");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer " + config.READER_ACCESS_KEY);
  });
  it("keeps the old cloud endpoint retired", async () => {
    const res = await handleRequest(new Request("http://localhost:5173/api/library?status=1"), env);
    expect(res.status).toBe(410); expect(await res.json()).toMatchObject({ available: false, localOnly: true });
  });
});
