import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { buildServiceWorker } from "./build-sw.mjs";

test("precaches built assets and changes version only when the shipped app changes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "reader-sw-test-"));
  try {
    await mkdir(join(dir, "assets"));
    await writeFile(join(dir, "index.html"), '<script src="/assets/app-hash.js"></script>');
    await writeFile(join(dir, "assets/app-hash.js"), "app");
    await writeFile(join(dir, "assets/notes-hash.js"), "lazy editor");
    await writeFile(join(dir, "boot.js"), "first paint");
    const first = await buildServiceWorker(dir);
    assert.ok(first.shell.includes("/assets/app-hash.js"));
    assert.ok(first.shell.includes("/assets/notes-hash.js"));
    assert.ok(first.shell.includes("/boot.js"), "the first-paint script is precached for offline start");
    assert.ok(!first.shell.includes("/sw.js"));
    assert.match(await readFile(join(dir, "sw.js"), "utf8"), new RegExp(first.version));
    assert.equal((await buildServiceWorker(dir)).version, first.version);
    await writeFile(join(dir, "assets/app-hash.js"), "changed app");
    assert.notEqual((await buildServiceWorker(dir)).version, first.version);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// ---- behaviour of public/sw.js, run against a small in-memory Cache Storage ----
const SW = await readFile(resolve(dirname(fileURLToPath(import.meta.url)), "../public/sw.js"), "utf8");
const O = "https://reader.test";

function fakeCaches() {
  const stores = new Map();
  const key = (r) => new URL(typeof r === "string" ? r : r.url, O).href;
  const make = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      match: async (r) => m.get(key(r))?.clone(),
      put: async (r, res) => { m.set(key(r), res); },
      keys: async () => [...m.keys()].map((k) => new Request(k)),
      delete: async (r) => m.delete(key(r)),
    };
  };
  return { open: async (n) => make(n), keys: async () => [...stores.keys()], has: (n) => stores.has(n) };
}

function loadWorker({ caches, fetch, registration = {} }) {
  const ctx = vm.createContext({ caches, fetch, Response, Request, URL, self: { location: { origin: O }, registration } });
  return vm.runInContext(`${SW}; ({ cacheFirst, networkFirst, staleWhileRevalidate, strategyFor })`, ctx);
}
const basic = (body, type = "text/javascript", status = 200) => {
  const res = new Response(body, { status, headers: { "content-type": type } });
  Object.defineProperty(res, "type", { value: "basic" });
  return res;
};
const offline = async () => { throw new TypeError("offline"); };

test("an older worker still finds assets of a newer build that sit in the newer worker's cache", async () => {
  const caches = fakeCaches();
  await (await caches.open("reader-shell-NEW")).put("/assets/app-new.js", basic("new app"));
  const { cacheFirst } = loadWorker({ caches, fetch: offline });
  assert.equal(await (await cacheFirst(new Request(O + "/assets/app-new.js"))).text(), "new app");
});

test("a waiting newer worker keeps its page: the older worker does not overwrite index.html", async () => {
  const caches = fakeCaches();
  const shell = await caches.open("reader-shell-v1");
  await shell.put("/index.html", basic("old page", "text/html"));
  const net = async () => basic("new page", "text/html");
  const request = new Request(O + "/");
  const waiting = loadWorker({ caches, fetch: net, registration: { waiting: {} } });
  assert.equal(await (await waiting.networkFirst(request)).text(), "new page");
  assert.equal(await (await shell.match("/index.html")).text(), "old page");
  const alone = loadWorker({ caches, fetch: net });
  await alone.networkFirst(request);
  assert.equal(await (await shell.match("/index.html")).text(), "new page");
});

test("never caches an HTML answer for an asset, icon or the manifest", async () => {
  const caches = fakeCaches();
  const html = async () => basic("<!doctype html>", "text/html");
  const { cacheFirst, staleWhileRevalidate } = loadWorker({ caches, fetch: html });
  await cacheFirst(new Request(O + "/assets/missing-hash.js"));
  assert.ok(!caches.has("reader-assets-v1") || !(await (await caches.open("reader-assets-v1")).match("/assets/missing-hash.js")));
  await staleWhileRevalidate(new Request(O + "/icons/icon-192.png"), { waitUntil() {} });
  assert.equal(await (await caches.open("reader-shell-v1")).match("/icons/icon-192.png"), undefined);
});

test("still caches real assets on first fetch, and treats /boot.js as an offline-capable file", async () => {
  const caches = fakeCaches();
  const { cacheFirst, strategyFor } = loadWorker({ caches, fetch: async () => basic("js body") });
  await cacheFirst(new Request(O + "/assets/a-1.js"));
  assert.equal(await (await (await caches.open("reader-assets-v1")).match("/assets/a-1.js")).text(), "js body");
  assert.equal(strategyFor({ url: O + "/boot.js", method: "GET" }, O), "static");
});
