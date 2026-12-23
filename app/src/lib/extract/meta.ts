// Page metadata from JSON-LD and <meta> tags: title, byline, date, paywall flags and the reference text.
import { countWords, flat, normalizeDate } from "./text";

type Obj = Record<string, unknown>;

export interface PageMeta {
  title: string;
  author: string;
  published: string;
  siteName: string;
  image: string;
  description: string;
  /** Article-type JSON-LD exists, or og:type is article. */
  isArticle: boolean;
  /** JSON-LD articleBody text ("" when none). */
  articleBody: string;
  articleBodyWords: number;
  /** JSON-LD wordCount (0 when none). */
  wordCount: number;
  /** The page says the article isn't free (JSON-LD isAccessibleForFree=false). This alone never means a teaser. */
  notFree: boolean;
  /** Text of a social post (JSON-LD SocialMediaPosting text), for pages that render with JavaScript. */
  postText: string;
}

function jsonLdObjects(doc: Document): Obj[] {
  const out: Obj[] = [];
  for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json" i]'))) {
    const txt = (s.textContent || "").trim();
    if (!txt) continue;
    let data: unknown;
    try { data = JSON.parse(txt); } catch {
      try { data = JSON.parse(txt.replace(/[\u0000-\u001f]+/g, " ")); } catch { continue; }
    }
    const stack: unknown[] = [data];
    let guard = 0;
    while (stack.length && guard++ < 2000) {
      const o = stack.pop();
      if (!o || typeof o !== "object") continue;
      if (Array.isArray(o)) { stack.push(...o); continue; }
      const ob = o as Obj;
      out.push(ob);
      if (ob["@graph"]) stack.push(ob["@graph"]);
      if (ob.mainEntity && typeof ob.mainEntity === "object") stack.push(ob.mainEntity);
    }
  }
  return out;
}

const typesOf = (o: Obj): string[] => ([] as unknown[]).concat(o["@type"] ?? []).map(String);
const ARTICLE = /Article|BlogPosting|LiveBlogPosting|Report|ScholarlyArticle|SocialMediaPosting|DiscussionForumPosting/i;

const str = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

function names(v: unknown): string[] {
  if (!v) return [];
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(names);
  if (typeof v === "object") return names((v as Obj).name);
  return [];
}

function firstImage(v: unknown): string {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return firstImage(v[0]);
  if (typeof v === "object") return str((v as Obj).url) || str((v as Obj).contentUrl);
  return "";
}

const decode = (s: string): string => {
  if (!/[<&]/.test(s)) return s;
  const d = new DOMParser().parseFromString(`<!doctype html><body>${s}`, "text/html");
  return d.body.textContent || "";
};

/** A plausible person's name list, or "" (drops URLs, dates, emails and "Submitted on …" junk). */
export function cleanByline(s: string | null | undefined): string {
  let v = flat(s).replace(/^(by|von|par|por|di|door)\s+/i, "").replace(/\s*[|·•]\s*$/, "").trim();
  v = v.replace(/,\s*$/, "");
  if (!v || v.length > 120) return "";
  if (/^https?:\/\/|www\.|@\w+\.\w+|\[?submitted|^\d|\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b\d{4}\b/i.test(v)) return "";
  return v;
}

export function readMeta(doc: Document): PageMeta {
  const meta = (...keys: string[]): string => {
    for (const k of keys) {
      const el = doc.querySelector(`meta[property="${k}" i], meta[name="${k}" i], meta[itemprop="${k}" i]`);
      const c = el?.getAttribute("content")?.trim();
      if (c) return c;
    }
    return "";
  };
  const objs = jsonLdObjects(doc);
  const arts = objs.filter((o) => typesOf(o).some((t) => ARTICLE.test(t)));
  const art = arts.find((o) => o.articleBody) || arts[0] || ({} as Obj);
  const free = [art.isAccessibleForFree, ...arts.map((a) => a.isAccessibleForFree)].find((v) => v !== undefined);
  const notFree = free === false || /^false$/i.test(str(free));
  const publisher = art.publisher && typeof art.publisher === "object" ? names(art.publisher)[0] || "" : "";
  const site = objs.find((o) => typesOf(o).includes("WebSite"));
  const articleBody = flat(decode(str(art.articleBody)));
  const authors = [...new Set(names(art.author).map((n) => cleanByline(n)).filter(Boolean))];
  const citationAuthors = Array.from(doc.querySelectorAll('meta[name="citation_author" i]')).map((m) => cleanByline(m.getAttribute("content"))).filter(Boolean);
  const metaAuthor = [meta("author"), meta("article:author"), meta("parsely-author"), meta("sailthru.author"), meta("dc.creator")]
    .map((a) => cleanByline(a)).find(Boolean) || "";
  const ogType = meta("og:type");
  const post = objs.find((o) => typesOf(o).some((t) => /SocialMediaPosting|DiscussionForumPosting/i.test(t)));
  return {
    title: flat(decode(str(art.headline) || str(art.name))) || meta("og:title", "twitter:title") || flat(doc.title),
    author: authors.join(", ") || (citationAuthors.length ? citationAuthors.slice(0, 6).join(", ") + (citationAuthors.length > 6 ? " et al." : "") : "") || metaAuthor,
    published: normalizeDate(str(art.datePublished)) || normalizeDate(meta("article:published_time", "og:published_time", "citation_publication_date", "citation_date", "citation_online_date", "dc.date", "dc.date.issued", "date", "pubdate", "datePublished", "parsely-pub-date", "sailthru.date")) ||
      normalizeDate(doc.querySelector("time[datetime]")?.getAttribute("datetime")) || normalizeDate(str(art.dateCreated)),
    siteName: meta("og:site_name") || publisher || (site ? names(site)[0] || "" : "") || meta("application-name", "citation_journal_title"),
    image: meta("og:image", "og:image:url", "twitter:image", "twitter:image:src") || firstImage(art.image),
    description: meta("og:description", "description", "twitter:description"),
    isArticle: arts.length > 0 || /article/i.test(ogType),
    articleBody,
    articleBodyWords: articleBody ? countWords(articleBody) : 0,
    wordCount: Number(art.wordCount) > 0 ? Number(art.wordCount) : 0,
    notFree,
    postText: post ? flat(decode(str(post.text) || str(post.articleBody))) : "",
  };
}
