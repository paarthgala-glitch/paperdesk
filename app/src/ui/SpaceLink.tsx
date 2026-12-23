import { hrefFor } from "./router";

export function SpaceLink() {
  return (
    <a className="space-link" href={hrefFor.settings()} aria-label="Personal workspace settings">
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="20" fill="#c8c8ff" />
        <path d="M8 28Q2 6 19 5q15-3 14 22L20 36" fill="#292547" />
        <path d="M12 15q8 0 12-6l4 7q2 14-8 13t-8-14" fill="#ffb98a" />
        <path d="M16 17v2m8-2v2" stroke="#321e30" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M5 22l15 4 15-4-2 12Q21 45 7 34Z" fill="#007fb2" />
        <path d="M5 22l15 4 15-4M20 26v12" fill="none" stroke="#fff8ea" strokeWidth="1.5" />
      </svg>
      <span>My space<small>Personal</small></span>
    </a>
  );
}
