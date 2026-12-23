// "Capture from my browser": the page you're looking at is sent to Paperdesk's #/capture screen.
//
// Bookmarklet (computer browsers): opens `${origin}/#/capture` in a new window. That window tells its opener
// "reader-ready"; the bookmarklet checks the message really came from Paperdesk (event.origin and event.source)
// and answers with { type: "reader-capture", html, url, title }, addressed to Paperdesk's origin only.
// Paperdesk accepts the page only from the window that opened it, and only when the page's own address has the
// same origin as the sender, so another site can't pose as a page it isn't.
//
// iPhone/iPad Shortcut: the Shortcut copies the page (with a "reader-url" comment on the first line) and
// opens #/capture?from=clipboard, where "Paste captured page" reads it back.

export interface CapturedPage {
  html: string;
  url: string;
  title: string;
}

export const MAX_CAPTURE = 20 * 1024 * 1024; // characters

/** The bookmarklet, as a javascript: URL. Kept small and dependency-free; runs on any page. */
export function bookmarkletCode(origin: string): string {
  const O = JSON.stringify(origin);
  const src = `(function(){var O=${O};var d=document,m={type:"reader-capture",html:d.documentElement.outerHTML,url:location.href,title:d.title};` +
    `var w=window.open(O+"/#/capture","_blank");` +
    // Popup blocked, or the site cut the link between the windows: copy the page instead (still inside the click).
    `if(!w||w.closed){var t="<!-- reader-url: "+location.href+" -->\\n"+m.html;` +
    `(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(function(){alert("This site wouldn't let Paperdesk open a window, so the page was copied instead. Open Paperdesk, go to Capture and press Paste captured page.")},function(){alert("This site blocks Paperdesk's capture. Copy the article and use Paste in Paperdesk instead.")});return}` +
    `function h(e){if(e.origin===O&&e.source===w&&e.data==="reader-ready"){removeEventListener("message",h);w.postMessage(m,O)}}` +
    `addEventListener("message",h)})();`;
  return "javascript:" + encodeURIComponent(src).replace(/%20/g, " ");
}

/** The JavaScript for the Shortcut's "Run JavaScript on Web Page" step. */
export const SHORTCUT_SCRIPT = 'completion("<!-- reader-url: " + location.href + " -->\\n" + document.documentElement.outerHTML);';

const httpOrigin = (url: string): string | null => {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.origin : null;
  } catch {
    return null;
  }
};

/** Accept a captured page only from the window that opened us, sent by a page whose address matches the
 *  sender's origin. Returns the page, or null for anything else. */
export function acceptCapture(
  e: { origin: string; source: unknown; data: unknown },
  opener: unknown,
): CapturedPage | null {
  if (!opener || e.source !== opener) return null;
  const d = e.data as Partial<CapturedPage> & { type?: unknown };
  if (!d || typeof d !== "object" || d.type !== "reader-capture") return null;
  if (typeof d.html !== "string" || !d.html.trim() || d.html.length > MAX_CAPTURE) return null;
  if (typeof d.url !== "string") return null;
  const origin = httpOrigin(d.url);
  if (!origin || origin !== e.origin) return null;
  return { html: d.html, url: d.url, title: typeof d.title === "string" ? d.title.slice(0, 500) : "" };
}

/** A page copied by the Shortcut (or the bookmarklet's backup): "<!-- reader-url: … -->" then the HTML. */
export function parseClipboardCapture(text: string): CapturedPage | null {
  const t = (text || "").trim();
  if (!t || t.length > MAX_CAPTURE) return null;
  let url = "";
  let html = t;
  const m = /^<!--\s*reader-url:\s*(\S+)\s*-->\s*/.exec(t);
  if (m) {
    url = httpOrigin(m[1]) ? m[1] : "";
    html = t.slice(m[0].length);
  }
  if (!/^<|<(html|body|article|p)\b/i.test(html)) return null; // not a web page
  if (!url) {
    // Fall back to the page's own idea of its address.
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const c = doc.querySelector('link[rel="canonical"]')?.getAttribute("href") || doc.querySelector('meta[property="og:url"]')?.getAttribute("content") || "";
      if (httpOrigin(c)) url = c;
    } catch { /* no address then */ }
  }
  const title = (/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] || "").trim();
  return { html, url, title };
}
