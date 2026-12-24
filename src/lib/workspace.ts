import { useSyncExternalStore } from "react";

export function isLocalReader() {
  return typeof location === "undefined" || ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
}

const LOGOUT = "paperdesk:logout";
const listeners = new Set<() => void>();
let expires = 0;
let generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function subscribeApi(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }
export const canOpenWorkspace = () => isLocalReader() || expires > Date.now();
export function useWorkspaceAccess() { return useSyncExternalStore(subscribeApi, canOpenWorkspace, () => false); }

function setSession(until: number) {
  generation++;
  expires = until;
  clearTimeout(timer);
  // A 30-day session exceeds the maximum browser timeout.
  if (until) timer = setTimeout(checkExpiry, Math.min(86_400_000, until - Date.now()));
  listeners.forEach(f => f());
}
function checkExpiry() {
  if (!expires) return;
  if (expires <= Date.now()) setSession(0);
  else {
    clearTimeout(timer);
    timer = setTimeout(checkExpiry, Math.min(86_400_000, expires - Date.now()));
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", e => { if (e.key === LOGOUT || e.key === null) setSession(0); });
  window.addEventListener("pageshow", checkExpiry);
  document.addEventListener("visibilitychange", checkExpiry);
}

// Discard credentials saved by earlier builds. A URL must never sign in automatically.
export function clearLegacyAccess() {
  try {
    localStorage.removeItem("reader:device-key");
    localStorage.removeItem("reader:api-key");
  } catch { /* storage may be unavailable */ }
  if (location.hash.startsWith("#/connect?")) {
    history.replaceState(null, "", location.pathname + location.search + "#/settings?section=devices");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  }
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const local = isLocalReader();
  if (!local) headers.set("x-paperdesk", "1");
  const started = generation;
  const response = await fetch(path, { ...init, headers, cache: "no-store", redirect: "error", credentials: local ? "omit" : "same-origin" });
  if (!local && response.status === 401 && expires && started === generation) setSession(0);
  return response;
}

export async function restoreSession(): Promise<boolean> {
  const started = generation;
  const response = await apiFetch("/api/session", { signal: AbortSignal.timeout(15_000) });
  if (response.status === 401) return false;
  const data = await response.json().catch(() => null);
  if (!response.ok || !Number.isSafeInteger(data?.expires) || data.expires <= Date.now()) {
    throw new Error("Could not verify your session.");
  }
  if (started !== generation) return false;
  setSession(data.expires);
  return true;
}

export async function signIn(password: string, remember: boolean) {
  const key = password.trim();
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(key)) throw new Error("Incorrect Paperdesk password.");
  const response = await apiFetch("/api/session", {
    method: "POST", signal: AbortSignal.timeout(15_000),
    headers: { authorization: "Bearer " + key, "x-paperdesk-remember": remember ? "1" : "0" },
  });
  if (response.status === 401) throw new Error("Incorrect Paperdesk password.");
  if (!response.ok) throw new Error("Sign-in is unavailable. Check the server and try again.");
  // Confirm the browser and proxy accepted the cookie before mounting the library.
  if (!await restoreSession()) throw new Error("Couldn’t keep you signed in. Allow cookies and try again.");
}

export async function signOut() {
  const response = await apiFetch("/api/logout", { method: "POST", signal: AbortSignal.timeout(15_000) });
  if (!response.ok || (await response.json()).expires !== 0) throw new Error("Sign-out failed.");
  setSession(0);
  try { localStorage.setItem(LOGOUT, String(Date.now())); } catch { /* the server session is revoked */ }
}
