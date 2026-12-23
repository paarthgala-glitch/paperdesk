import { ReaderError } from "../types";

// Tracking parameters dropped from links: utm_*, fbclid, gclid, mc_* (Mailchimp) and ref (plus ref_src/ref_url).
// Everything else stays, in its original order, so WordPress-style "?p=123" links keep working.
const TRACKING = /^(utm_.*|fbclid|gclid|mc_.*|ref|ref_src|ref_url)$/i;

/** Parses a typed or pasted link; adds https:// when there is no scheme. Throws ReaderError("bad-url"). */
export function parseWebUrl(url: string): URL {
  const s = String(url ?? "").trim();
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/:]+:\d+(\/|$)/.test(s) ? s : "https://" + s);
  } catch {
    throw new ReaderError("bad-url", "That doesn’t look like a web address. Check the link: it should start with https://");
  }
  if (!/^https?:$/.test(u.protocol) || !u.hostname) throw new ReaderError("bad-url", "Only web addresses (http or https) can be added.");
  return u;
}

// Lower-case host without "www.", no #fragment, no utm_*, fbclid, gclid, mc_* or ref parameters, no trailing slash.
export function normalizeUrl(url: string): string {
  const u = parseWebUrl(url);
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const q = [...u.searchParams].filter(([k]) => !TRACKING.test(k));
  const query = q.length ? "?" + new URLSearchParams(q).toString() : "";
  return `${u.protocol}//${host}${u.port ? ":" + u.port : ""}${u.pathname.replace(/\/+$/, "")}${query}`;
}

/** The duplicate-check key for a link: "url:" + normalizeUrl(url) without its scheme, so http and https match. */
export function sourceKeyForUrl(url: string): string {
  return "url:" + normalizeUrl(url).replace(/^https?:\/\//i, "");
}

/** A link made absolute against the page address, or "" when it can't be. */
export function absolutize(href: string | null | undefined, base: string): string {
  const s = String(href ?? "").trim();
  if (!s) return "";
  try {
    return new URL(s.startsWith("//") ? "https:" + s : s, base || undefined).href;
  } catch {
    return "";
  }
}

export const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};
