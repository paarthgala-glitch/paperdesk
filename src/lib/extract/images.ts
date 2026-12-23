// Lazy-loaded images, srcset and tracking pixels (ported from prototypes/library.js, with fixes).

const PLACEHOLDER = /placeholder|blank|spacer|transparent|lazy[-_]?load|lqip|1x1|pixel\.(gif|png)/i;
export const isPlaceholder = (u: string | null | undefined): boolean => !u || /^data:/i.test(u) || PLACEHOLDER.test(u);

export interface SrcsetCandidate { url: string; w: number; x: number }

/** srcset as the HTML standard reads it: URLs may contain commas (image CDNs use "w_640,c_limit"). */
export function parseSrcset(input: string | null | undefined): SrcsetCandidate[] {
  const out: SrcsetCandidate[] = [];
  const ws = /[\t\n\f\r ]/;
  const s = String(input || "");
  let i = 0;
  while (i < s.length) {
    while (i < s.length && (ws.test(s[i]) || s[i] === ",")) i++;
    let j = i;
    while (j < s.length && !ws.test(s[j])) j++;
    let url = s.slice(i, j);
    let desc = "";
    i = j;
    if (url.endsWith(",")) url = url.replace(/,+$/, "");
    else {
      let depth = 0;
      while (j < s.length && (s[j] !== "," || depth)) {
        if (s[j] === "(") depth++;
        else if (s[j] === ")" && depth) depth--;
        j++;
      }
      desc = s.slice(i, j);
      i = j + 1;
    }
    if (url) out.push({ url, w: +((desc.match(/(\d+)w\b/) || [])[1] || 0), x: +((desc.match(/(\d*\.?\d+)x\b/) || [])[1] || 0) });
  }
  return out;
}

/** The widest candidate up to 1600px (2x counts as 1600), else the smallest one. */
export function bestCandidate(set: string | null | undefined): string {
  const c = parseSrcset(set);
  const size = (k: SrcsetCandidate) => k.w || k.x * 800 || 1;
  const ok = c.filter((k) => size(k) <= 1600).sort((a, b) => size(b) - size(a));
  return (ok[0] || c.sort((a, b) => size(a) - size(b))[0] || { url: "" }).url;
}

const TRACKER_HOST = /(^|\.)(scorecardresearch\.com|doubleclick\.net|google-analytics\.com|googletagmanager\.com|facebook\.com\/tr|quantserve\.com|chartbeat\.net|parsely\.com|pixel\.|omtrdc\.net|krxd\.net|bat\.bing\.com|sb\.scorecardresearch)/i;

/** A 1×1 (or 2×2) beacon or a known analytics image. */
export function isTrackingPixel(img: Element): boolean {
  const w = img.getAttribute("width");
  const h = img.getAttribute("height");
  if (w !== null && h !== null && +w <= 2 && +h <= 2) return true;
  const src = img.getAttribute("src") || "";
  try {
    const u = new URL(src, "https://x.invalid/");
    if (TRACKER_HOST.test(u.hostname + u.pathname)) return true;
  } catch { /* not a URL */ }
  return false;
}

/** <noscript> copies of lazy images: give the placeholder next to it the real source, or put the image in. */
export function unwrapNoscriptImages(doc: Document): number {
  let n = 0;
  for (const ns of Array.from(doc.querySelectorAll("noscript"))) {
    const tpl = doc.createElement("template");
    tpl.innerHTML = ns.innerHTML.includes("<img") ? ns.innerHTML : ns.textContent || "";
    const all = Array.from(tpl.content.querySelectorAll("img"));
    const imgs = all.filter((i) => !isTrackingPixel(i) && i.getAttribute("src"));
    if (!imgs.length) {
      if (all.length) ns.remove(); // only beacons
      continue;
    }
    const parent = ns.parentElement;
    const sibling = parent ? Array.from(parent.querySelectorAll("img")).find((i) => !ns.contains(i)) : undefined;
    if (sibling) {
      const cur = sibling.getAttribute("src") || "";
      const lazy = sibling.getAttribute("data-src") || "";
      if (isPlaceholder(cur) && isPlaceholder(lazy)) {
        sibling.setAttribute("src", imgs[0].getAttribute("src") || "");
        const set = imgs[0].getAttribute("srcset");
        if (set) sibling.setAttribute("srcset", set);
        else sibling.removeAttribute("srcset");
      }
      ns.remove();
    } else {
      for (const img of imgs) ns.before(doc.importNode(img, true));
      ns.remove();
    }
    n++;
  }
  return n;
}

/**
 * Lazy-loading sites hide the real image in data-src or srcset. A working src is kept: only empty,
 * data: and placeholder images (or lazy-loader images still showing their stand-in) get the hidden one.
 * Tracking pixels are removed.
 */
export function revealImages(doc: Document | Element): void {
  doc.querySelectorAll("img").forEach((img) => {
    if (isTrackingPixel(img)) { img.remove(); return; }
    const cur = img.getAttribute("src") || "";
    const lazy = img.getAttribute("data-src") || img.getAttribute("data-lazy-src") || img.getAttribute("data-original") || img.getAttribute("data-url") || "";
    const loader = !!lazy && lazy !== cur && /\blazy/i.test(img.getAttribute("class") || "");
    if (isPlaceholder(cur) || loader) {
      const set = img.getAttribute("srcset") || img.getAttribute("data-srcset") || img.getAttribute("data-lazy-srcset") ||
        img.closest("picture")?.querySelector("source[srcset], source[data-srcset]")?.getAttribute("srcset") ||
        img.closest("picture")?.querySelector("source[data-srcset]")?.getAttribute("data-srcset") || "";
      const pick = (lazy && !isPlaceholder(lazy) ? lazy : "") || bestCandidate(set);
      if (pick) img.setAttribute("src", pick);
    }
    img.removeAttribute("srcset");
    img.removeAttribute("data-srcset");
    img.removeAttribute("sizes");
  });
  // <source> elements would let the browser pick a different picture than the one kept.
  doc.querySelectorAll("picture source").forEach((s) => s.remove());
}
