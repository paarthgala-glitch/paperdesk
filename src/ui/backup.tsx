// The full backup download, and the reminder in the library when the last one is getting old.
import { useEffect, useState } from "react";
import { exportAll } from "./deps";
import { downloadBlob, stamp } from "./download";
import { messageFor } from "./errors";
import { Icon } from "./icons";
import { KEYS, lastExport, markExported, prefs } from "./prefs";
import { toast } from "./toast";

const DAY = 86_400_000;
/** A backup older than this is worth a reminder. */
export const BACKUP_DUE_DAYS = 7;
/** "Later" hides the reminder for this long. */
export const BACKUP_SNOOZE_DAYS = 2;
const EXPORTED = "reader:exported";

export const ago = (t: number) => {
  if (!t) return "never";
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400);
  return `${d} day${d === 1 ? "" : "s"} ago`;
};

/** Downloads everything as one file and remembers when. */
export async function downloadBackup(): Promise<void> {
  downloadBlob(await exportAll(), `paperdesk-backup-${stamp()}.json`);
  markExported();
  window.dispatchEvent(new Event(EXPORTED));
  toast("Backup downloaded");
}

/** When this browser last downloaded a full backup (0: never). */
export function useLastExport(): number {
  const [last, setLast] = useState(lastExport);
  useEffect(() => {
    const read = () => setLast(lastExport());
    window.addEventListener(EXPORTED, read);
    window.addEventListener("storage", read);
    return () => { window.removeEventListener(EXPORTED, read); window.removeEventListener("storage", read); };
  }, []);
  return last;
}

/** Due when something here has gone unsaved to a file for a week: `oldest` is when the first item was added. */
export function backupDue(last: number, oldest: number, snoozedUntil: number, now = Date.now()): boolean {
  if (!oldest || now < snoozedUntil) return false;
  return now - (last || oldest) > BACKUP_DUE_DAYS * DAY;
}

export function BackupReminder({ oldest }: { oldest: number }) {
  const last = useLastExport();
  const [snoozed, setSnoozed] = useState(() => Number(prefs.get(KEYS.backupLater)) || 0);
  const [busy, setBusy] = useState(false);
  if (!backupDue(last, oldest, snoozed)) return null;
  const later = () => { const until = Date.now() + BACKUP_SNOOZE_DAYS * DAY; prefs.set(KEYS.backupLater, String(until)); setSnoozed(until); };
  const now = async () => {
    setBusy(true);
    try { await downloadBackup(); } catch (e) { toast(messageFor(e), true); } finally { setBusy(false); }
  };
  return (
    <section className="card banner" aria-label="Backup reminder">
      <Icon name="download" />
      <p><b>{last ? `Your last backup was ${ago(last)}.` : "You haven’t backed up this library yet."}</b> Keep a separate copy even when sync is on.</p>
      <button className="btn primary" type="button" disabled={busy} onClick={() => void now()}>{busy ? "Preparing…" : "Export now"}</button>
      <button className="btn ghost" type="button" onClick={later}>Later</button>
    </section>
  );
}
