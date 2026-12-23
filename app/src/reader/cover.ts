// Cover art (a shelf of book spines, as SVG), from prototypes/article.js.
import { GENRE_COLORS } from "../lib/palette";

export function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function cover({ bg = "#efe6d6", shelf = "#1c1a17", seed = 7, width = 600, height = 420 } = {}): string {
  let s = seed;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const colors = Object.values(GENRE_COLORS);
  const base = height - 60;
  let x = 44, out = "", k = 0;
  while (x < width - 70) {
    const w = 20 + Math.round(rnd() * 26);
    const h = 170 + Math.round(rnd() * 130);
    const c = colors[k++ % colors.length];
    const lean = k === 9 ? `transform="rotate(-9 ${x + w} ${base})"` : "";
    out += `<g ${lean}><rect x="${x}" y="${base - h}" width="${w}" height="${h}" rx="2" fill="${c}"/>`;
    out += `<rect x="${x}" y="${base - h + 18}" width="${w}" height="${4 + Math.round(rnd() * 6)}" fill="#fff" opacity=".35"/>`;
    out += `<rect x="${x + w / 2 - 1.5}" y="${base - h + 40}" width="3" height="${h * 0.45}" rx="1.5" fill="#fff" opacity=".55"/>`;
    out += `<circle cx="${x + w / 2}" cy="${base - 18}" r="${Math.min(7, w / 3)}" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.5"/></g>`;
    x += w + (k === 8 ? 26 : 3);
  }
  return `<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Illustration of colourful book spines on a shelf"><rect width="${width}" height="${height}" fill="${bg}"/>${out}<rect x="24" y="${base}" width="${width - 48}" height="10" rx="2" fill="${shelf}"/><rect x="40" y="${base + 10}" width="6" height="24" fill="${shelf}"/><rect x="${width - 46}" y="${base + 10}" width="6" height="24" fill="${shelf}"/></svg>`;
}
