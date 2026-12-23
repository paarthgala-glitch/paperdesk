import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { requireUser, resetAuthCache } from "./auth";
import worker, { handleRequest, VERSION, type Env } from "./index";
import { html, installFetch } from "./testFetch";

const SUPA = "https://proj.supabase.co";
const DEVICE_KEY = "reader-test-device-key-".padEnd(43, "x");
const cloud: Env = { READER_ACCESS_KEY: DEVICE_KEY, REQUIRE_AUTH: "true" };
const api = (path: string, init?: RequestInit) => new Request(`https://reader.example${path}`, init);
const fetchApi = (target: string, token?: string) =>
  api(`/api/fetch?url=${encodeURIComponent(target)}`, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);

beforeEach(() => resetAuthCache());
afterEach(() => vi.unstubAllGlobals());

async function body(res: Response) {
  return res.json() as Promise<Record<string, unknown>>;
}

function expectJsonHeaders(res: Response) {
  expect(res.headers.get("content-type")).toBe("application/json");
  expect(res.headers.get("cache-control")).toBe("no-store");
}

describe("routing", () => {
  it("GET /api/health", async () => {
    const res = await worker.fetch(api("/api/health"), {});
    expect(res.status).toBe(200);
    expectJsonHeaders(res);
    expect(await body(res)).toEqual({ ok: true, version: VERSION });
  });

  it("health needs no sign-in", async () => {
    installFetch({});
    expect((await handleRequest(api("/api/health"), cloud)).status).toBe(200);
  });

  it("unknown /api paths are 404 JSON", async () => {
    for (const p of ["/api", "/api/nope", "/api/fetch/extra"]) {
      const res = await handleRequest(api(p), {});
      expect(res.status).toBe(404);
      expectJsonHeaders(res);
      const b = await body(res);
      expect(typeof b.error).toBe("string");
      expect(typeof b.code).toBe("string");
    }
  });

  it("wrong methods are 405 JSON", async () => {
    const res = await handleRequest(api("/api/fetch?url=x", { method: "POST" }), {});
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET");
    expectJsonHeaders(res);
  });

  it("non-/api paths go to ASSETS when bound", async () => {
    const assets = { fetch: vi.fn(async () => new Response("<!doctype html>app")) };
    const res = await handleRequest(api("/read/123"), { ASSETS: assets });
    expect(await res.text()).toBe("<!doctype html>app");
    expect(assets.fetch).toHaveBeenCalledOnce();
    expect((await handleRequest(api("/apix"), { ASSETS: assets })).status).toBe(200);
  });

  it("non-/api paths are 404 without ASSETS", async () => {
    expect((await handleRequest(api("/"), {})).status).toBe(404);
  });
});

describe("GET /api/fetch", () => {
  it("returns { html, url, contentType }", async () => {
    installFetch({ "https://example.com/a": html("<html>hello</html>") });
    const res = await handleRequest(fetchApi("https://example.com/a"), {});
    expect(res.status).toBe(200);
    expectJsonHeaders(res);
    expect(await body(res)).toEqual({ html: "<html>hello</html>", url: "https://example.com/a", contentType: "text/html; charset=utf-8" });
  });

  it.each([
    ["", 400, "bad-url"],
    ["   ", 400, "bad-url"],
    ["notalink", 400, "bad-url"],
    ["http://192.168.0.1/", 400, "not-public"],
    ["http://localhost:3000/", 400, "not-public"],
  ])("url=%j → %i %s", async (target, status, code) => {
    installFetch({});
    const res = await handleRequest(fetchApi(target), {});
    expect(res.status).toBe(status);
    expectJsonHeaders(res);
    const b = await body(res);
    expect(b.code).toBe(code);
    expect(typeof b.error).toBe("string");
    expect(Object.keys(b).sort()).toEqual(["code", "error"]);
  });

  it("missing url param is bad-url", async () => {
    const res = await handleRequest(api("/api/fetch"), {});
    expect(res.status).toBe(400);
    expect(await body(res)).toEqual({ error: "Add a link to fetch.", code: "bad-url" });
  });

  it.each([
    [403, 502, "blocked"],
    [404, 502, "network"],
  ])("site status %i → %i %s", async (siteStatus, status, code) => {
    installFetch({ "https://example.com/": html("x", {}, siteStatus) });
    const res = await handleRequest(fetchApi("https://example.com/"), {});
    expect(res.status).toBe(status);
    expect((await body(res)).code).toBe(code);
  });

  it("not-html → 422, too-big → 413", async () => {
    installFetch({
      "https://example.com/a.pdf": new Response("%PDF", { headers: { "content-type": "application/pdf" } }),
      "https://example.com/big": html("x", { "content-length": "99999999" }),
    });
    const pdf = await handleRequest(fetchApi("https://example.com/a.pdf"), {});
    expect(pdf.status).toBe(422);
    expect(await body(pdf)).toMatchObject({ code: "not-html" });
    const big = await handleRequest(fetchApi("https://example.com/big"), {});
    expect(big.status).toBe(413);
    expect(await body(big)).toMatchObject({ code: "too-big" });
  });

  it("obeys robots.txt by default and when ROBOTS_MODE=obey, ignores it when ROBOTS_MODE=ignore", async () => {
    installFetch({
      "https://example.com/robots.txt": new Response("User-agent: PaperdeskApp\nDisallow: /"),
      "https://example.com/a": html("<html>ok</html>"),
    });
    const blocked = await handleRequest(fetchApi("https://example.com/a"), {});
    expect(blocked.status).toBe(403);
    expect((await body(blocked)).code).toBe("robots");
    expect((await handleRequest(fetchApi("https://example.com/a"), { ROBOTS_MODE: "obey" })).status).toBe(403);
    expect((await handleRequest(fetchApi("https://example.com/a"), { ROBOTS_MODE: "ignore" })).status).toBe(200);
  });
});

describe("private device access", () => {
  it("allows local development without an access key", async () => {
    installFetch({ "https://example.com/": html("<html>ok</html>") });
    expect((await handleRequest(fetchApi("https://example.com/"), {})).status).toBe(200);
  });
  it("rejects a missing or incorrect device key before fetching anything", async () => {
    const f = installFetch({});
    for (const key of [undefined, "wrong", "Bearer-not-a-key"]) {
      const res = await handleRequest(fetchApi("https://example.com/", key), cloud);
      expect(res.status).toBe(401); expect((await body(res)).error).toMatch(/private setup link/);
    }
    expect(f.calls).toHaveLength(0);
  });
  it("accepts a valid device key without calling Supabase Auth", async () => {
    const f = installFetch({ "https://example.com/": html("<html>ok</html>") });
    expect((await handleRequest(fetchApi("https://example.com/", DEVICE_KEY), cloud)).status).toBe(200);
    expect(f.urls().some((url) => url.includes("/auth/"))).toBe(false);
  });
  it("checks access keys on every request so rotation takes effect immediately", async () => {
    const request = fetchApi("https://example.com/", DEVICE_KEY);
    await requireUser(request, cloud);
    await expect(requireUser(request, { ...cloud, READER_ACCESS_KEY: "a".repeat(43) })).rejects.toMatchObject({ code: "unauthorized" });
  });
  it.each([{ REQUIRE_AUTH: "true" }, { READER_ACCESS_KEY: "short" }])("fails closed on a broken deployment: %j", async (env) => {
    const f = installFetch({});
    for (const path of ["/api/health", "/api/fetch?url=https://example.com", "/api/library", "/api/ai/usage"]) expect((await handleRequest(api(path), env)).status).toBe(503);
    expect(f.calls).toHaveLength(0);
  });
});

describe("unexpected errors", () => {
  it("still answer JSON", async () => {
    installFetch({
      "https://example.com/": () => {
        throw new Error("boom");
      },
    });
    const res = await handleRequest(fetchApi("https://example.com/"), {});
    expect(res.status).toBe(502);
    expectJsonHeaders(res);
    expect((await body(res)).code).toBe("network");
  });
});
