import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, setCurrentUser } from "./db";
import { getDoc, getNote, putHighlight, removeDoc, saveDoc, saveNote } from "./repo";
import { listTrash, restoreFromTrash } from "./trash";
import { createRecoverySnapshot, listRevisions, restoreRevision } from "./recovery";
import { exportAll, importAll } from "./exporter";
import { packRow, unpackRow } from "./wire";
const docOf = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const note = (text: string) => ({ id: "note", title: text, text, doc: docOf(text) });
beforeEach(() => setCurrentUser(`reliability-${crypto.randomUUID()}`));
describe("recoverable personal data", () => {
  it("restores the full article and keeps its highlights when removed", async () => {
    const doc = await saveDoc({ kind: "article", title: "An article", html: "<p>Keep all of this</p>", text: "Keep all of this", words: 4, author: "", siteName: "", url: "", sourceKey: "", leadImage: "", published: "", summary: "", genre: "", tags: [], userSet: {}, previewOnly: false, extractor: "test" });
    await putHighlight({ id: "hl", docId: doc.id, text: "Keep", color: "mint", note: "My thought", start: 0, end: 4, prefix: "", suffix: " all", created: 1, updatedAt: 0, deleted: false });
    await removeDoc(doc.id); expect(await getDoc(doc.id)).toBeUndefined(); expect((await listTrash())[0].canRestore).toBe(true);
    await restoreFromTrash("docs", doc.id); expect((await getDoc(doc.id))?.html).toBe("<p>Keep all of this</p>"); expect((await db().highlights.get("hl"))?.note).toBe("My thought");
  });
  it("keeps earlier note content and restores without losing the version it replaces", async () => {
    await saveNote(note("First")); await saveNote(note("Second"));
    const versions = await listRevisions("notes", "note"); expect(versions[0].row.text).toBe("First");
    await restoreRevision(versions[0].id); expect((await getNote("note"))?.text).toBe("First");
    expect((await listRevisions("notes", "note")).some((r) => r.row.text === "Second")).toBe(true);
  });
  it("preserves an open editor's stale draft in a recovered note", async () => {
    await saveNote(note("Base")); await saveNote(note("From another device"));
    const saved = await saveNote(note("My open draft"), { expectedDoc: docOf("Base") });
    expect(saved?.id).not.toBe("note"); expect(saved?.text).toBe("My open draft"); expect((await getNote("note"))?.text).toBe("From another device");
  });
  it("detects a corrupted backup before changing the library", async () => {
    await saveNote(note("Keep this")); const data = JSON.parse(await (await exportAll()).text()); data.notes[0].text = "Tampered";
    await expect(importAll(new File([JSON.stringify(data)], "backup.json"))).rejects.toThrow(/integrity check/);
    expect((await getNote("note"))?.text).toBe("Keep this");
  });
  it("round-trips note history and Trash in the full backup", async () => {
    await saveNote(note("First")); await saveNote(note("Second"));
    await db().notes.update("note", { deleted: true }); const backup = await exportAll();
    setCurrentUser(`restore-${crypto.randomUUID()}`); await importAll(new File([backup], "backup.json"));
    expect((await listTrash()).some((r) => r.id === "note")).toBe(true); expect((await listRevisions("notes", "note"))[0].row.text).toBe("First");
    await restoreFromTrash("notes", "note"); expect((await getNote("note"))?.text).toBe("Second");
  });
  it("keeps at most five recent snapshots without changing the current library", async () => {
    for (let i = 0; i < 7; i++) { await saveNote(note(`Snapshot data ${i}`)); await createRecoverySnapshot(true); }
    expect(await db().snapshots.count()).toBe(5); expect((await getNote("note"))?.text).toBe("Snapshot data 6");
    const snapshot = await db().snapshots.orderBy("createdAt").last(); expect(JSON.parse(snapshot!.json).notes[0].text).toBe("Snapshot data 6");
    // Nothing changed since: another forced snapshot is not a new copy.
    await createRecoverySnapshot(true); expect(await db().snapshots.count()).toBe(5);
  });
  it("compresses large Unicode readings and rejects damaged transfers", async () => {
    const row = { id: "book", text: "नमस्ते 🌍 Read and write. ".repeat(20_000), updatedAt: 1 };
    const packed = await packRow(row); expect(packed.payload.length).toBeLessThan(30_000); expect(await unpackRow(packed)).toEqual(row);
    await expect(unpackRow({ ...packed, checksum: "0".repeat(64) })).rejects.toThrow(/integrity/);
  });
});
