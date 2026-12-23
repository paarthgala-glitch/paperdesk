// Small per-device conveniences in localStorage. Storage can be blocked (private windows, strict
// privacy settings): carry on without it.
export const prefs = {
  get(k: string): string | null {
    try { return localStorage.getItem(k); } catch { return null; }
  },
  set(k: string, v: string) {
    try { localStorage.setItem(k, v); } catch { /* blocked or full */ }
  },
  remove(k: string) {
    try { localStorage.removeItem(k); } catch { /* blocked */ }
  },
};

export const KEYS = {
  lastExport: "reader:last-export",
  backupLater: "reader:backup-later",
  installHint: "reader:install-hint-dismissed",
  sort: "reader:library-sort",
  foldersOpen: "reader:folders-open",
  sideFolded: "reader:sidebar-folded",
  foldersHidden: "reader:sidebar-folders-hidden",
  includeSub: "reader:folders-include-sub",
};

export function markExported(now = Date.now()) {
  prefs.set(KEYS.lastExport, String(now));
}

export function lastExport(): number {
  return Number(prefs.get(KEYS.lastExport)) || 0;
}
