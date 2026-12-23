import { useEffect, useRef, useState } from "react";
import { db, type DictationDraft } from "../lib/db";
import { useLive } from "../lib/useLive";
import { startRecording, saveAudioFile, transcribeDraft, voiceProblem } from "../lib/dictation";
import { saveNote } from "../lib/repo";
import { downloadBlob } from "./download";
import { toast } from "./toast";

export function Dictation({ noteId, onInsert, onBusy }: { onBusy?: (busy: boolean) => void; noteId: string; onInsert(text: string): Promise<void> }) {
  const [state, setState] = useState<"idle" | "starting" | "recording" | "transcribing">("idle");
  useEffect(() => { onBusy?.(state !== "idle"); }, [state, onBusy]);
  const [error, setError] = useState(""); const [seconds, setSeconds] = useState(0);
  const recorder = useRef<{ stop(): void } | null>(null); const file = useRef<HTMLInputElement>(null);
  const active = useRef(true); const insert = useRef(onInsert); insert.current = onInsert;
  useEffect(() => {
    active.current = true;
    return () => {
      const recording = !!recorder.current; // closing the note, or opening Saved recordings, ends the take
      active.current = false; recorder.current?.stop();
      if (recording) toast("Recording stopped. It was saved in Recovery, under Saved recordings.");
    };
  }, []);
  useEffect(() => {
    if (state !== "recording") return;
    setSeconds(0); const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [state]);
  const fail = (e: unknown) => { if (active.current) { setError(voiceProblem(e)); setState("idle"); } };
  async function transcribe(draft: DictationDraft) {
    if (!active.current) return; // Closing a note stops recording and leaves its draft in Recovery.
    setState("transcribing");
    try {
      const result = await transcribeDraft(draft.id);
      if (active.current) { await insert.current(result.text); toast("Transcript added to your note. A recording copy is kept in Recovery."); }
    } catch (e) { fail(e); }
    finally { if (active.current) setState("idle"); }
  }
  async function record() {
    setError(""); setState("starting");
    try {
      const control = await startRecording(noteId, { onStopped: (draft) => { recorder.current = null; void transcribe(draft); }, onError: fail });
      recorder.current = control;
      if (!active.current) control.stop(); else setState("recording");
    } catch (e) { fail(e); }
  }
  return <div className="dictation-bar">
    <div className="row">
      {state === "recording" ? <button className="btn sm" type="button" onClick={() => recorder.current?.stop()}>Stop and transcribe · {seconds}s</button>
        : <button className="btn sm" type="button" disabled={state !== "idle"} onClick={() => void record()}>{state === "starting" ? "Opening microphone…" : state === "transcribing" ? "Transcribing…" : "Dictate"}</button>}
      <button className="btn ghost sm" type="button" disabled={state !== "idle"} onClick={() => file.current?.click()}>Upload audio</button>
      <a className="small" href="#/recovery">Saved recordings</a>
    </div>
    <p className="muted small" role="status">{state === "recording" ? "Listening. Recording stops at 2 minutes or 1 MB." : "OpenAI transcribes your audio when you stop or upload a file."}</p>
    {error && <p className="status err" role="alert">{error} <a href="#/recovery">Open saved recordings</a></p>}
    <input ref={file} type="file" accept=".webm,.mp4,.m4a,.mp3,.ogg,.wav,.flac" hidden onChange={(e) => {
      const selected = e.target.files?.[0]; e.target.value = "";
      if (selected) { setState("transcribing"); setError(""); void saveAudioFile(selected, noteId).then(transcribe).catch(fail); }
    }} />
  </div>;
}

function AudioPreview({ audio }: { audio: Blob }) {
  const [url, setUrl] = useState("");
  useEffect(() => { const value = URL.createObjectURL(audio); setUrl(value); return () => URL.revokeObjectURL(value); }, [audio]);
  return <audio controls preload="none" src={url} aria-label="Saved voice recording" />;
}

export function DictationRecovery() {
  const drafts = useLive(() => db().dictations.orderBy("createdAt").reverse().toArray(), [], []);
  const [busy, setBusy] = useState(""); const [error, setError] = useState("");
  async function run(id: string, work: () => Promise<void>) {
    setBusy(id); setError(""); try { await work(); } catch (e) { setError(voiceProblem(e)); } finally { setBusy(""); }
  }
  return <section className="card panel"><h2>Voice recordings</h2>
    <p className="muted">Recordings and their transcript copies stay on this device until you remove them. Download audio separately; library backups include saved notes, not these audio files. Review transcripts for recognition mistakes.</p>
    {error && <p className="status err" role="alert">{error}</p>}
    {!drafts.length ? <p>No saved voice recordings.</p> : <ul className="recovery-list">{drafts.map((draft) => <li key={draft.id}><div>
      <b>{new Date(draft.createdAt).toLocaleString()}</b>
      {draft.noteId && <p><a href={`#/notes/${encodeURIComponent(draft.noteId)}`}>Open source note</a></p>}
      <AudioPreview audio={draft.audio} />
      {draft.error && <p className="status err">{draft.error}</p>}
      {draft.text && <p className="voice-transcript">{draft.text}</p>}
      <div className="row wrap">
        {!draft.text && <button className="btn sm" disabled={!!busy} onClick={() => void run(draft.id, async () => { await transcribeDraft(draft.id); })}>{busy === draft.id ? "Transcribing…" : "Retry transcription"}</button>}
        {draft.text && <button className="btn sm" disabled={!!busy} onClick={() => void run(draft.id, async () => {
          // Literal paragraphs: dictated markup must never become HTML or commands.
          const text = draft.text; const doc = { type: "doc", content: text.split(/\n+/).map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] })) };
          const note = await saveNote({ id: crypto.randomUUID(), title: "Recovered voice note", text, doc });
          if (note) { toast("Transcript saved as a note"); location.hash = `#/notes/${encodeURIComponent(note.id)}`; }
        })}>Save transcript as a new note</button>}
        <button className="btn ghost sm" onClick={() => { const type = draft.audio.type.split(";")[0]; const ext = type.includes("mp4") ? "mp4" : type.includes("mpeg") ? "mp3" : type.includes("wav") ? "wav" : type.includes("ogg") ? "ogg" : type.includes("flac") ? "flac" : type.includes("m4a") ? "m4a" : "webm"; downloadBlob(draft.audio, `paperdesk-voice-${draft.createdAt}.${ext}`); }}>Download audio</button>
        <button className="btn ghost sm" disabled={!!busy} onClick={() => { if (confirm("Remove this recording and its transcript copy from this device? Saved notes stay in your library.")) void run(draft.id, async () => { await db().dictations.delete(draft.id); }); }}>Remove recording</button>
      </div>
    </div></li>)}</ul>}
  </section>;
}
