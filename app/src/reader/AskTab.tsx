// Ask AI about the article (side panel). Quick or Deeper, the selected passage as a quote, streaming,
// the engine and model shown on every answer, sources as links, "Search the web", Clip to note,
// follow-ups and Stop. Errors are said in plain English with the way forward; an answer is only ever
// what the AI really sent (nothing canned, nothing made up).
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Doc } from "../lib/types";
import { askAi, AiError, copyForChatGpt, engineName, useAiSettings, useAiUsage, type AiErrorCode, type AiModel, type AiResult, type AiTask } from "../lib/ai";
import { short } from "./kit";
import { Icon } from "./shared";

export interface Passage { text: string; section?: string }
/** A question sent from elsewhere (goal card, highlight popover): asked as soon as it arrives. */
export interface AskRequest { n: number; prompt: string; task: AiTask; passage?: Passage | null }

interface Turn {
  id: number;
  question: string;
  task: AiTask;
  passage?: Passage | null;
  model: AiModel;
  web: boolean;
  engine?: "openai";
  state: "asking" | "done" | "stopped" | "error";
  text: string;
  result?: AiResult;
  error?: { code: AiErrorCode; message: string };
}

/** The article text sent as context (the server trims further if it must). */
const ARTICLE_MAX = 100_000;
const SETTINGS_HREF = "#/settings";

interface Props {
  doc: Doc;
  articleText(): string;
  passage: Passage | null;
  onClearPassage(): void;
  request: AskRequest | null;
  clip(md: string): Promise<void>;
  toast(m: string): void;
  /** Builds the notepad Markdown for an answer. */
  clipText(input: { question: string; quote?: string; answer: string; sources: { title: string; url: string }[]; modelName: string }): string;
}

export function AskTab({ doc, articleText, passage, onClearPassage, request, clip, toast, clipText }: Props) {
  const ai = useAiSettings();
  const usage = useAiUsage();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [model, setModel] = useState<AiModel>(ai.model);
  const [web, setWeb] = useState(false);
  const running = useRef<AbortController | null>(null);
  const ids = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const busy = turns.some((t) => t.state === "asking");
  const lastTurn = turns[turns.length - 1];

  useEffect(() => setModel(ai.model), [ai.model]);
  useEffect(() => () => running.current?.abort(), []);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: "nearest" }); }, [turns.length]);

  const patch = (id: number, p: Partial<Turn>) => setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t)));

  async function ask(question: string, opts: { task?: AiTask; passage?: Passage | null; model?: AiModel; web?: boolean; engine?: "openai" } = {}) {
    const q = question.trim();
    if (!q) return;
    if (busy) { toast("Wait for the current answer"); return; }
    const task = opts.task ?? "ask";
    const quote = opts.passage === undefined ? passage : opts.passage;
    const m = opts.model ?? model;
    const w = opts.web ?? web;
    const id = ++ids.current;
    // Follow-ups carry the conversation so far (finished answers only).
    const history = turnsRef.current.filter((t) => t.state === "done" && t.result).flatMap((t) => [
      { role: "user" as const, text: t.passage ? `${t.question}\n\n(About this passage: “${short(t.passage.text, 400)}”)` : t.question },
      { role: "assistant" as const, text: t.result!.text },
    ]);
    setTurns((ts) => [...ts, { id, question: q, task, passage: quote, model: m, web: w, engine: opts.engine, state: "asking", text: "" }]);
    setDraft("");
    if (quote && opts.passage === undefined) onClearPassage();
    const ctl = new AbortController();
    running.current = ctl;
    const context = [{ label: "Article", title: doc.title || "Untitled", text: articleText().slice(0, ARTICLE_MAX) }];
    if (quote) context.push({ label: "Selected passage", title: quote.section || "", text: quote.text });
    if (task === "goal" && doc.goal) context.push({ label: "My reading goal", title: "", text: doc.goal });
    try {
      const result = await askAi({ task, prompt: q, context, history, model: m, web: w, signal: ctl.signal, ...(opts.engine ? { engine: opts.engine } : {}) }, (soFar) => {
        if (!ctl.signal.aborted) patch(id, { text: soFar });
      });
      if (!ctl.signal.aborted) patch(id, { state: "done", text: result.text, result });
    } catch (e) {
      if (ctl.signal.aborted || (e instanceof Error && e.name === "AbortError")) patch(id, { state: "stopped" });
      else if (e instanceof AiError) patch(id, { state: "error", text: "", error: { code: e.code, message: e.message } });
      else patch(id, { state: "error", text: "", error: { code: "server", message: e instanceof Error ? e.message : "" } });
    } finally {
      if (running.current === ctl) running.current = null;
    }
  }

  // A question sent from the goal card or a highlight.
  const lastReq = useRef(0);
  useEffect(() => {
    if (!request || request.n === lastReq.current) return;
    lastReq.current = request.n;
    void ask(request.prompt, { task: request.task, passage: request.passage ?? null });
  }, [request]); // eslint-disable-line react-hooks/exhaustive-deps

  const retry = (t: Turn, p: { model?: AiModel; engine?: "openai" } = {}) =>
    void ask(t.question, { task: t.task, passage: t.passage ?? null, model: p.model ?? t.model, web: t.web, engine: p.engine ?? t.engine });

  const copyChatGpt = () => {
    copyForChatGpt({ title: doc.title || "Untitled", url: doc.url || undefined, text: articleText(), question: draft.trim() || undefined }).then(
      () => toast("Copied for ChatGPT. Paste it into ChatGPT or Codex."),
      (e) => toast(e instanceof Error && e.message ? e.message : "Copy blocked by the browser"),
    );
  };

  const suggestions: [string, string, AiTask][] = [];
  if (passage) suggestions.push(["Explain this passage", "Explain this passage in plain words.", "ask"]);
  suggestions.push(["Summarise", "Summarise this article in a few short paragraphs.", "ask"], ["Key points", "List the key points of this article.", "goal"]);
  if (doc.goal) suggestions.push(["Am I on track?", `Am I on track for my goal: ${doc.goal}`, "goal"]);

  return (
    <div className="rp-ask">
      {!ai.enabled && (
        <div className="rp-state" role="status">
          <b>AI is switched off</b>
          Paperdesk won’t send anything to an AI while it’s off. <a href={SETTINGS_HREF}>Turn it on in Settings</a>, or use Copy for ChatGPT below.
        </div>
      )}
      {ai.enabled && !ai.available && ai.engine === "openai" && !turns.length && (
        <p className="rp-hint">If AI isn’t set up on Paperdesk’s server yet, asking will say so. Copy for ChatGPT always works.</p>
      )}

      {turns.length === 0 && (
        <>
          <p className="rp-label">Ask about this article</p>
          <p className="rp-empty">Answers come from {model === "deeper" ? "the Deeper model" : "the Quick model"}{web ? ", with a web search" : ""}, using this article{passage ? " and the passage you picked" : ""}. Sources are linked when there are any.</p>
        </>
      )}

      {/* Only this short line is announced: the streaming answer itself is not a live region. */}
      <p className="sr-only" role="status" aria-live="polite">{lastTurn ? STATE_NOTE[lastTurn.state] : ""}</p>
      <ol className="rp-turns">
        {turns.map((t) => (
          <li key={t.id} className={`rp-turn is-${t.state}`}>
            <p className="rp-q"><span className="sr-only">You asked: </span>{t.question}</p>
            {t.passage && <p className="rp-quote">“{short(t.passage.text, 240)}”</p>}
            {t.state === "asking" && !t.text && <p className="rp-wait" role="status">{t.web ? "Searching the web and thinking…" : "Thinking…"}</p>}
            {t.text && t.state !== "error" && <Answer text={t.text} />}
            {t.state === "stopped" && <p className="rp-meta">Stopped{t.text ? ": this answer is unfinished" : ""}.</p>}
            {t.state === "error" && t.error && <ErrorBox error={t.error} usage={usage} onRetry={() => retry(t)} />}
            {t.state === "done" && t.result && (
              <>
                {t.result.incomplete && <p className="rp-meta">The answer hit its length limit and was cut short.</p>}
                {t.result.sources.length > 0 && (
                  <div className="rp-sources">
                    <p className="rp-label">Sources</p>
                    <ul>{t.result.sources.filter((s) => /^https?:\/\//i.test(s.url)).map((s, i) => <li key={i}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}<Icon name="external" /></a></li>)}</ul>
                  </div>
                )}
                <p className="rp-meta rp-engine">{t.result.modelName} · {engineName(t.result.engine)}{t.web ? " · web search" : ""}</p>
                <div className="rp-actions">
                  <button className="kit-btn" onClick={() => {
                    const md = clipText({ question: t.question, quote: t.passage?.text, answer: t.result!.text, sources: t.result!.sources, modelName: t.result!.modelName });
                    clip(md).then(() => toast("Clipped to your notepad"), () => toast("Couldn’t clip to the notepad"));
                  }}><Icon name="clip" />Clip to note</button>
                  <button className="kit-btn" onClick={() => {
                    const p = navigator.clipboard?.writeText(t.result!.text);
                    if (p) p.then(() => toast("Answer copied"), () => toast("Copy blocked by the browser")); else toast("Copy blocked by the browser");
                  }}><Icon name="copy" />Copy</button>
                  {t.model === "quick" && <button className="kit-btn" disabled={busy} onClick={() => retry(t, { model: "deeper" })}><Icon name="sparkles" />Ask Deeper</button>}
                </div>
              </>
            )}
          </li>
        ))}
      </ol>
      <div ref={endRef} />

      <form className="rp-composer" onSubmit={(e) => { e.preventDefault(); void ask(draft); }}>
        {passage && (
          <div className="rp-passage">
            <span>About: “{short(passage.text, 140)}”</span>
            <button type="button" className="kit-btn" aria-label="Don’t use this passage" onClick={onClearPassage}><Icon name="x" /></button>
          </div>
        )}
        {turns.length === 0 && ai.enabled && (
          <div className="rp-chips">
            {suggestions.map(([label, prompt, task]) => (
              <button key={label} type="button" className="rp-chip" disabled={busy} onClick={() => void ask(prompt, { task })}>{label}</button>
            ))}
          </div>
        )}
        <label className="sr-only" htmlFor="rp-ask-input">Your question</label>
        <textarea
          id="rp-ask-input"
          ref={inputRef}
          rows={2}
          value={draft}
          placeholder={turns.length ? "Ask a follow-up…" : "Ask about this article…"}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(draft); } }}
        />
        <div className="rp-controls">
          <div className="rp-seg" role="group" aria-label="Model">
            <button type="button" aria-pressed={model === "quick"} onClick={() => setModel("quick")}>Quick</button>
            <button type="button" aria-pressed={model === "deeper"} onClick={() => setModel("deeper")}>Deeper</button>
          </div>
          <button type="button" className="rp-toggle" aria-pressed={web} onClick={() => setWeb((w) => !w)} title="Uses a web search (counts toward the daily web limit)"><Icon name="globe" />Search the web</button>
          <span className="kit-spacer" />
          {busy ? (
            <button type="button" className="kit-btn" onClick={() => running.current?.abort()}><Icon name="stop" />Stop</button>
          ) : (
            <button type="submit" className="kit-btn primary" disabled={!draft.trim()}><Icon name="send" />Ask</button>
          )}
        </div>
        <div className="rp-foot">
          {usage && <span className="rp-meta" title="Today's use">Today: Quick {usage.quick.used}/{usage.quick.limit} · Deeper {usage.deeper.used}/{usage.deeper.limit} · Web {usage.web.used}/{usage.web.limit}</span>}
          <span className="kit-spacer" />
          <button type="button" className="kit-btn" onClick={copyChatGpt} title="Copies the article (and your question) to paste into ChatGPT on your own plan"><Icon name="copy" />Copy for ChatGPT</button>
        </div>
      </form>
    </div>
  );
}

// Only the codes the current server answers with (worker/aiErrors.ts). Older helper/pairing codes in the AiErrorCode type
// are treated as "server".
const STATE_NOTE: Record<Turn["state"], string> = { asking: "Answering…", done: "Answer ready.", stopped: "Stopped.", error: "That didn’t work." };
const ERRORS: Partial<Record<AiErrorCode, string>> & { server: string } = {
  off: "AI is switched off",
  "not-set-up": "AI isn’t set up yet",
  limit: "You’ve reached today’s limit",
  unauthorized: "API access needed",
  network: "Couldn’t reach Paperdesk’s server",
  "too-long": "That’s too long to send",
  server: "Something went wrong",
};
const DETAIL: Partial<Record<AiErrorCode, string>> & { server: string } = {
  off: "Nothing was sent.",
  "not-set-up": "Paperdesk’s server has no OpenAI key yet, so nothing was sent. Copy for ChatGPT still works.",
  limit: "The daily limits keep the bill small. They reset tomorrow.",
  unauthorized: "Open your private Paperdesk setup link, or paste its key in Settings under Private API access. The local app at localhost needs no link.",
  network: "Check your internet connection and try again.",
  "too-long": "Pick a shorter passage, or ask a narrower question.",
  server: "Try again in a moment.",
};

function ErrorBox({ error, usage, onRetry }: { error: { code: AiErrorCode; message: string }; usage: ReturnType<typeof useAiUsage>; onRetry(): void }) {
  const code: AiErrorCode = ERRORS[error.code] ? error.code : "server";
  let action: ReactNode = null;
  if (code === "off" || code === "not-set-up") action = <a className="kit-btn" href={SETTINGS_HREF}>Open Settings</a>;
  else if (code === "unauthorized") action = <a className="kit-btn" href="#/settings?section=devices">API access settings</a>;
  else if (code === "network" || code === "server") action = <button className="kit-btn" onClick={onRetry}>Try again</button>;
  const detail = error.message && error.message !== ERRORS[code] ? error.message : DETAIL[code] ?? DETAIL.server;
  return (
    <div className="rp-state is-error" role="alert">
      <b>{ERRORS[code] ?? ERRORS.server}</b>
      {detail}
      {code === "limit" && usage && (
        <span className="rp-meta" style={{ display: "block" }}>Today: Quick {usage.quick.used} of {usage.quick.limit} · Deeper {usage.deeper.used} of {usage.deeper.limit} · Web {usage.web.used} of {usage.web.limit}</span>
      )}
      {action && <div className="rp-actions">{action}</div>}
    </div>
  );
}

/** The answer as paragraphs and lists, with **bold**. Plain text only: nothing from the answer becomes HTML. */
export function Answer({ text }: { text: string }) {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return (
    <div className="rp-answer">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-*•]|\d+[.)])\s+/.test(l))) {
          const ordered = /^\s*\d/.test(lines[0]);
          const items = lines.map((l, k) => <li key={k}>{inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ""))}</li>);
          return ordered ? <ol key={i}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        if (/^#{1,4}\s/.test(b)) return <p key={i} className="rp-h">{inline(b.replace(/^#{1,4}\s+/, ""))}</p>;
        return <p key={i}>{lines.map((l, k) => <span key={k}>{k > 0 && <br />}{inline(l)}</span>)}</p>;
      })}
    </div>
  );
}
function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (/^\*\*[^*]+\*\*$/.test(part) ? <b key={i}>{part.slice(2, -2)}</b> : part));
}
