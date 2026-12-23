import type { RefObject } from "react";
import { docToMarkdown, fileNameFor } from "../lib/notesMarkdown";
import type { NotesEditorHandle } from "./NotesEditor";
import { downloadBlob } from "./download";
import { toast } from "./toast";

/** Shown when autosave has given up: the text is still on screen, so offer ways to keep it. */
export function SaveFailed({ editor, className = "note-failed" }: { editor: RefObject<NotesEditorHandle | null>; className?: string }) {
  const markdown = () => {
    const c = editor.current?.current();
    if (!c) return { md: "", title: "" };
    return { md: docToMarkdown(c.doc as never) || c.text, title: c.title };
  };
  async function copy() {
    const { md } = markdown();
    if (!md) { toast("This note is empty."); return; }
    try { await navigator.clipboard.writeText(md); toast("Note text copied"); }
    catch { toast("Copying isn’t allowed here. Use Download instead.", true); }
  }
  function download() {
    const { md, title } = markdown();
    if (!md) { toast("This note is empty."); return; }
    downloadBlob(new Blob([md], { type: "text/markdown;charset=utf-8" }), `${fileNameFor(title)}.md`);
  }
  async function again() {
    try { await editor.current?.flush(); } catch { /* the status shows the result */ }
  }
  return (
    <div className={className} role="alert">
      <span>This note couldn’t be saved on this device. Keep this page open and copy or download it so nothing is lost.</span>
      <button type="button" className="btn sm" onClick={() => void copy()}>Copy note text</button>
      <button type="button" className="btn sm" onClick={download}>Download .md</button>
      <button type="button" className="btn ghost sm" onClick={() => void again()}>Try saving again</button>
    </div>
  );
}
