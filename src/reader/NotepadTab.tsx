// The article's notepad (first tab of the side panel). One per article; it is stored only once
// something is typed or dropped in. Quote cards and saving come from the Notes editor's handle.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
// (The editor saves the note with its docId and the ids of the quote cards in it.)
import type { Doc, Highlight, Note } from "../lib/types";
import { getArticleNote, newArticleNote } from "../lib/repo";
import { NotesEditor, type NotesEditorHandle } from "../ui/NotesEditor";
import type { SaveStatus } from "../lib/notesAutosave";
import { SaveFailed } from "../ui/SaveFailed";
import { Icon } from "./shared";
import "../ui/notes.css";

export interface NotepadApi {
  /** Drop a quote card for the highlight (To notepad). */
  quote(h: Highlight): Promise<void>;
  /** All of the article's highlights, in reading order, with their short notes. */
  quoteAll(hs: Highlight[]): Promise<void>;
  /** Insert Markdown (Clip to note). */
  clip(md: string): Promise<void>;
  /** The note id ("" until loaded). */
  id(): string;
}

const STATUS: Record<SaveStatus, string> = { idle: "", pending: "Editing…", saving: "Saving…", saved: "Saved on this device", error: "Couldn’t save yet, trying again", failed: "Not saved" };

export const NotepadTab = forwardRef<NotepadApi, { doc: Doc; highlights: Highlight[]; toast(m: string): void }>(function NotepadTab({ doc, highlights, toast }, ref) {
  const [note, setNote] = useState<Note | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [words, setWords] = useState(0);
  const editor = useRef<NotesEditorHandle | null>(null);
  const stored = useRef(false);
  const noteRef = useRef<Note | null>(null);
  noteRef.current = note;
  // Actions asked for before the editor is ready wait here.
  const waiting = useRef<((h: NotesEditorHandle) => void)[]>([]);

  useEffect(() => {
    let live = true;
    stored.current = false;
    getArticleNote(doc.id).then(
      (n) => { if (!live) return; stored.current = !!n; setNote(n ?? newArticleNote(doc.id)); },
      () => { if (live) setNote(newArticleNote(doc.id)); },
    );
    return () => { live = false; };
  }, [doc.id]);

  const withEditor = useCallback((fn: (h: NotesEditorHandle) => void) => {
    if (editor.current) fn(editor.current);
    else waiting.current.push(fn);
  }, []);
  const onHandle = useCallback((h: NotesEditorHandle | null) => {
    editor.current = h;
    if (h) waiting.current.splice(0).forEach((fn) => fn(h));
  }, []);

  const source = { title: doc.title || "Untitled", docId: doc.id };
  const api: NotepadApi = {
    // The editor stores the note with its article and the quoted highlight ids; saving now updates the "In notes" marker at once.
    quote: (h) => new Promise<void>((done, fail) => withEditor((ed) => { ed.insertQuote(h, source); stored.current = true; ed.flush().then(done, fail); })),
    quoteAll: (hs) => new Promise<void>((done) => withEditor((ed) => {
      const list = [...hs].filter((h) => !h.deleted).sort((a, b) => a.start - b.start);
      if (!list.length) { done(); return; }
      ed.insertHighlights(list, source);
      stored.current = true;
      ed.flush().then(done, done);
    })),
    clip: (md) => new Promise<void>((done, fail) => withEditor((ed) => { ed.insertMarkdown(md); stored.current = true; ed.flush().then(done, fail); })),
    id: () => noteRef.current?.id ?? "",
  };
  useImperativeHandle(ref, () => api);

  if (!note) return <p className="rp-empty" aria-busy="true">Opening your notepad…</p>;
  return (
    <div className="rp-notepad">
      <div className="rp-np-head">
        <span className="rp-np-status" aria-live="polite">{STATUS[status] || (stored.current ? "Saved on this device" : "Starts when you type")}{words ? ` · ${words} ${words === 1 ? "word" : "words"}` : ""}</span>
        <button
          type="button"
          className="kit-btn"
          disabled={!highlights.length}
          title={highlights.length ? "Adds every highlight in reading order, with its note" : "No highlights yet"}
          onClick={() => { void api.quoteAll(highlights).then(() => toast(`${highlights.length} ${highlights.length === 1 ? "highlight" : "highlights"} added to your notepad`)); }}
        >
          <Icon name="notepad" />Insert my highlights
        </button>
      </div>
      {status === "failed" ? <div className="ui"><SaveFailed editor={editor} className="note-failed rp-np-failed" /></div> : null}
      <div className="ui rp-np-editor">
        <NotesEditor
          key={note.id}
          note={note}
          handle={onHandle}
          onWords={setWords}
          onStatus={(s) => { setStatus(s); if (s === "saved") stored.current = true; }}
        />
      </div>
    </div>
  );
});

/** Plain text of an AI answer for the notepad, with its question, passage and sources. */
export function clipMarkdown(input: { question: string; quote?: string; answer: string; sources: { title: string; url: string }[]; modelName: string }): string {
  const parts = [`**Ask AI:** ${input.question}`];
  if (input.quote) parts.push(`> ${input.quote.replace(/\s+/g, " ").trim()}`);
  parts.push(input.answer.trim());
  if (input.sources.length) parts.push("Sources: " + input.sources.map((s) => `[${s.title || s.url}](${s.url})`).join(", "));
  parts.push(`*${input.modelName || "AI"}, ${new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}*`);
  return parts.join("\n\n");
}
