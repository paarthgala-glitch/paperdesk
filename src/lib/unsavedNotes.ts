// A last-resort copy of note text that could not be saved to the database (disk full, storage
// blocked, the tab closing mid-save). It lives in this browser's localStorage, one entry per note,
// and is offered back the next time that note opens. A successful save removes it.

export interface UnsavedNote { doc: unknown; text: string; quotes: string[]; at: number }

const PREFIX = "reader:unsaved-note:";

/** Keep a copy. Returns false when even localStorage refuses it. */
export function keepUnsaved(id: string, note: Omit<UnsavedNote, "at">): boolean {
  try {
    localStorage.setItem(PREFIX + id, JSON.stringify({ doc: note.doc, text: note.text, quotes: note.quotes, at: Date.now() }));
    return true;
  } catch {
    return false;
  }
}

/** The kept copy for this note, if it is newer than what the database holds. */
export function unsavedFor(id: string, savedAt: number): UnsavedNote | null {
  try {
    const raw = localStorage.getItem(PREFIX + id);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<UnsavedNote>;
    if (!v || typeof v.text !== "string" || typeof v.at !== "number" || !v.doc || typeof v.doc !== "object") { forgetUnsaved(id); return null; }
    if (v.at <= savedAt) { forgetUnsaved(id); return null; } // the database already has something newer
    return { doc: v.doc, text: v.text, quotes: Array.isArray(v.quotes) ? v.quotes.filter((q): q is string => typeof q === "string") : [], at: v.at };
  } catch {
    return null;
  }
}

export function forgetUnsaved(id: string): void {
  try { localStorage.removeItem(PREFIX + id); } catch { /* nothing to do */ }
}
