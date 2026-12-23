import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { handleRequest } from "./index";
import { resetLimitWarnings } from "./models";
import { MAX_AUDIO_BYTES, resetVoiceUsage } from "./transcribe";
const KEY = "disposable-voice-test-private-key-1234567890";
const env = { OPENAI_API_KEY: "server-secret-never-browser", READER_ACCESS_KEY: KEY };
const request = (body: BodyInit = "artificial test audio", headers: Record<string, string> = {}) => new Request("https://reader.test/api/transcribe", { method: "POST", headers: { authorization: `Bearer ${KEY}`, "content-type": "audio/webm;codecs=opus", ...headers }, body, duplex: "half" } as RequestInit);
beforeEach(() => { resetVoiceUsage(); resetLimitWarnings(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe("private OpenAI transcription", () => {
  it("authenticates before making paid calls", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    expect((await handleRequest(request("audio", { authorization: "" }), env)).status).toBe(401); expect(f).not.toHaveBeenCalled();
  });
  it("sends audio using the server key and current model only to OpenAI", async () => {
    let form: FormData | undefined;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe("https://api.openai.com/v1/audio/transcriptions"); expect(init.headers).toEqual({ authorization: "Bearer server-secret-never-browser" });
      form = init.body as FormData; return Response.json({ text: "नमस्ते. My dictated note." });
    }));
    const res = await handleRequest(request(), env); expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "नमस्ते. My dictated note.", model: "gpt-transcribe" });
    expect(form!.get("model")).toBe("gpt-transcribe"); expect(await (form!.get("file") as File).text()).toBe("artificial test audio"); expect(res.headers.get("cache-control")).toBe("no-store");
  });
  it("sends the trimmed key, not stray whitespace from the settings", async () => {
    const f = vi.fn(async (_url: string, init: RequestInit) => { expect(init.headers).toEqual({ authorization: "Bearer server-secret-never-browser" }); return Response.json({ text: "ok" }); });
    vi.stubGlobal("fetch", f);
    expect((await handleRequest(request(), { ...env, OPENAI_API_KEY: "  server-secret-never-browser\n" })).status).toBe(200);
    expect(f).toHaveBeenCalledOnce();
  });
  it("aborts the paid upstream request when the client goes away", async () => {
    let upstream: AbortSignal | undefined;
    vi.stubGlobal("fetch", vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
      upstream = init.signal as AbortSignal; upstream.addEventListener("abort", () => reject(upstream!.reason), { once: true });
    })));
    const client = new AbortController();
    const pending = handleRequest(new Request("https://reader.test/api/transcribe", { method: "POST", headers: { authorization: `Bearer ${KEY}`, "content-type": "audio/webm" }, body: "audio", signal: client.signal }), env);
    await vi.waitFor(() => expect(upstream).toBeDefined());
    expect(upstream!.aborted).toBe(false);
    client.abort();
    expect(upstream!.aborted).toBe(true);
    expect((await pending).status).toBe(502);
  });
  it("fails closed with a warning on an invalid VOICE_LIMIT", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    for (const VOICE_LIMIT of ["lots", "-1", "2.5", "100000"]) expect((await handleRequest(request(), { ...env, VOICE_LIMIT })).status).toBe(429);
    expect(f).not.toHaveBeenCalled(); expect(warn).toHaveBeenCalledWith(expect.stringMatching(/VOICE_LIMIT/));
  });
  it("rejects invalid and oversized bodies before a paid call", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    expect((await handleRequest(request("x", { "content-type": "text/html" }), env)).status).toBe(400);
    expect((await handleRequest(request(""), env)).status).toBe(400);
    const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(MAX_AUDIO_BYTES)); c.enqueue(new Uint8Array(1)); c.close(); } });
    expect((await handleRequest(request(stream), env)).status).toBe(413); expect(f).not.toHaveBeenCalled();
  });
  it("counts failed attempts and enforces its separate daily limit", async () => {
    const f = vi.fn(async () => new Response("PRIVATE upstream error", { status: 500 })); vi.stubGlobal("fetch", f);
    const res = await handleRequest(request(), { ...env, VOICE_LIMIT: "1" }); expect(res.status).toBe(502); expect(await res.text()).not.toContain("PRIVATE");
    expect((await handleRequest(request(), { ...env, VOICE_LIMIT: "1" })).status).toBe(429); expect(f).toHaveBeenCalledTimes(1);
  });
  it("never echoes upstream key errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("server-secret-never-browser PRIVATE", { status: 401 })));
    const res = await handleRequest(request(), env); expect(res.status).toBe(503); expect(await res.text()).not.toMatch(/server-secret|PRIVATE/);
  });
  it("fails closed without durable production usage storage", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    expect((await handleRequest(request(), { ...env, REQUIRE_AUTH: "true" })).status).toBe(502); expect(f).not.toHaveBeenCalled();
  });
  it("doesn't report an empty transcript as success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ text: "  " })));
    expect((await handleRequest(request(), env)).status).toBe(502);
  });
});
