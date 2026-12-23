import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { startTestPostgres } from "../../scripts/test-postgres.mjs";
import { initializeDatabase, closeDatabases, takeDatabaseUsage, readDatabaseUsage } from "../../worker/postgres";
import { recordSpend, overview } from "../../worker/aiAccount";
import { handleRequest } from "../../worker";
import { ReaderDB } from "./db";
import { normalizeDoc, normalizeFolder, normalizeHighlight, normalizeNote, normalizePosition, queue } from "./repo";
import { synchronize, type Transport } from "./syncEngine";
import type { Page, SyncRequest } from "./syncProtocol";

let mac: ReaderDB, phone: ReaderDB, connection: string;
let cluster: Awaited<ReturnType<typeof startTestPostgres>>;
beforeAll(async () => { cluster = await startTestPostgres(); }, 30000);
afterAll(async () => { await cluster?.stop(); }, 30000);
const key = "test-only-" + "x".repeat(36);
const request = (input: unknown, auth = key, url = connection) => handleRequest(new Request("https://test.example/api/sync", {
  method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + auth }, body: JSON.stringify(input),
}), { READER_ACCESS_KEY: key, NEON_DATABASE_URL: url });
const send: Transport = async input => {
  const response = await request(input);
  if (!response.ok) throw new Error("Sync error " + response.status);
  return response.json();
};
beforeEach(async () => {
  connection = await cluster.createDatabase();
  await initializeDatabase(connection);
  mac = new ReaderDB(crypto.randomUUID());
  phone = new ReaderDB(crypto.randomUUID());
});
afterEach(async () => {
  await Promise.all([mac.delete(), phone.delete()]);
  await closeDatabases();
});
async function edit(d: ReaderDB, text: string, deleted = false) {
  const note = normalizeNote({ id: "abc", text, title: text, doc: { type: "doc", content: [{ type: "text", text }] }, updatedAt: Date.now(), deleted });
  await d.notes.put(note);
  await queue(d, "notes", note.id);
}
it("requires private access, checks request shape and refuses writes to another database", async () => {
  const input = { action: "pull", after: 0, library: "" };
  expect((await request(input, "")).status).toBe(401);
  expect((await request(input, "wrong")).status).toBe(401);
  expect((await request({ ...input, after: -1 })).status).toBe(400);
  expect((await request({ action: "push", library: "invalid", writes: [{}] })).status).toBe(400);
  expect((await request({ ...input, library: "other" })).status).toBe(409);
});
it("enrols existing unqueued data, then syncs both ways including deletes and restores", async () => {
  await mac.docs.put(normalizeDoc({ id: "d", title: "Black holes", html: "<p>Sun</p>", updatedAt: 1 }));
  await mac.folders.put(normalizeFolder({ id: "f", name: "Space", updatedAt: 2 }));
  await mac.highlights.put(normalizeHighlight({ id: "h", docId: "d", text: "Sun", updatedAt: 3 }));
  await mac.positions.put(normalizePosition({ docId: "d", offset: 10, updatedAt: 4 }));
  await synchronize(mac, send);
  await edit(phone, "offline");
  await synchronize(phone, send);
  expect((await phone.docs.get("d"))?.html).toBe("<p>Sun</p>");
  expect((await phone.highlights.get("h"))?.text).toBe("Sun");
  expect((await phone.folders.get("f"))?.name).toBe("Space");
  expect((await phone.positions.get("d"))?.offset).toBe(10);
  await synchronize(mac, send);
  expect((await mac.notes.get("abc"))?.text).toBe("offline");
  await edit(mac, "offline", true);
  await synchronize(mac, send);
  await synchronize(phone, send);
  expect((await phone.notes.get("abc"))?.deleted).toBe(true);
  await edit(phone, "restored");
  await synchronize(phone, send);
  await synchronize(mac, send);
  expect((await mac.notes.get("abc"))?.text).toBe("restored");
  expect(await mac.outbox.count()).toBe(0);
});
it("retains both concurrent note edits, including when a stale push races a remote write", async () => {
  await edit(mac, "start");
  await synchronize(mac, send);
  await synchronize(phone, send);
  await edit(mac, "Mac");
  await edit(phone, "Phone");
  let race = true;
  const result = await synchronize(phone, async input => {
    if (input.action === "push" && race) { race = false; await synchronize(mac, send); }
    return send(input);
  });
  expect(result.conflicts).toBe(1);
  expect((await phone.revisions.toArray())[0].row.text).toBe("Phone");
  await synchronize(mac, send);
  for (const d of [phone, mac]) expect((await d.notes.toArray()).map(n => n.text).sort()).toEqual(["Mac", "Phone"]);
});
it("preserves edits made during upload and recovers from a lost acknowledgement", async () => {
  await edit(mac, "original");
  await expect(synchronize(mac, async input => {
    const result = await send(input);
    if (input.action === "push") { await edit(mac, "newer"); throw new Error("connection lost"); }
    return result;
  })).rejects.toThrow("connection lost");
  expect(await mac.outbox.count()).toBe(1);
  await synchronize(mac, send);
  await synchronize(phone, send);
  expect(await phone.notes.count()).toBe(1);
  expect((await phone.notes.get("abc"))?.text).toBe("newer");
});
it("pages large libraries, never commits a corrupt page, and pins its server ID", async () => {
  await mac.notes.bulkPut(Array.from({ length: 85 }, (_, i) => normalizeNote({ id: String(i), text: "Page " + i, updatedAt: 1 })));
  await synchronize(mac, send);
  await expect(synchronize(phone, async (input: SyncRequest) => {
    const page = await send(input) as Page;
    page.changes[2].checksum = "0".repeat(64);
    return page;
  })).rejects.toThrow(/integrity/);
  expect(await phone.notes.count()).toBe(0);
  await synchronize(phone, send);
  expect(await phone.notes.count()).toBe(85);
  const other = await cluster.createDatabase();
  await initializeDatabase(other);
  await expect(synchronize(phone, async input => {
    const response = await request(input, key, other);
    if (response.status === 409) throw new Error("different library");
    return response.json();
  })).rejects.toThrow(/different library/);
});

it("claims daily allowances atomically across concurrent requests", async () => {
  const now = Date.UTC(2026, 1, 2);
  const results = await Promise.all(Array.from({ length: 12 }, () => takeDatabaseUsage(connection, "voice", 3, now)));
  expect(results.filter(n => n >= 0).sort()).toEqual([1, 2, 3]);
  expect(await readDatabaseUsage(connection, "2026-02-02")).toEqual({ voice: 3 });
  expect(await takeDatabaseUsage(connection, "voice", 3, now + 86400000)).toBe(1);
});

it("keeps shared AI spend and remaining credit consistent across concurrent devices", async () => {
  const env = { NEON_DATABASE_URL: connection };
  await overview(env, { creditCents: 100 });
  await Promise.all(Array.from({ length: 8 }, () => recordSpend(env, "gpt-transcribe", { usage: { seconds: 60 } })));
  await initializeDatabase(connection);
  const result = await overview(env);
  expect(result.credit?.nanos).toBe(964_000_000);
  expect(result.spend).toEqual([{ model: "gpt-transcribe", calls: 8, unpriced: 0, nanos: 36_000_000 }]);
});
