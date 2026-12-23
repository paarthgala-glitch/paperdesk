// Test helper (not part of the Worker): a fake global fetch that answers by exact URL.
import { vi } from "vitest";

export type Route = Response | ((url: string, init: RequestInit) => Response | Promise<Response>);

export interface FakeFetch {
  calls: Array<{ url: string; init: RequestInit }>;
  urls(): string[];
}

/** Install a fake fetch. Unlisted robots.txt answers 404; any other unlisted URL fails like a network error. */
export function installFetch(routes: Record<string, Route>): FakeFetch {
  const calls: FakeFetch["calls"] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    init.signal?.throwIfAborted();
    const route = routes[url];
    if (route === undefined) {
      if (url.endsWith("/robots.txt")) return new Response("not found", { status: 404 });
      throw new TypeError(`fetch failed: no route for ${url}`);
    }
    return typeof route === "function" ? route(url, init) : route.clone();
  });
  vi.stubGlobal("fetch", fn);
  return { calls, urls: () => calls.map((c) => c.url) };
}

export const html = (body: string, headers: Record<string, string> = {}, status = 200) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } });

export const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location } });

/** A fetch that never answers until its signal aborts. */
export const hang = (_url: string, init: RequestInit) =>
  new Promise<Response>((_, reject) => {
    const s = init.signal!;
    s.addEventListener("abort", () => reject(s.reason), { once: true });
  });
