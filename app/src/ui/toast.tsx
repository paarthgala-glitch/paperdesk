import { useEffect, useState } from "react";

// One small message at a time, like the prototypes' Kit.toast. A warning stays longer (8 s), is announced
// at once (role="alert") and isn't replaced by an ordinary message straight away. A message sent before
// the Toaster has mounted (at start-up) is kept and shown when it does, if it hasn't run out.
type Msg = { text: string; warn: boolean; id: number };
const SHOW_MS = 2400, WARN_MS = 8000, WARN_HOLD_MS = 4500;
let listeners: ((m: Msg | null) => void)[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let warnUntil = 0;
let seq = 0;
let pending: { msg: Msg; until: number } | null = null;

export function toast(text: string, warn = false) {
  const now = Date.now();
  if (!warn && now < warnUntil) return;
  const ms = warn ? WARN_MS : SHOW_MS;
  if (warn) warnUntil = now + WARN_HOLD_MS;
  const m = { text, warn, id: ++seq };
  pending = listeners.length ? null : { msg: m, until: now + ms };
  listeners.forEach((f) => f(m));
  clearTimeout(timer);
  timer = setTimeout(() => { pending = null; listeners.forEach((f) => f(null)); }, ms);
}

export function Toaster() {
  const [msg, setMsg] = useState<Msg | null>(null);
  useEffect(() => {
    listeners.push(setMsg);
    if (pending && pending.until > Date.now()) setMsg(pending.msg);
    pending = null;
    return () => { listeners = listeners.filter((f) => f !== setMsg); };
  }, []);
  return (
    <>
      <div className={`toast${msg && !msg.warn ? " is-on" : ""}`} role="status" aria-live="polite">
        {msg && !msg.warn ? msg.text : ""}
      </div>
      {msg?.warn && <div key={msg.id} className="toast is-on warn" role="alert">{msg.text}</div>}
    </>
  );
}
