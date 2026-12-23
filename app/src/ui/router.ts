import { useEffect, useMemo, useState } from "react";

export type RouteName = "home" | "library" | "add" | "read" | "item" | "notes" | "settings" | "login" | "capture" | "recovery" | "not-found";

export interface Route {
  name: RouteName;
  /** The item id for #/read/<id> and #/item/<id>, or the note id for #/notes/<id>. */
  id?: string;
  /** Anything after "?" in the hash, e.g. #/?added=<id> or #/add?tab=paste. */
  params: URLSearchParams;
}

const SIMPLE: Record<string, RouteName> = {
  "": "home",
  inbox: "library",
  add: "add",
  notes: "notes",
  settings: "settings",
  login: "login",
  capture: "capture",
  recovery: "recovery",
};

/** "#/read/abc?x=1" → { name: "read", id: "abc", params }. Unknown paths are "not-found". */
export function parseHash(hash: string): Route {
  let h = hash.startsWith("#") ? hash.slice(1) : hash;
  const q = h.indexOf("?");
  const params = new URLSearchParams(q >= 0 ? h.slice(q + 1) : "");
  if (q >= 0) h = h.slice(0, q);
  const path = h.replace(/^\/+/, "").replace(/\/+$/, "");
  // Preserve folder, search and post-import links from older installations.
  if (!path && params.size) return { name: "library", params };
  if (path in SIMPLE) return { name: SIMPLE[path], params };
  const m = /^(read|item|notes)\/([^/]+)$/.exec(path);
  if (m) {
    let id = m[2];
    try { id = decodeURIComponent(id); } catch { /* keep it as it is */ }
    return { name: m[1] as "read" | "item" | "notes", id, params };
  }
  return { name: "not-found", params };
}

export const hrefFor = {
  home: () => "#/",
  library: (params?: Record<string, string>) => params && Object.keys(params).length ? "#/?" + new URLSearchParams(params) : "#/inbox",
  add: (tab?: string, folder?: string) => {
    const p = new URLSearchParams();
    if (tab) p.set("tab", tab);
    if (folder) p.set("folder", folder);
    const q = p.toString();
    return "#/add" + (q ? "?" + q : "");
  },
  read: (id: string) => "#/read/" + encodeURIComponent(id),
  /** An item's own page: details, highlights and editing. */
  item: (id: string, params?: Record<string, string>) => "#/item/" + encodeURIComponent(id) + (params && Object.keys(params).length ? "?" + new URLSearchParams(params) : ""),
  notes: (id?: string) => "#/notes" + (id ? "/" + encodeURIComponent(id) : ""),
  settings: () => "#/settings",
  capture: () => "#/capture",
  recovery: () => "#/recovery",
};

export function navigate(href: string, opts: { replace?: boolean } = {}) {
  if (opts.replace) {
    history.replaceState(history.state, "", location.pathname + location.search + href);
    // replaceState doesn't fire hashchange: tell the router ourselves.
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    location.hash = href.replace(/^#/, "");
  }
}

export function useRoute(): Route {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener("hashchange", on);
    on();
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return useMemo(() => parseHash(hash), [hash]);
}
