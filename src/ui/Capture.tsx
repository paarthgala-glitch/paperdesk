import { useCallback, useEffect, useRef, useState } from "react";
import { extractArticle, extractPasted, findBySource } from "./deps";
import { Icon } from "./icons";
import { messageFor } from "./errors";
import { DraftEditor, type Draft } from "./DraftEditor";
import { keyForLink, StatusLine } from "./Add";
import { acceptCapture, parseClipboardCapture, type CapturedPage } from "./capture-logic";
import { hrefFor, type Route } from "./router";
import type { Doc } from "../lib/types";

type Phase = "waiting" | "idle" | "working" | "preview";

const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };

export function Capture({ route }: { route: Route }) {
  const fromClipboard = route.params.get("from") === "clipboard";
  const hasOpener = typeof window !== "undefined" && !!window.opener && !fromClipboard;
  const [phase, setPhase] = useState<Phase>(hasOpener ? "waiting" : "idle");
  const [status, setStatus] = useState<{ text: string; err?: boolean; twin?: Doc } | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [manual, setManual] = useState("");
  const got = useRef(false);

  const take = useCallback(async (page: CapturedPage) => {
    setPhase("working");
    setStatus({ text: `Pulling out the article from ${hostOf(page.url) || "the page"}…` });
    try {
      const key = keyForLink(page.url);
      const known = key ? await findBySource(key).catch(() => undefined) : undefined;
      if (known) { setPhase("idle"); setStatus({ text: "", twin: known }); return; }
      const result = page.url ? await extractArticle(page.html, page.url) : await extractPasted(page.html);
      const full = { ...result, title: result.title || page.title, url: result.url || page.url };
      setDraft({ result: full, kind: "article", sourceKey: key, kick: `Captured · ${full.siteName || hostOf(full.url) || "your browser"}` });
      setStatus(null);
      setPhase("preview");
    } catch (err) {
      setPhase("idle");
      setStatus({ text: messageFor(err), err: true });
    }
  }, []);

  // Bookmarklet: say we're ready until the page arrives, and accept it only from the window that opened us.
  useEffect(() => {
    if (!hasOpener) return;
    const opener = window.opener as Window;
    const onMessage = (e: MessageEvent) => {
      if (got.current) return;
      const page = acceptCapture(e, opener);
      if (!page) return;
      got.current = true;
      clearInterval(ping);
      take(page);
    };
    window.addEventListener("message", onMessage);
    let tries = 0;
    const say = () => {
      try { opener.postMessage("reader-ready", "*"); } catch { /* the opener went away */ }
      if (++tries > 40) { clearInterval(ping); if (!got.current) { setPhase("idle"); setStatus({ text: "The page didn’t arrive. Some sites block this; copy the article and use Paste instead.", err: true }); } }
    };
    const ping = setInterval(say, 500);
    say();
    return () => { window.removeEventListener("message", onMessage); clearInterval(ping); };
  }, [hasOpener, take]);

  async function pasteCaptured() {
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      setStatus({ text: "Paperdesk wasn’t allowed to read the clipboard. Long-press the box below, choose Paste, then press Use this page.", err: true });
      return;
    }
    const page = parseClipboardCapture(text);
    if (!page) { setStatus({ text: "The clipboard doesn’t hold a captured page. Run the Save to Paperdesk shortcut (or the bookmarklet) again, then come back here.", err: true }); return; }
    take(page);
  }

  function submitManual() {
    const page = parseClipboardCapture(manual);
    if (!page) { setStatus({ text: "That doesn’t look like a captured page.", err: true }); return; }
    take(page);
  }

  return (
    <main className="wrap page capture">
      <h1>Capture from my browser</h1>
      {phase === "waiting" && <p className="lead">Waiting for the page from your other window…</p>}
      {phase === "working" && <p className="lead">Got the page. Pulling out the article…</p>}
      {phase === "idle" && (
        <>
          <p className="lead">
            {fromClipboard
              ? "Your Shortcut copied the page. Press Paste captured page to bring it in."
              : "Bring in the page you’re looking at in your browser, even on sites that block Paperdesk’s own download. Set it up once in Settings."}
          </p>
          <div className="card panel">
            <div className="row">
              <button className="btn primary" type="button" onClick={pasteCaptured}><Icon name="copy" />Paste captured page</button>
              <a className="btn ghost" href={hrefFor.settings() + "?section=capture"}>How to set it up</a>
            </div>
            <details className="manual">
              <summary>Pasting blocked? Paste it here instead</summary>
              <textarea rows={4} value={manual} onChange={(e) => setManual(e.target.value)} aria-label="Captured page" placeholder="Long-press and choose Paste" />
              <button className="btn" type="button" onClick={submitManual} disabled={!manual.trim()}>Use this page</button>
            </details>
          </div>
        </>
      )}
      <StatusLine status={status} />
      {draft && phase === "preview" && <DraftEditor draft={draft} onDiscard={() => { setDraft(null); setPhase("idle"); }} />}
    </main>
  );
}
