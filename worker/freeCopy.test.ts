import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPENAI_URL } from "./ai";
import { resetAuthCache } from "./auth";
import { findDoi, freeCopyPrompt, parseFreeCopyInput } from "./freeCopy";
import { handleRequest, type Env } from "./index";
import { html, installFetch } from "./testFetch";
import { resetUsageMemory } from "./usage";

const KEY = "test-key-not-real";
const EMAIL = "reader-project@example.org";
const post = (body: unknown) =>
  new Request("https://reader.example/api/free-copy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
const sse = (events: unknown[]) =>
  new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });

const ARTICLE = "https://news.example/story/1";
const WAYBACK_API = `https://archive.org/wayback/available?url=${encodeURIComponent(ARTICLE)}`;
const SNAP_RAW = `https://web.archive.org/web/20240102030405id_/${ARTICLE}`;
const noSnapshot = () => json({ archived_snapshots: {} });

beforeEach(() => {
  resetAuthCache();
  resetUsageMemory();
});
afterEach(() => vi.unstubAllGlobals());

describe("input", () => {
  it("finds DOIs in fields and links", () => {
    expect(findDoi("10.1038/nature12373")).toBe("10.1038/nature12373");
    expect(findDoi("", "https://doi.org/10.1000/xyz.123.")).toBe("10.1000/xyz.123");
    expect(findDoi("https://journal.example/article/10.1371%2Fjournal.pone.0000001?x=1")).toBe("10.1371/journal.pone.0000001");
    expect(findDoi("no doi here")).toBe("");
  });

  it("rejects DOIs that could climb out of the lookup path", () => {
    expect(findDoi("10.1234/../../v2/other")).toBe("");
    expect(findDoi("10.1234/a//b")).toBe("");
    expect(findDoi("https://x.example/10.1234%2F..%2F..%2Fadmin")).toBe("");
    expect(findDoi("10.1234/a..b")).toBe("");
    expect(findDoi("10.1234/../x", "10.1000/ok.1")).toBe("10.1000/ok.1");
  });

  it("validates", () => {
    expect(() => parseFreeCopyInput({})).toThrow(/link or title/);
    expect(parseFreeCopyInput({ url: "javascript:alert(1)", title: "T" }).url).toBe("");
    expect(parseFreeCopyInput({ title: "T", country: "fr" }).country).toBe("FR");
    expect(parseFreeCopyInput({ title: "T", allowAi: false }).allowAi).toBe(false);
    expect(freeCopyPrompt({ url: ARTICLE, title: "T", doi: "10.1/x", country: "", allowAi: true })).toMatch(/Title: T\nLink: .*\nDOI: 10\.1\/x/);
  });
});

describe("POST /api/free-copy", () => {
  it("uses Unpaywall by DOI when UNPAYWALL_EMAIL is set, and fetches the free page safely", async () => {
    const f = installFetch({
      [`https://api.unpaywall.org/v2/10.1038/nature12373?email=${encodeURIComponent(EMAIL)}`]: json({
        is_oa: true,
        title: "The Paper",
        best_oa_location: { url_for_landing_page: "https://repo.example/paper", url_for_pdf: "https://repo.example/paper.pdf", host_type: "repository" },
      }),
      "https://repo.example/paper": html("<html><body>free text</body></html>"),
    });
    const res = await handleRequest(post({ title: "Paper", doi: "10.1038/nature12373" }), { UNPAYWALL_EMAIL: EMAIL });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      kind: "unpaywall",
      title: "The Paper",
      url: "https://repo.example/paper",
      html: "<html><body>free text</body></html>",
      sources: [
        { title: "Free copy from an open repository (found by Unpaywall)", url: "https://repo.example/paper" },
        { title: "PDF of the free copy", url: "https://repo.example/paper.pdf" },
      ],
    });
    expect(f.urls()).toContain("https://repo.example/robots.txt"); // the same rules as /api/fetch
  });

  it("skips Unpaywall without UNPAYWALL_EMAIL (never anyone's personal email)", async () => {
    const f = installFetch({ [WAYBACK_API]: noSnapshot });
    const res = await handleRequest(post({ title: "Paper", url: ARTICLE, doi: "10.1038/nature12373", allowAi: false }), {});
    expect(res.status).toBe(404);
    expect(f.urls().some((u) => u.includes("unpaywall"))).toBe(false);
  });

  it("falls back to a Wayback snapshot, fetched without the archive's toolbar", async () => {
    installFetch({
      [WAYBACK_API]: json({ archived_snapshots: { closest: { available: true, status: "200", timestamp: "20240102030405", url: `http://web.archive.org/web/20240102030405/${ARTICLE}` } } }),
      [SNAP_RAW]: html("<html><body>archived</body></html>"),
    });
    const res = await handleRequest(post({ title: "Story", url: ARTICLE }), {});
    expect(await res.json()).toEqual({
      kind: "wayback",
      title: "Story",
      url: `https://web.archive.org/web/20240102030405/${ARTICLE}`,
      html: "<html><body>archived</body></html>",
      sources: [{ title: "Internet Archive copy saved 2024-01-02", url: `https://web.archive.org/web/20240102030405/${ARTICLE}` }],
    });
  });

  it("never looks up private addresses", async () => {
    const f = installFetch({});
    await handleRequest(post({ title: "x", url: "http://192.168.1.1/a", allowAi: false }), {});
    expect(f.urls().some((u) => u.includes("archive.org"))).toBe(false);
  });

  it("with nothing found and AI off says so", async () => {
    installFetch({ [WAYBACK_API]: noSnapshot });
    const res = await handleRequest(post({ title: "Story", url: ARTICLE, allowAi: false }), { OPENAI_API_KEY: KEY });
    expect(await res.json()).toMatchObject({ code: "off", error: expect.stringMatching(/No free copy/) });
  });

  it("with nothing found and no key answers not-set-up", async () => {
    installFetch({ [WAYBACK_API]: noSnapshot });
    const res = await handleRequest(post({ title: "Story", url: ARTICLE }), {});
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: "not-set-up" });
  });

  it("otherwise streams a labelled AI web summary on Luna with up to 3 searches, counted as a web action", async () => {
    const f = installFetch({
      [WAYBACK_API]: noSnapshot,
      [OPENAI_URL]: () =>
        sse([
          { type: "response.output_text.delta", delta: "AI summary (not the original article): …" },
          { type: "response.completed", response: { output: [{ content: [{ annotations: [{ type: "url_citation", url: "https://other.example/", title: "Other" }] }] }] } },
        ]),
    });
    const env: Env = { OPENAI_API_KEY: KEY, AI_LIMITS: "80,5,1" };
    const res = await handleRequest(post({ title: "Story", url: ARTICLE, country: "GB" }), env);
    expect(res.headers.get("content-type")).toMatch(/event-stream/);
    const text = await res.text();
    const last = JSON.parse(text.trim().split("\n\n").at(-1)!.slice(6));
    expect(last).toEqual({ done: true, sources: [{ title: "Other", url: "https://other.example/" }], model: "GPT-6 Luna", kind: "web-summary", title: "Story" });
    const sent = JSON.parse(String(f.calls.find((c) => c.url === OPENAI_URL)!.init.body));
    expect(sent).toMatchObject({ model: "gpt-6-luna", store: false, max_tool_calls: 3, tools: [{ type: "web_search", user_location: { country: "GB" } }] });
    expect(sent.input.at(-1).content).toContain(ARTICLE);

    const again = await handleRequest(post({ title: "Story", url: ARTICLE }), env);
    expect(again.status).toBe(429);
  });
});
