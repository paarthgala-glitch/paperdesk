// The AI parts of a note: the preview card (Insert / Replace / Discard / Deeper) and the "Ask this note" chat.
// AI text is shown through markdownToDoc and React elements, never as HTML.
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { markdownToDoc, type PMNode } from "../lib/notesMarkdown";
import { aiProblem, isAbort, type AiContextPart, type AiProblem } from "./notesAi";
import * as nd from "./notesDeps";
import { Icon } from "./icons";

// ── AI through deps, tolerant of test stand-ins that don't have it ──
type AskFn = (req: Record<string, unknown>, onText?: (soFar: string) => void) => Promise<{ text: string; sources?: { title: string; url: string }[]; modelName?: string }>;
function pick<T>(name: string): T | undefined {
  try { return (nd as Record<string, unknown>)[name] as T | undefined; } catch { return undefined; }
}
export function ask(req: Record<string, unknown>, onText?: (soFar: string) => void) {
  const fn = pick<AskFn>("askAi");
  if (typeof fn !== "function") return Promise.reject(Object.assign(new Error("AI isn’t available in this version of Paperdesk."), { code: "not-set-up" }));
  return fn(req, onText);
}
const useAiSettingsHook = pick<() => { enabled?: boolean } | null | undefined>("useAiSettings");
/** True unless AI is switched off in Settings. */
export const useAiOn: () => boolean = typeof useAiSettingsHook === "function" ? () => useAiSettingsHook()?.enabled !== false : () => false;

// ── Markdown preview ──
function inlineEls(nodes: PMNode[] | undefined): ReactNode[] {
  return (nodes || []).map((n, i) => {
    if (n.type === "hardBreak") return <br key={i} />;
    let el: ReactNode = n.text || "";
    for (const m of n.marks || []) {
      if (m.type === "bold") el = <strong>{el}</strong>;
      else if (m.type === "italic") el = <em>{el}</em>;
      else if (m.type === "strike") el = <s>{el}</s>;
      else if (m.type === "underline") el = <u>{el}</u>;
      else if (m.type === "highlight") el = <mark>{el}</mark>;
      else if (m.type === "code") el = <code>{el}</code>;
      else if (m.type === "link") el = <a href={String(m.attrs?.href || "")} target={String(m.attrs?.href || "").startsWith("#") ? undefined : "_blank"} rel="noopener noreferrer">{el}</a>;
    }
    return <Fragment key={i}>{el}</Fragment>;
  });
}

function blockEls(nodes: PMNode[] | undefined): ReactNode[] {
  return (nodes || []).map((n, i) => {
    const k = n.content;
    switch (n.type) {
      case "paragraph": return <p key={i}>{inlineEls(k)}</p>;
      case "heading": { const H = (`h${Math.min(3, Number(n.attrs?.level) || 1) + 1}`) as "h2"; return <H key={i}>{inlineEls(k)}</H>; }
      case "bulletList": return <ul key={i}>{(k || []).map((li, j) => <li key={j}>{blockEls(li.content)}</li>)}</ul>;
      case "orderedList": return <ol key={i} start={Number(n.attrs?.start) || 1}>{(k || []).map((li, j) => <li key={j}>{blockEls(li.content)}</li>)}</ol>;
      case "taskList": return <ul key={i} className="task">{(k || []).map((li, j) => <li key={j}><input type="checkbox" disabled checked={!!li.attrs?.checked} aria-label={li.attrs?.checked ? "Done" : "To do"} />{blockEls(li.content)}</li>)}</ul>;
      case "blockquote": return <blockquote key={i}>{blockEls(k)}</blockquote>;
      case "codeBlock": return <pre key={i}><code>{(k || []).map((t) => t.text).join("")}</code></pre>;
      case "horizontalRule": return <hr key={i} />;
      case "table": return (
        <div key={i} className="tableWrapper"><table><tbody>{(k || []).map((r, j) => <tr key={j}>{(r.content || []).map((c, x) => (c.type === "tableHeader" ? <th key={x}>{blockEls(c.content)}</th> : <td key={x}>{blockEls(c.content)}</td>))}</tr>)}</tbody></table></div>
      );
      case "collapsible": return <details key={i} open><summary>{inlineEls(k?.[0]?.content)}</summary>{blockEls(k?.[1]?.content)}</details>;
      case "quoteCard": return <blockquote key={i}>{String(n.attrs?.text || "")}</blockquote>;
      default: return <Fragment key={i}>{blockEls(k)}</Fragment>;
    }
  });
}

export function MarkdownPreview({ md }: { md: string }) {
  return <div className="note-ai-md">{blockEls(markdownToDoc(md).content)}</div>;
}

// ── The preview card ──
export interface AiRunView {
  label: string;
  status: "streaming" | "done" | "error" | "stopped";
  text: string;
  problem?: AiProblem;
  modelName?: string;
  model?: "quick" | "deeper";
  /** Replace is offered (there was a selection). */
  canReplace: boolean;
  /** Replace is the main button (rewrites); otherwise Insert is. */
  replaceFirst: boolean;
  /** "Suggest title and tags": one "Use these" button instead of Insert / Replace. */
  titleTags?: { title: string; tags: string[] } | null;
}

export function AiCard(props: {
  run: AiRunView;
  onInsert: () => void;
  onReplace: () => void;
  onDiscard: () => void;
  onDeeper: () => void;
  onStop: () => void;
  onRetry: (engine?: "openai") => void;
}) {
  const { run } = props;
  const busy = run.status === "streaming";
  const has = !!run.text.trim();
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => { card.current?.focus({ preventScroll: true }); }, []);
  const insert = <button key="i" className={`btn sm${!run.replaceFirst ? " primary" : ""}`} type="button" onClick={props.onInsert} disabled={!has}>Insert</button>;
  const replace = run.canReplace ? <button key="r" className={`btn sm${run.replaceFirst ? " primary" : ""}`} type="button" onClick={props.onReplace} disabled={!has}>Replace</button> : null;
  return (
    <section className="note-ai-card" aria-label={`AI: ${run.label}`} ref={card} tabIndex={-1}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); props.onDiscard(); } }}>
      <header>
        <Icon name="sparkles" />
        <b>{run.label}</b>
        <span className="note-ai-model">{run.model === "deeper" ? "Deeper" : "Quick"}{run.modelName ? ` · ${run.modelName}` : ""}</span>
        <button className="btn ghost sm note-ai-x" type="button" aria-label="Discard" onClick={props.onDiscard}><Icon name="x" /></button>
      </header>
      <div className="note-ai-body" aria-live="polite" aria-busy={busy}>
        {run.status === "error" ? (
          <p className="note-ai-err" role="alert">{run.problem?.message || "Something went wrong."}</p>
        ) : run.titleTags && run.status === "done" ? (
          <dl className="note-ai-tt">
            <dt>Title</dt><dd>{run.titleTags.title || "(none suggested)"}</dd>
            <dt>Tags</dt><dd>{run.titleTags.tags.length ? run.titleTags.tags.map((t) => <span key={t} className="note-tag">{t}</span>) : "(none suggested)"}</dd>
          </dl>
        ) : has ? (
          <MarkdownPreview md={run.text} />
        ) : (
          <p className="note-ai-wait">{busy ? "Writing…" : "Nothing came back."}</p>
        )}
        {run.status === "stopped" ? <p className="note-ai-hint">Stopped. You can still insert what arrived.</p> : null}
      </div>
      <footer>
        {busy ? (
          <button className="btn sm" type="button" onClick={props.onStop}>Stop</button>
        ) : run.status === "error" ? (
          <>
            {run.problem?.useOpenAi ? <button className="btn sm primary" type="button" onClick={() => props.onRetry("openai")}>Use OpenAI key instead</button> : null}
            {run.problem?.retry ? <button className="btn sm" type="button" onClick={() => props.onRetry()}>Try again</button> : null}
            <button className="btn sm" type="button" onClick={props.onDiscard}>Discard</button>
          </>
        ) : (
          <>
            {run.titleTags ? (
              <button className="btn sm primary" type="button" onClick={props.onInsert} disabled={!run.titleTags.title && !run.titleTags.tags.length}>Use these</button>
            ) : run.replaceFirst ? [replace, insert] : [insert, replace]}
            <button className="btn sm" type="button" onClick={props.onDiscard}>Discard</button>
            {run.model !== "deeper" ? <button className="btn ghost sm" type="button" onClick={props.onDeeper} title="Run again on the Deeper model">Deeper</button> : null}
          </>
        )}
      </footer>
    </section>
  );
}

// ── Ask this note ──
interface Msg { role: "user" | "assistant"; text: string; status?: "streaming" | "done" | "error"; problem?: AiProblem; modelName?: string; sources?: { title: string; url: string }[] }

export function AskPanel(props: {
  /** The note's title and Markdown right now. */
  getNote: () => { title: string; markdown: string };
  /** The article, for an article's notepad. */
  getArticle?: () => Promise<{ title: string; text: string } | null>;
  onInsert?: (md: string) => void;
  onClose: () => void;
}) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const ctrl = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const busy = msgs.some((m) => m.status === "streaming");
  useEffect(() => { input.current?.focus({ preventScroll: true }); return () => ctrl.current?.abort(); }, []);
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs]);

  async function send(question: string, history: Msg[], engine?: "openai") {
    const text = question.trim();
    if (!text || busy) return;
    const { title, markdown } = props.getNote();
    const context: AiContextPart[] = [{ label: "Note", title, text: markdown.slice(0, 40_000) || "(The note is empty.)" }];
    try {
      const art = props.getArticle ? await props.getArticle() : null;
      if (art?.text.trim()) context.push({ label: "The article this note belongs to", title: art.title, text: art.text.slice(0, 60_000) });
    } catch { /* answer from the note alone */ }
    const past = history.filter((m) => m.status !== "error" && m.text.trim()).map((m) => ({ role: m.role, text: m.text }));
    const base = [...history, { role: "user" as const, text }];
    setMsgs([...base, { role: "assistant", text: "", status: "streaming" }]);
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    const set = (m: Partial<Msg>) => setMsgs((all) => (ctrl.current === c ? [...all.slice(0, -1), { ...all[all.length - 1], ...m }] : all));
    try {
      const res = await ask({
        task: "ask-note",
        prompt: `${text}\n\nAnswer only from the note${context.length > 1 ? " and its article" : ""} given as context. If the answer isn't there, say so plainly.`,
        context, history: past, engine, signal: c.signal,
      }, (soFar) => set({ text: soFar }));
      if (!res.text.trim()) set({ status: "error", text: "", problem: { message: "The AI sent back nothing. Try again.", retry: true, useOpenAi: false } });
      else set({ status: "done", text: res.text, modelName: res.modelName, sources: res.sources });
    } catch (e) {
      if (isAbort(e)) set({ status: "done" });
      else set({ status: "error", problem: aiProblem(e) });
    }
  }

  function retry(engine?: "openai") {
    // Ask the last question again.
    const lastUser = [...msgs].reverse().findIndex((m) => m.role === "user");
    if (lastUser < 0) return;
    const at = msgs.length - 1 - lastUser;
    void send(msgs[at].text, msgs.slice(0, at), engine);
  }

  return (
    <aside className="note-ask" aria-label="Ask this note">
      <header className="note-ask-head">
        <Icon name="sparkles" />
        <b>Ask this note</b>
        <button className="btn ghost sm" type="button" aria-label="Close Ask this note" onClick={props.onClose}><Icon name="x" /></button>
      </header>
      <div className="note-ask-list" ref={list}>
        {!msgs.length ? <p className="note-ask-hint">Ask a question about this note{props.getArticle ? " and its article" : ""}. Answers come only from {props.getArticle ? "them" : "it"}.</p> : null}
        {msgs.map((m, i) => (
          <div key={i} className={`note-ask-msg ${m.role}`}>
            {m.role === "user" ? <p>{m.text}</p> : m.status === "error" ? (
              <div role="alert">
                <p className="note-ai-err">{m.problem?.message}</p>
                <p className="note-ask-acts">
                  {m.problem?.useOpenAi ? <button className="btn sm primary" type="button" onClick={() => retry("openai")}>Use OpenAI key instead</button> : null}
                  {m.problem?.retry ? <button className="btn sm" type="button" onClick={() => retry()}>Try again</button> : null}
                </p>
              </div>
            ) : (
              <>
                {m.text ? <MarkdownPreview md={m.text} /> : <p className="note-ai-wait">Thinking…</p>}
                {m.sources?.length ? <p className="note-ask-src">{m.sources.map((s, j) => <a key={j} href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}</a>)}</p> : null}
                {m.status === "done" && m.text.trim() ? (
                  <p className="note-ask-acts">
                    {m.modelName ? <span className="note-ai-model">{m.modelName}</span> : null}
                    {props.onInsert ? <button className="btn sm" type="button" onClick={() => props.onInsert!(m.text)}>Add to note</button> : null}
                  </p>
                ) : null}
              </>
            )}
          </div>
        ))}
      </div>
      <form className="note-ask-form" onSubmit={(e) => { e.preventDefault(); const t = q; setQ(""); void send(t, msgs); }}>
        <textarea ref={input} rows={2} value={q} placeholder="Ask about this note…" aria-label="Your question"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
        {busy ? <button className="btn sm" type="button" onClick={() => ctrl.current?.abort()}>Stop</button> : <button className="btn sm primary" type="submit" disabled={!q.trim()}>Ask</button>}
      </form>
    </aside>
  );
}
