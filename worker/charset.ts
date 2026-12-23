/*
 * Page bytes to text, picking the encoding the way a browser does: a byte-order mark first,
 * then the Content-Type charset, then <meta charset> / http-equiv in the first 4 KB, else UTF-8.
 * Unknown or unsupported names fall back instead of failing.
 */

const META_SCAN = 4096;

/** WHATWG labels for windows-1252, which browsers use for ASCII and Latin-1 too. */
const W1252_LABELS = new Set([
  "ansi_x3.4-1968", "ascii", "cp1252", "cp819", "csisolatin1", "ibm819", "iso-8859-1", "iso-ir-100",
  "iso8859-1", "iso88591", "iso_8859-1", "iso_8859-1:1987", "l1", "latin1", "us-ascii", "windows-1252", "x-cp1252",
]);

/** windows-1252 code points for bytes 0x80–0x9F (the rest map to themselves). */
const W1252_HIGH = [
  0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
];

/** windows-1252 by hand, for runtimes whose TextDecoder only knows the UTF encodings. */
export function decodeWindows1252(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    const codes = Array.from(bytes.subarray(i, i + 8192), (b) => (b >= 0x80 && b <= 0x9f ? W1252_HIGH[b - 0x80] : b));
    out += String.fromCharCode(...codes);
  }
  return out;
}

type Decode = (bytes: Uint8Array) => string;

/** A decoder for a charset label, or null if the label isn't an encoding browsers read pages in. */
export function decoderFor(label: string | null | undefined): Decode | null {
  const name = (label ?? "").trim().toLowerCase();
  if (!name) return null;
  try {
    const d = new TextDecoder(name);
    if (d.encoding === "replacement") return null; // iso-2022-kr etc.: browsers refuse to decode these
    if (d.encoding === "x-user-defined") return decodeWindows1252;
    return (b) => d.decode(b);
  } catch {
    return W1252_LABELS.has(name) ? decodeWindows1252 : null;
  }
}

/** The charset parameter of a Content-Type header, or null. */
export function headerCharset(contentType: string | null | undefined): string | null {
  const m = /;\s*charset\s*=\s*("?)([^";,\s]+)\1/i.exec(contentType ?? "");
  return m ? m[2] : null;
}

function latin1(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes);
}

/** Attributes of one tag's text after the tag name, read in a single pass. */
function tagAttributes(text: string): Map<string, string> {
  const attrs = new Map<string, string>();
  let i = 0;
  const n = text.length;
  const isSpace = (c: string) => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "/";
  while (i < n) {
    while (i < n && isSpace(text[i])) i++;
    if (i >= n || text[i] === ">") break;
    const start = i;
    while (i < n && !isSpace(text[i]) && text[i] !== "=" && text[i] !== ">") i++;
    const name = text.slice(start, i).toLowerCase();
    while (i < n && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++;
    let value = "";
    if (text[i] === "=") {
      i++;
      while (i < n && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++;
      const q = text[i];
      if (q === '"' || q === "'") {
        const close = text.indexOf(q, i + 1);
        const stop = close === -1 ? n : close;
        value = text.slice(i + 1, stop);
        i = stop + 1;
      } else {
        const vs = i;
        while (i < n && !/[\s>]/.test(text[i])) i++;
        value = text.slice(vs, i);
      }
    }
    if (name && !attrs.has(name)) attrs.set(name, value);
    if (i === start) i++; // never stall on an odd character
  }
  return attrs;
}

/** The encoding label named by <meta charset> or <meta http-equiv="Content-Type"> near the top, or null. */
export function metaCharset(bytes: Uint8Array): string | null {
  const head = latin1(bytes.subarray(0, META_SCAN)).replace(/<!--[\s\S]*?-->/g, "");
  const metaTag = /<meta(?=[\s/>])([^>]*)>/gi;
  for (let m = metaTag.exec(head); m; m = metaTag.exec(head)) {
    const attrs = tagAttributes(m[1]);
    let label = attrs.get("charset") || null;
    if (!label && (attrs.get("http-equiv") ?? "").trim().toLowerCase() === "content-type") {
      const c = /charset\s*=\s*["']?\s*([\w.:-]+)/i.exec(attrs.get("content") ?? "");
      label = c ? c[1] : null;
    }
    if (label && decoderFor(label)) {
      // A page we could read as ASCII to find this isn't really UTF-16, so browsers use UTF-8.
      return /^utf-?16/i.test(label.trim()) || /^(unicode|ucs-2|csunicode|iso-10646-ucs-2)/i.test(label.trim()) ? "utf-8" : label;
    }
  }
  return null;
}

const utf8: Decode = (b) => new TextDecoder("utf-8").decode(b);

export function decodeHtml(bytes: Uint8Array, contentType?: string | null): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return utf8(bytes.subarray(3));
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  const decode = decoderFor(headerCharset(contentType)) ?? decoderFor(metaCharset(bytes)) ?? utf8;
  try {
    return decode(bytes);
  } catch {
    return utf8(bytes);
  }
}
