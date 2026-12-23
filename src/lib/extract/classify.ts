// Keyword rules standing in for the AI manager (ported from prototypes/library.js).
import { countWords } from "./text";

const KEYWORDS: Record<string, string[]> = {
  "Technology & AI": ["ai", "artificial", "software", "computer", "algorithm", "data", "internet", "digital", "technology", "machine", "model", "code", "app", "online"],
  "Business & Startups": ["business", "company", "market", "startup", "founder", "customer", "strategy", "revenue", "management", "sales", "product", "growth", "team"],
  "Money & Economics": ["economy", "economic", "money", "finance", "inflation", "investment", "price", "capital", "wealth", "tax", "bank", "rent", "housing", "cost"],
  "Psychology & Mind": ["mind", "brain", "emotion", "behaviour", "behavior", "psychology", "habit", "attention", "memory", "anxiety", "feel", "think", "notice"],
  "Philosophy & Life": ["philosophy", "meaning", "life", "virtue", "stoic", "ethics", "truth", "death", "happiness", "wisdom", "soul", "self"],
  History: ["century", "war", "empire", "history", "ancient", "king", "revolution", "medieval", "printing", "dynasty", "colonial"],
  Science: ["science", "research", "physics", "biology", "evolution", "experiment", "scientist", "universe", "climate", "energy", "cell"],
  "Politics & Society": ["government", "policy", "political", "democracy", "election", "society", "law", "rights", "state", "public"],
  Health: ["health", "sleep", "exercise", "diet", "disease", "medical", "body", "patient", "doctor"],
  "Reading & Writing": ["reading", "writing", "book", "reader", "author", "essay", "language", "words", "sentence", "margin", "page", "text"],
};

/** Every genre, in the prototype's order (its colour table): the ten keyword genres, then Fiction and General. */
export const GENRES: string[] = [...Object.keys(KEYWORDS), "Fiction", "General"];

export function classify({ title = "", text = "" }: { title: string; text: string }): { genre: string; tags: string[]; summary: string; level: string } {
  const sample = (title + " " + title + " " + text.slice(0, 60000)).toLowerCase();
  const words = sample.match(/[a-z’']+/g) || [];
  const freq = new Map<string, number>();
  for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
  const scored = Object.entries(KEYWORDS)
    .map(([g, keys]) => {
      const hits = keys.map((k) => [k, freq.get(k) || 0] as [string, number]).filter(([, n]) => n);
      return { g, score: (hits.reduce((a, [, n]) => a + n, 0) / Math.sqrt(words.length + 1)) * 100, hits };
    })
    .sort((a, b) => b.score - a.score);
  // Lots of dialogue reads as fiction.
  const dialogue = (sample.match(/[“"][^”"]{2,200}[”"],?\s+(he|she|they|i) (said|asked|replied)/g) || []).length;
  const fiction = dialogue > words.length / 2500 && dialogue > 8;
  const top = fiction ? { g: "Fiction", hits: [] as [string, number][] } : scored[0].score > 0 ? scored[0] : { g: "General", hits: [] as [string, number][] };
  const tags = [...new Set([...top.hits, ...(fiction ? [] : scored[1]?.hits || [])].sort((a, b) => b[1] - a[1]).map(([k]) => k))].slice(0, 4);
  // Summary from real paragraphs (60+ characters), so headings and bylines don't leak in.
  const prose = text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 60).slice(0, 6).join(" ") || text;
  const sentences = prose.replace(/\s+/g, " ").match(/[^.!?。！？]+[.!?。！？]+/g) || [prose];
  const summary = sentences.slice(0, 2).join(" ").replace(/\s+/g, " ").trim().slice(0, 240);
  const head = text.slice(0, 20000);
  const avg = countWords(head) / Math.max(1, (head.match(/[.!?。！？]+/g) || []).length);
  const level = avg < 15 ? "Easy" : avg < 23 ? "Medium" : "Dense";
  return { genre: top.g, tags, summary, level };
}
