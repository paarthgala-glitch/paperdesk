import { useEffect, useRef, useState } from "react";
import { textModels, textRoles, voiceModels, type AiOverview, type AiPreferences } from "../lib/aiCatalog";
import { apiFetch, isLocalReader, useApiKey } from "../lib/workspace";
import { refreshUsage } from "../lib/ai";

const labels = { quick: "Quick", deeper: "Deeper", web: "Web search", classify: "Article sorting" };
const models = [...textModels, ...voiceModels];
function money(nanos: number) {
  if (nanos > 0 && nanos < 100_000) return "<$0.0001";
  return (nanos / 1e9).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 });
}
const usd = (cents: number | null) => cents === null ? "" : String(cents / 100);
const cents = (value: string) => value === "" ? null : Math.round(Number(value) * 100);
const amount = { type: "number", min: 0, max: 1_000_000, step: "0.01", inputMode: "decimal" } as const;

function Spending({ data }: { data: AiOverview }) {
  const { credit, spend, month, preferences } = data;
  const total = spend.reduce((sum, item) => sum + item.nanos, 0);
  const missing = spend.reduce((sum, item) => sum + item.unpriced, 0);
  const left = preferences.budgetCents === null ? null : preferences.budgetCents * 10_000_000 - total;
  const period = new Date(month + "-01T00:00:00Z").toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
  return <>
    <div className="ai-totals">
      <div>Spent in {period}<strong>{missing && total === 0 ? "Unknown" : money(total)}</strong></div>
      <div>{left !== null && left < 0 ? "Over budget" : "Budget left"}<strong>{left === null ? "Unset" : money(Math.abs(left))}</strong></div>
      <div>Estimated credit<strong>{credit ? money(credit.nanos) : "Unset"}</strong></div>
    </div>
    {spend.map(r => <div className="ai-line" key={r.model}>
      <span>{models.find(m => m.id === r.model)?.name ?? r.model} · {r.calls} {r.calls === 1 ? "call" : "calls"}</span>
      <span>{r.unpriced === r.calls ? "Unknown" : money(r.nanos)}</span>
    </div>)}
    {!!(missing || credit?.unpriced) && <p className="warn-note">Incomplete estimate. {missing} calls this month{credit ? " and " + credit.unpriced + " since your balance update" : ""} lack pricing or usage data.</p>}
    <p className="muted">Estimates cover this server’s recorded calls at standard rates. Monthly totals reset on the first day at midnight UTC. Budgets track spending without blocking requests.</p>
    <p><a href="https://platform.openai.com/usage" target="_blank" rel="noreferrer">OpenAI usage</a> · <a href="https://platform.openai.com/settings/organization/billing/overview" target="_blank" rel="noreferrer">Check actual balance</a></p>
  </>;
}

export function AiControls() {
  const key = useApiKey();
  if (!isLocalReader() && !key) return <p className="warn-note"><a href="#/settings?section=devices">Connect this device in Sync</a> with your private Paperdesk key to manage AI.</p>;
  return <Account key={key ? "hosted" : "local"} />;
}

function Account() {
  const [data, setData] = useState<AiOverview>();
  const [changes, setChanges] = useState<Partial<AiPreferences>>({});
  const [balance, setBalance] = useState("");
  const [budget, setBudget] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const pending = useRef<AbortController | null>(null);

  async function request(update?: AiPreferences | { creditCents: number | null }) {
    if (pending.current) return;
    const controller = pending.current = new AbortController();
    setBusy(true); setSaved(""); setError("");
    try {
      const response = await apiFetch("/api/ai/settings", {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        ...(update && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(update) }),
      });
      if (!response.ok) throw new Error();
      const result: AiOverview = await response.json();
      if (!result.preferences || !Array.isArray(result.spend) || controller.signal.aborted) throw new Error();
      setData(result);
      if (update && "creditCents" in update) {
        setBalance(""); setSaved("Balance updated.");
      } else if (update) {
        setChanges({}); setBudget(undefined); setSaved("Models and budget saved.");
      }
    } catch {
      if (!controller.signal.aborted) setError(update ? "Couldn’t confirm the save. Refresh to check your settings." : "Couldn’t refresh AI settings. Check the server connection and try again.");
    } finally {
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }
  useEffect(() => {
    const refresh = () => { void request(); void refreshUsage(); };
    refresh();
    window.addEventListener("focus", refresh);
    return () => { window.removeEventListener("focus", refresh); pending.current?.abort(); pending.current = null; };
  }, []);
  const prefs = data && { ...data.preferences, ...changes };
  return <div className="set-row col ai-panel">
    <div className="ai-line">
      <b>OpenAI spending estimates</b>
      <button className="btn" type="button" disabled={busy} onClick={() => { void request(); void refreshUsage(); }}>Refresh</button>
    </div>
    {busy && !data && <p role="status">Loading AI settings…</p>}
    {error && <p role="alert" className="warn-note">{error}</p>}
    {saved && <p role="status">{saved}</p>}
    {data && prefs && <>
      <Spending data={data} />
      <details className="adv">
        <summary>{data.credit ? "Update credit balance" : "Set starting credit balance"}</summary>
        <p className="muted">Enter your current OpenAI balance. Paperdesk subtracts future estimated costs. Update it after top-ups, credit expiry or use in other apps.</p>
        {data.credit && <p>Last set {new Date(data.credit.updated).toLocaleString()}</p>}
        <form className="ai-credit" onSubmit={event => { event.preventDefault(); void request({ creditCents: cents(balance) }); }}>
          <label className="field">Current balance (USD)<input {...amount} required value={balance} disabled={busy} onChange={e => setBalance(e.target.value)} /></label>
          <button className="btn" disabled={busy}>Update balance</button>
          {data.credit && <button type="button" className="btn ghost" disabled={busy} onClick={() => void request({ creditCents: null })}>Clear balance</button>}
        </form>
      </details>
      <div><b>Models and monthly budget</b>
        <p className="muted">{data.configured ? "OpenAI key configured on the server." : "Paperdesk needs the OpenAI key. Set OPENAI_API_KEY in " + (isLocalReader() ? ".env.local and restart." : "Railway Variables and redeploy.")} Changes apply to all devices on this server.</p>
      </div>
      <form onSubmit={e => { e.preventDefault(); void request({ ...prefs, budgetCents: budget === undefined ? prefs.budgetCents : cents(budget) }); }}>
        <fieldset disabled={busy} className="ai-fields">
          {textRoles.map(role => <label className="field" key={role}>{labels[role]}
            <select value={prefs[role]} onChange={e => setChanges({ ...changes, [role]: e.target.value })}>
              {textModels.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select></label>)}
          <label className="field">Voice dictation
            <select value={prefs.voice} onChange={e => setChanges({ ...changes, voice: e.target.value as AiPreferences["voice"] })}>
              <option value="default">Default · {data.defaultVoice}</option>
              {voiceModels.map(m => <option key={m.id} value={m.id}>{m.name}{m.id !== "gpt-transcribe" && " (legacy)"}</option>)}
            </select>
          </label>
          <label className="field">Monthly budget (USD)<input {...amount} placeholder="Optional" value={budget ?? usd(prefs.budgetCents)} onChange={e => setBudget(e.target.value)} /></label>
        </fieldset>
        <p className="muted">Web search includes free-copy summaries. Sorting counts toward Quick. Sol and Astra use at least low thinking effort.</p>
        <details className="adv">
          <summary>Compare model prices</summary>
          <p className="muted">Per million tokens in USD. Standard cache writes cost 1.25× the input rate. Web searches add $0.01 per tool call.</p>
          {textModels.map(m => <p key={m.id}>{m.name} · ${m.input} input · ${m.cached} cached · ${m.output} output</p>)}
          {voiceModels.map(m => <p key={m.id}>{m.name} · {"minute" in m ? "$" + m.minute + " per minute" : "$" + m.audio + " audio · $" + m.input + " text input · $" + m.output + " output"}</p>)}
          <p><a href="https://developers.openai.com/api/docs/pricing" rel="noreferrer" target="_blank">OpenAI pricing</a></p>
        </details>
        <button type="submit" className="btn primary" disabled={busy || (!Object.keys(changes).length && budget === undefined)}>Save models and budget</button>
      </form>
    </>}
  </div>;
}
