import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, it, expect, beforeEach } from "vitest";
import { db, dbNameFor, ReaderDB, setCurrentUser } from "./db";
import { buildTree, checkFolderName, countItems, flatten, pathLabel, subtree } from "./folders";
import { createFolder, getDoc, listDocs, listFolders, moveDocs, moveFolder, removeDoc, removeFolder, renameFolder, saveDoc, type NewDoc } from "./repo";
import { exportAll, exportNotesMarkdown, importAll } from "./exporter";
import type { Folder } from "./types";

const F = (id: string, name: string, parentId = "", over: Partial<Folder> = {}): Folder => ({ id, name, parentId, created: 1, updatedAt: 1, deleted: false, ...over });

describe("folder tree", () => {
  it("nests, sorts by name (numbers in order) and gives paths", () => {
    const t = buildTree([F("p", "Psychology"), F("e", "Education"), F("a", "Attachment", "p"), F("w2", "Week 10", "e"), F("w1", "Week 9", "e")]);
    expect(t.children.get("")).toEqual(["e", "p"]);
    expect(t.children.get("e")).toEqual(["w1", "w2"]);
    expect(pathLabel(t, "a")).toBe("Psychology / Attachment");
    expect([...subtree(t, "e")].sort()).toEqual(["e", "w1", "w2"]);
    expect(flatten(t).map((r) => `${r.depth}:${r.folder.name}`)).toEqual(["0:Education", "1:Week 9", "1:Week 10", "0:Psychology", "1:Attachment"]);
  });

  it("puts folders whose parent is gone at the top, and breaks loops", () => {
    const t = buildTree([F("a", "A", "gone"), F("x", "X", "y"), F("y", "Y", "x"), F("d", "Deleted", "", { deleted: true }), F("k", "Kid", "d")]);
    expect(t.parentOf.get("a")).toBe("");
    expect(t.parentOf.get("k")).toBe("");
    expect(t.byId.has("d")).toBe(false);
    // x and y pointed at each other: x (the smaller id) goes to the top, y stays inside it.
    expect(t.parentOf.get("x")).toBe("");
    expect(t.parentOf.get("y")).toBe("x");
    expect(pathLabel(t, "y")).toBe("X / Y");
  });

  it("counts items including everything in folders inside", () => {
    const t = buildTree([F("p", "P"), F("a", "A", "p")]);
    const c = countItems(t, [{ folderId: "p" }, { folderId: "a" }, { folderId: "a" }, { folderId: "" }, { folderId: "gone" }]);
    expect(c.get("p")).toBe(3);
    expect(c.get("a")).toBe(2);
    expect(c.get("")).toBe(2); // in no folder, or in one that's gone
  });

  it("checks names", () => {
    expect(checkFolderName("  Psych   notes ")).toEqual({ name: "Psych notes" });
    expect(checkFolderName("   ")).toHaveProperty("error");
    expect(checkFolderName("x".repeat(81))).toHaveProperty("error");
  });
});

let n = 0;
beforeEach(() => setCurrentUser(`folders-${Date.now()}-${n++}`));
const doc = (over: Partial<NewDoc> = {}): NewDoc => ({
  kind: "article", title: "T", author: "", siteName: "", url: "", sourceKey: "", html: "<p>x</p>", text: "x", words: 1,
  leadImage: "", published: "", summary: "", genre: "General", tags: [], userSet: {}, previewOnly: false, extractor: "test", ...over,
});
const outbox = async () => (await db().outbox.toArray()).map((e) => e.key.split(":")[0]).sort();

describe("folders in the library", () => {
  it("creates nested folders, refuses duplicate names beside each other, and renames", async () => {
    const psych = await createFolder("Psychology");
    const att = await createFolder("Attachment", psych.id);
    await expect(createFolder("psychology")).rejects.toThrow("already a folder");
    await createFolder("Attachment"); // same name, different place: fine
    await expect(createFolder("X", "missing")).rejects.toThrow("isn’t there");
    await expect(createFolder("  ")).rejects.toThrow("name");
    await renameFolder(att.id, "Attachment theory");
    expect((await listFolders()).map((f) => f.name)).toEqual(["Attachment", "Attachment theory", "Psychology"]);
    expect(await outbox()).toEqual(["folders", "folders", "folders"]);
  });

  it("moves folders but never inside themselves", async () => {
    const a = await createFolder("A");
    const b = await createFolder("B", a.id);
    const c = await createFolder("C");
    await expect(moveFolder(a.id, b.id)).rejects.toThrow("inside itself");
    await expect(moveFolder(a.id, a.id)).rejects.toThrow("inside itself");
    await moveFolder(c.id, b.id);
    const t = buildTree(await listFolders());
    expect(pathLabel(t, c.id)).toBe("A / B / C");
    await moveFolder(c.id, "");
    expect(buildTree(await listFolders()).parentOf.get(c.id)).toBe("");
  });

  it("files items, and new saves can go straight into a folder", async () => {
    const f = await createFolder("Education");
    const d1 = await saveDoc(doc({ title: "One" }));
    const d2 = await saveDoc(doc({ title: "Two", folderId: f.id }));
    expect(d1.folderId).toBe("");
    expect(d2.folderId).toBe(f.id);
    expect(await moveDocs([d1.id, d2.id], f.id)).toBe(1);
    expect((await getDoc(d1.id))?.folderId).toBe(f.id);
    await expect(moveDocs([d1.id], "missing")).rejects.toThrow();
    expect(await moveDocs([d1.id], "")).toBe(1);
    expect((await getDoc(d1.id))?.folderId).toBe("");
  });

  it("a removed item that's added again goes back to its folder", async () => {
    const f = await createFolder("Reading");
    const d = await saveDoc(doc({ sourceKey: "url:a", folderId: f.id }));
    await removeDoc(d.id);
    const again = await saveDoc(doc({ sourceKey: "url:a" }));
    expect(again.id).toBe(d.id);
    expect(again.folderId).toBe(f.id);
  });

  it("deleting a folder keeps everything: items and folders move up a level", async () => {
    const top = await createFolder("Psychology");
    const mid = await createFolder("Social", top.id);
    const kid = await createFolder("Groups", mid.id);
    await createFolder("Groups", top.id); // a name clash once "Groups" moves up
    const d = await saveDoc(doc({ folderId: mid.id }));
    expect(await removeFolder(mid.id)).toEqual({ items: 1, folders: 1 });
    expect((await getDoc(d.id))?.folderId).toBe(top.id);
    const t = buildTree(await listFolders());
    expect(t.byId.has(mid.id)).toBe(false);
    expect(t.parentOf.get(kid.id)).toBe(top.id);
    expect(t.byId.get(kid.id)?.name).toBe("Groups (2)");
    expect((await listDocs()).length).toBe(1);
  });

  it("backs up folders and restores them", async () => {
    const f = await createFolder("Education");
    await saveDoc(doc({ title: "Lesson", folderId: f.id }));
    const backup = JSON.parse(await (await exportAll()).text());
    expect(backup.folders.map((x: Folder) => x.name)).toEqual(["Education"]);
    setCurrentUser(`restore-${n++}`);
    expect(await importAll(new File([JSON.stringify(backup)], "b.json"))).toEqual({ docs: 1, highlights: 0, notes: 0 });
    expect((await listFolders()).map((x) => x.name)).toEqual(["Education"]);
    expect((await listDocs())[0].folderId).toBe(f.id);
    // An older backup without folders still imports.
    setCurrentUser(`restore-${n++}`);
    const { folders: _f, integrity: _integrity, ...old } = backup;
    expect(await importAll(new File([JSON.stringify(old)], "b.json"))).toEqual({ docs: 1, highlights: 0, notes: 0 });
  });

  it("names the folder in the notes export", async () => {
    const p = await createFolder("Psychology");
    const a = await createFolder("Attachment", p.id);
    const d = await saveDoc(doc({ title: "Bonds", folderId: a.id }));
    await (await import("./repo")).putHighlight({ id: "h", docId: d.id, color: "yellow", note: "", start: 0, end: 1, text: "x", prefix: "", suffix: "", created: 1, updatedAt: 0, deleted: false });
    expect(await (await exportNotesMarkdown()).text()).toContain("Folder: Psychology / Attachment");
  });
});

describe("upgrading a library made before folders", () => {
  it("keeps every item and puts it in no folder", async () => {
    const name = dbNameFor("old-" + n++);
    const v1 = new Dexie(name);
    v1.version(1).stores({ docs: "id, sourceKey, addedAt, updatedAt", highlights: "id, docId, updatedAt", positions: "docId, updatedAt", settings: "key", outbox: "key, table", meta: "key" });
    await v1.table("docs").put({ id: "old", title: "Old item", addedAt: 1, updatedAt: 1, deleted: false });
    v1.close();
    const v2 = new ReaderDB(name);
    expect((await v2.docs.get("old"))?.folderId).toBe("");
    expect(await v2.folders.count()).toBe(0);
    v2.close();
  });
});
