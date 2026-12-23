import { useSyncExternalStore } from "react";
const STORAGE_KEY = "reader:api-key";
const validKey = (key: string) => /^[A-Za-z0-9_-]{32,128}$/.test(key);
const listeners = new Set<() => void>();
export function isLocalReader() { return typeof location === "undefined" || ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname); }
export function getApiKey(): string | null {
  if (isLocalReader()) return null;
  try { const key = localStorage.getItem(STORAGE_KEY) || ""; return validKey(key) ? key : null; }
  catch { return null; }
}
export function subscribeApi(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }
export function useApiKey() { return useSyncExternalStore(subscribeApi, getApiKey, () => null); }
const notify = () => listeners.forEach(f => f());
if (typeof window !== "undefined") window.addEventListener("storage", e => { if (e.key === STORAGE_KEY) notify(); });
export async function apiFetch(path: string, init: RequestInit = {}, key = getApiKey()): Promise<Response> {
  const headers = new Headers(init.headers);
  if (key) headers.set("authorization", `Bearer ${key}`);
  return fetch(path, { ...init, headers, cache: "no-store", credentials: "omit" });
}
export async function connectApi(input: string): Promise<void> {
  let key = input.trim();
  if (key.includes("://")) {
    const link = new URL(key);
    if (link.origin !== location.origin) throw new Error("Open that private link at its own Paperdesk address.");
    key = new URLSearchParams(link.hash.split("?")[1] || "").get("key") || "";
  }
  if (!validKey(key)) throw new Error("Use the complete private API setup link or access key.");
  const response = await apiFetch("/api/access", { signal: AbortSignal.timeout(15_000) }, key);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.available) throw new Error(data?.error || "The Paperdesk backend is unavailable. Check its deployment and try again.");
  localStorage.setItem(STORAGE_KEY, key);
  if (localStorage.getItem(STORAGE_KEY) !== key) throw new Error("This browser couldn't remember private API access.");
  notify();
}
export function disconnectApi() { localStorage.removeItem(STORAGE_KEY); notify(); }
/** Scrub setup secrets before any network request, and never revive old database credentials. */
export async function consumeSetupLink(): Promise<void> {
  try { localStorage.removeItem("reader:device-key"); } catch { /* storage may be unavailable */ }
  if (typeof location === "undefined" || !location.hash.startsWith("#/connect?")) return;
  const key = new URLSearchParams(location.hash.split("?")[1]).get("key") || "";
  history.replaceState(null, "", `${location.pathname}${location.search}#/settings?section=devices`);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
  if (!isLocalReader()) await connectApi(key);
}
