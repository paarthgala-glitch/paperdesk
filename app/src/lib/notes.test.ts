import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { db, dbNameFor, ReaderDB, reloadForUpgrade, setCurrentUser } from "./db";
import { getArticleNote, getNote, listNotes, newArticleNote, newNote, pinNote, removeNote, restoreNote, saveNote } from "./repo";
import { exportAll, exportNotesMarkdown, importAll } from "./exporter";

let n = 0;
beforeEach(() => setCurrentUser(`notes-${Date.now()}-${n++}`));

const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const docOf = (...lines: string[]) => ({ type: "doc", content: lines.map(para) });
const draft = (id: string, ...lines: string[]) => ({ id, title: lines[0] || "", doc: docOf(...lines), text: lines.join("\n") });
const tick = () => new Promise((r) => setTimeout(r, 2));
const outboxKeys = async () => (await db().outbox.toArray()).map((e) => e.key).sort();

describe("notes in the library", () => {
  it("a new note isn't stored until it has something in it", async () => {
    const fresh = newNote();
    expect(fresh.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(await listNotes()).toEqual([]);
    expect(await saveNote({ id: fresh.id, title: "", doc: fresh.doc, text: "" })).toBeUndefined();
    expect(await saveNote({ id: fresh.id, title: "", doc: fresh.doc, text: "  " })).toBeUndefined();
    expect(await db().notes.count()).toBe(0);
    expect(await db().outbox.count()).toBe(0);
    // A table with nothing typed in it yet still counts (the editor says so).
    const kept = await saveNote({ id: fresh.id, title: "", doc: { type: "doc", content: [{ type: "table" }] }, text: "" }, { empty: false });
    expect(kept?.id).toBe(fresh.id);
    expect(await outboxKeys()).toEqual([`notes:${fresh.id}`]);
  });

  it("saves, updates, and keeps when it was made and whether it is pinned", async () => {
    const a = (await saveNote(draft("a", "Shopping", "milk")))!;
    expect(a).toMatchObject({ id: "a", title: "Shopping", text: "Shopping\nmilk", pinned: false, deleted: false });
    expect(a.created).toBe(a.updatedAt);
    await pinNote("a", true);
    await tick();
    const b = (await saveNote(draft("a", "Shopping list", "milk", "eggs")))!;
    expect(b).toMatchObject({ title: "Shopping list", pinned: true, created: a.created });
    expect(b.updatedAt).toBeGreaterThan(a.updatedAt);
    expect((await getNote("a"))?.doc).toEqual(docOf("Shopping list", "milk", "eggs"));
    // Saving the same thing again changes nothing (no new sync, the list order stays).
    const c = (await saveNote(draft("a", "Shopping list", "milk", "eggs")))!;
    expect(c.updatedAt).toBe(b.updatedAt);
    // An existing note can be emptied.
    const e = await saveNote({ id: "a", title: "", doc: docOf(), text: "" });
    expect(e).toMatchObject({ id: "a", title: "", text: "" });
  });

  it("lists pinned notes first, then the most recently edited", async () => {
    await saveNote(draft("one", "One"));
    await tick();
    await saveNote(draft("two", "Two"));
    await tick();
    await saveNote(draft("three", "Three"));
    expect((await listNotes()).map((x) => x.title)).toEqual(["Three", "Two", "One"]);
    await pinNote("one", true);
    expect((await listNotes()).map((x) => x.title)).toEqual(["One", "Three", "Two"]);
    await pinNote("one", false);
    expect((await listNotes())[0].title).toBe("One"); // unpinning is an edit
  });

  it("deletes softly, can undo, and a late save doesn't bring a deleted note back", async () => {
    await saveNote(draft("a", "Keep me"));
    await removeNote("a");
    expect(await listNotes()).toEqual([]);
    expect(await getNote("a")).toBeUndefined();
    expect((await db().notes.get("a"))?.deleted).toBe(true);
    // A late save is not dropped: its text is kept as a new, live "Recovered:" note and the deleted row stays in Trash.
    const kept = await saveNote(draft("a", "Typed after the delete"));
    expect(kept).toMatchObject({ title: "Recovered: Typed after the delete", text: "Typed after the delete", deleted: false });
    expect(kept!.id).not.toBe("a");
    expect((await getNote(kept!.id))?.text).toBe("Typed after the delete");
    expect((await db().notes.get("a"))?.deleted).toBe(true);
    expect(await db().outbox.get(`notes:${kept!.id}`)).toBeTruthy();
    expect(await pinNote("a", true)).toBeUndefined();
    const back = await restoreNote("a");
    expect(back).toMatchObject({ title: "Keep me", deleted: false });
    expect((await listNotes()).length).toBe(2); // the restored note and the recovered one
    expect(await restoreNote("a")).toBeUndefined(); // nothing to undo now
    expect(await removeNote("missing")).toBeUndefined();
  });

  it("an empty save into a deleted note is dropped (nothing to rescue)", async () => {
    await saveNote(draft("a", "Keep me"));
    await removeNote("a");
    expect(await saveNote({ id: "a", title: "", doc: docOf(), text: "" })).toBeUndefined();
    expect(await listNotes()).toEqual([]);
  });

  it("another tab trashing the open note doesn't swallow what is typed next", async () => {
    await saveNote(draft("open", "First line"));
    // The other tab deletes the row straight in storage while this tab's editor stays open.
    await db().notes.update("open", { deleted: true });
    const saved = await saveNote(draft("open", "First line", "typed after it was trashed"), { expectedDoc: docOf("First line") });
    expect(saved?.id).not.toBe("open");
    expect(saved).toMatchObject({ title: "Recovered: First line", deleted: false });
    expect(saved?.text).toContain("typed after it was trashed");
    // The editor carries on with the new id, and its next save updates that note.
    const again = await saveNote(draft(saved!.id, "First line", "typed after it was trashed", "more"));
    expect(again?.id).toBe(saved!.id);
    expect((await getNote(saved!.id))?.text).toContain("more");
    expect((await listNotes()).map((x) => x.id)).toEqual([saved!.id]);
  });
});

describe("article notepads", () => {
  it("a new notepad is notepad:<docId> until one has been deleted", async () => {
    expect(newArticleNote("doc1")).toMatchObject({ id: "notepad:doc1", docId: "doc1" });
    expect(await getArticleNote("doc1")).toBeUndefined();
    const pad = newArticleNote("doc1");
    const saved = await saveNote({ id: pad.id, title: "Pad", doc: docOf("Pad"), text: "Pad", docId: "doc1" });
    expect(saved?.docId).toBe("doc1");
    expect((await getArticleNote("doc1"))?.id).toBe("notepad:doc1");
  });

  it("after the notepad is deleted, the next one gets a fresh id and its saves are kept", async () => {
    const first = newArticleNote("doc2");
    await saveNote({ id: first.id, title: "Old", doc: docOf("Old"), text: "Old", docId: "doc2" });
    await removeNote(first.id);
    expect(await getArticleNote("doc2")).toBeUndefined();
    const next = newArticleNote("doc2");
    expect(next.id).not.toBe(first.id);
    expect(next.docId).toBe("doc2");
    const saved = await saveNote({ id: next.id, title: "New", doc: docOf("New"), text: "New", docId: "doc2" });
    expect(saved).toMatchObject({ id: next.id, text: "New", docId: "doc2" });
    // The lookup is by docId, whatever the id.
    expect((await getArticleNote("doc2"))?.id).toBe(next.id);
    // Deleting that one too retires its id as well.
    await removeNote(next.id);
    expect(await getArticleNote("doc2")).toBeUndefined();
    const third = newArticleNote("doc2");
    expect(new Set([first.id, next.id, third.id]).size).toBe(3);
    expect(await saveNote({ id: third.id, title: "Third", doc: docOf("Third"), text: "Third", docId: "doc2" })).toMatchObject({ id: third.id });
  });

  it("an editor still holding the deleted notepad id keeps its text as a recovered note", async () => {
    const pad = newArticleNote("doc3");
    await saveNote({ id: pad.id, title: "Pad", doc: docOf("Pad"), text: "Pad", docId: "doc3" });
    await removeNote(pad.id);
    const saved = await saveNote({ id: pad.id, title: "Pad", doc: docOf("Pad", "more"), text: "Pad\nmore", docId: "doc3" });
    expect(saved?.id).not.toBe(pad.id);
    expect(saved?.text).toBe("Pad\nmore");
    expect((await getNote(saved!.id))?.deleted).toBe(false);
  });
});

describe("notes in backups", () => {
  it("round-trips notes, and newer notes here are kept", async () => {
    await saveNote(draft("a", "First note", "body"));
    await saveNote(draft("gone", "Deleted note"));
    await removeNote("gone");
    await pinNote("a", true);
    const before = await listNotes();
    const backup = JSON.parse(await (await exportAll()).text());
    expect(backup.notes.filter((x: any) => !x.deleted).map((x: any) => x.id)).toEqual(["a"]);

    setCurrentUser(`notes-restore-${n++}`);
    expect(await importAll(new File([JSON.stringify(backup)], "b.json"))).toEqual({ docs: 0, highlights: 0, notes: 1 });
    expect(await listNotes()).toEqual(before);
    expect(await outboxKeys()).toContain("notes:a");
    expect(await importAll(new File([JSON.stringify(backup)], "b.json"))).toEqual({ docs: 0, highlights: 0, notes: 0 });

    await tick();
    await saveNote(draft("a", "Edited after the backup"));
    await importAll(new File([JSON.stringify(backup)], "b.json"));
    expect((await getNote("a"))?.title).toBe("Edited after the backup");
  });

  it("imports an older backup that has no notes, and repairs odd rows", async () => {
    await saveNote(draft("mine", "Already here"));
    const backup = JSON.parse(await (await exportAll()).text());
    const { notes: _n, integrity: _integrity, ...old } = backup;
    expect(await importAll(new File([JSON.stringify(old)], "b.json"))).toEqual({ docs: 0, highlights: 0, notes: 0 });
    expect((await listNotes()).map((x) => x.title)).toEqual(["Already here"]);
    const malformed = { ...old, notes: [{ nope: true }, null] };
    await expect(importAll(new File([JSON.stringify(malformed)], "b.json"))).rejects.toThrow(/invalid notes/);
    const odd = { ...old, notes: [{ id: "odd", title: 5, updatedAt: 10 }] };
    expect(await importAll(new File([JSON.stringify(odd)], "b.json"))).toMatchObject({ notes: 1 });
    expect(await getNote("odd")).toMatchObject({ title: "", text: "", pinned: false, doc: { type: "doc" } });
  });

  it("adds the notes to the Markdown export, tables included", async () => {
    expect(await (await exportNotesMarkdown()).text()).not.toContain("# Notes");
    const doc = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Study plan" }] },
        { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [para("Read chapter 1")] }] },
        { type: "table", content: [
          { type: "tableRow", content: [{ type: "tableHeader", content: [para("Day")] }, { type: "tableHeader", content: [para("Topic")] }] },
          { type: "tableRow", content: [{ type: "tableCell", content: [para("Mon")] }, { type: "tableCell", content: [para("Memory")] }] },
        ] },
      ],
    };
    await saveNote({ id: "plan", title: "Study plan", doc, text: "Study plan\nRead chapter 1\nDay\tTopic\nMon\tMemory" });
    await saveNote(draft("gone", "Deleted note"));
    await removeNote("gone");
    const md = await (await exportNotesMarkdown()).text();
    expect(md).toContain("No highlights yet.");
    expect(md).toContain("# Notes\n\n## Study plan\n");
    expect(md).toContain("### Study plan"); // the note's own heading sits under its title
    expect(md).toContain("- [x] Read chapter 1");
    expect(md).toContain("| Day | Topic |\n| --- | --- |\n| Mon | Memory |");
    expect(md).not.toContain("Deleted note");
  });
});

describe("upgrading a library made before notes", () => {
  it("keeps items and folders and adds an empty notes table", async () => {
    const name = dbNameFor("old-notes-" + n++);
    const v2 = new Dexie(name);
    v2.version(1).stores({ docs: "id, sourceKey, addedAt, updatedAt", highlights: "id, docId, updatedAt", positions: "docId, updatedAt", settings: "key", outbox: "key, table", meta: "key" });
    v2.version(2).stores({ docs: "id, sourceKey, addedAt, updatedAt, folderId", folders: "id, parentId, updatedAt" });
    await v2.table("docs").put({ id: "old", title: "Old item", folderId: "f", addedAt: 1, updatedAt: 1, deleted: false });
    await v2.table("folders").put({ id: "f", name: "Psychology", parentId: "", created: 1, updatedAt: 1, deleted: false });
    v2.close();
    const v3 = new ReaderDB(name);
    expect((await v3.docs.get("old"))?.folderId).toBe("f");
    expect((await v3.folders.get("f"))?.name).toBe("Psychology");
    expect(await v3.notes.count()).toBe(0);
    await v3.notes.put({ id: "n", title: "T", doc: {}, text: "T", pinned: false, docId: "", tags: [], quotes: [], created: 1, updatedAt: 1, deleted: false });
    expect(await v3.notes.count()).toBe(1);
    v3.close();
  });

  it("a connection still open on the old version lets the upgrade through and keeps working", async () => {
    const name = dbNameFor("old-open-" + n++);
    const old = new Dexie(name);
    old.version(1).stores({ docs: "id, sourceKey, addedAt, updatedAt", highlights: "id, docId, updatedAt", positions: "docId, updatedAt", settings: "key", outbox: "key, table", meta: "key" });
    old.version(2).stores({ docs: "id, sourceKey, addedAt, updatedAt, folderId", folders: "id, parentId, updatedAt" });
    await old.table("docs").put({ id: "old", title: "Old item", folderId: "", addedAt: 1, updatedAt: 1, deleted: false });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // The old tab stays open while the new code opens the database.
    const next = new ReaderDB(name);
    expect(await next.notes.count()).toBe(0); // not blocked
    // …and the old tab's next read reopens by itself (on the newer database) instead of failing.
    expect((await old.table("docs").get("old"))?.title).toBe("Old item");
    warn.mockRestore();
    old.close();
    next.close();
  });
});

describe("reloadForUpgrade", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("does nothing outside a page", () => {
    expect(() => reloadForUpgrade()).not.toThrow();
  });

  it("reloads once, only after the tab is hidden", async () => {
    vi.useFakeTimers();
    try {
      const listeners = new Set<() => void>();
      const doc = { visibilityState: "visible", addEventListener: (_: string, f: () => void) => listeners.add(f), removeEventListener: (_: string, f: () => void) => listeners.delete(f) };
      const reload = vi.fn();
      const store = new Map<string, string>();
      vi.stubGlobal("document", doc);
      vi.stubGlobal("location", { reload });
      vi.stubGlobal("sessionStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
      reloadForUpgrade();
      reloadForUpgrade(); // a second upgrade notice doesn't plan a second reload
      vi.advanceTimersByTime(5000);
      expect(reload).not.toHaveBeenCalled(); // the person is looking at the tab
      expect(listeners.size).toBe(1);
      doc.visibilityState = "hidden";
      listeners.forEach((f) => f());
      vi.advanceTimersByTime(1400);
      expect(reload).not.toHaveBeenCalled(); // screens get a moment to save drafts
      vi.advanceTimersByTime(200);
      expect(reload).toHaveBeenCalledTimes(1);
      expect(listeners.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("a database upgraded by another tab", () => {
  it("fails writes with a clear 'reload' error instead of a VersionError", async () => {
    const id = `upgraded-${Date.now()}-${n++}`;
    setCurrentUser(id);
    await saveNote(draft("before", "Saved before the upgrade"));
    // A tab running newer code opens the same database at a higher version.
    const newer = new Dexie(dbNameFor(id));
    newer.version(1000).stores({ docs: "id", notes: "id" });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await newer.open();
    expect(db().outdated).toBe(true);
    await expect(saveNote(draft("after", "Typed after the upgrade"))).rejects.toThrow(/updated in another tab.*[Rr]eload/);
    warn.mockRestore();
    newer.close();
  });
});
