/* Paperdesk's service worker, written by hand (no build step).
   - App shell cached at install, so the app opens offline.
   - Navigations and index.html: network first, falling back to the cached shell.
   - /assets/* (hashed by Vite, never change): cache first, looking in every reader-* cache so a page from
     a newer build still finds its files while an older worker is in control.
   - /api/* and anything from another site: never touched, never cached.
   - A new version waits until the page asks it to take over ("Update available — Reload").
   scripts/build-sw.mjs stamps VERSION and SHELL with this build's content and asset list. */
const VERSION = "v1";
const SHELL_CACHE = "reader-shell-" + VERSION;
const ASSET_CACHE = "reader-assets-" + VERSION;
const SHELL = ["/", "/index.html", "/boot.js", "/manifest.webmanifest", "/icons/margin-note.svg", "/icons/favicon-32.png", "/icons/icon.svg", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/icons/apple-touch-icon.png"];
const MAX_ASSETS = 80;

/** How to answer a request: "shell" (network first), "asset" (cache first), "static" (stale while
 *  revalidate, for icons and the manifest) or null (leave it to the browser). Pure, for tests. */
function strategyFor(request, scopeOrigin) {
  if (request.method !== "GET") return null;
  let url;
  try { url = new URL(request.url); } catch (e) { return null; }
  if (url.origin !== scopeOrigin) return null;
  const path = url.pathname;
  if (path === "/api" || path.startsWith("/api/")) return null;
  if (request.mode === "navigate" || path === "/" || path === "/index.html") return "shell";
  if (path.startsWith("/assets/")) return "asset";
  if (path.startsWith("/icons/") || path === "/manifest.webmanifest" || path === "/boot.js") return "static";
  return null;
}

async function trim(cache, max) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

const isHtml = (res) => (res.headers.get("content-type") || "").includes("text/html");

/** True while a newer worker is installing or waiting. It owns the files of the newer build, so this
 *  (older) worker must not replace its cached index.html with the newer page. */
function newerWorkerPending() {
  try {
    const reg = typeof self !== "undefined" ? self.registration : null;
    return !!(reg && (reg.waiting || reg.installing));
  } catch (e) { return false; }
}

/** Look for a request in every Paperdesk cache, whichever version of the worker wrote it. */
async function matchAnyReaderCache(request) {
  try {
    for (const key of await caches.keys()) {
      if (!key.startsWith("reader-")) continue;
      const hit = await (await caches.open(key)).match(request);
      if (hit) return hit;
    }
  } catch (e) { /* cache storage unavailable: fall through to the network */ }
  return undefined;
}

async function networkFirst(request) {
  const cache = await caches.open(SHELL_CACHE).catch(() => null);
  try {
    const res = await fetch(request);
    if (res.ok && res.type === "basic" && isHtml(res) && !newerWorkerPending()) await cache?.put("/index.html", res.clone()).catch(() => {});
    if (res.status >= 500) {
      const fallback = await cache?.match("/index.html");
      if (fallback) return fallback;
    }
    return res;
  } catch (e) {
    return (await cache?.match("/index.html")) || (await cache?.match("/")) || Response.error();
  }
}

async function cacheFirst(request) {
  // Build assets are precached with the shell before this worker takes control.
  const installed = await caches.open(SHELL_CACHE).catch(() => null);
  const precached = await installed?.match(request);
  if (precached) return precached;
  const cache = await caches.open(ASSET_CACHE).catch(() => null);
  const hit = await cache?.match(request);
  if (hit) return hit;
  // A newer build's page can be shown by this older worker; its files sit in the newer worker's cache.
  const other = await matchAnyReaderCache(request);
  if (other) return other;
  const res = await fetch(request);
  // Never keep a page where a script, style or font should be (a host may answer unknown paths with index.html).
  if (res.ok && res.type === "basic" && !isHtml(res)) {
    await cache?.put(request, res.clone()).catch(() => {});
    if (cache) trim(cache, MAX_ASSETS).catch(() => {});
  }
  return res;
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(SHELL_CACHE).catch(() => null);
  const hit = await cache?.match(request);
  const update = fetch(request).then(async (res) => {
    if (res.ok && res.type === "basic" && !isHtml(res)) await cache?.put(request, res.clone()).catch(() => {});
    return res;
  });
  if (hit) { event.waitUntil(update.catch(() => {})); return hit; }
  return update;
}

if (typeof self !== "undefined" && typeof self.addEventListener === "function" && typeof caches !== "undefined") {
  self.addEventListener("install", (event) => {
    event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL.map((url) => new Request(url, { cache: "reload" })))));
    // No skipWaiting here: the page decides when the new version takes over.
  });

  self.addEventListener("activate", (event) => {
    event.waitUntil((async () => {
      const keep = new Set([SHELL_CACHE, ASSET_CACHE]);
      for (const key of await caches.keys()) if (key.startsWith("reader-") && !keep.has(key)) await caches.delete(key);
      await self.clients.claim();
    })());
  });

  self.addEventListener("message", (event) => {
    if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
  });

  self.addEventListener("fetch", (event) => {
    const how = strategyFor(event.request, self.location.origin);
    if (how === "shell") event.respondWith(networkFirst(event.request));
    else if (how === "asset") event.respondWith(cacheFirst(event.request));
    else if (how === "static") event.respondWith(staleWhileRevalidate(event.request, event));
  });
}
