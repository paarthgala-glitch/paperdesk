/*
 * robots.txt (RFC 9309) for our product token. The group naming our token wins; otherwise the
 * "*" groups apply. Patterns support "*" and a final "$". The longest matching pattern wins and
 * Allow beats Disallow on a tie. No rules, or no matching group, means allowed.
 */

export const ROBOTS_TOKEN = "paperdeskapp";

export interface RobotsRule {
  allow: boolean;
  pattern: string; // normalized
}

interface Group {
  agents: string[];
  rules: RobotsRule[];
}

const UNRESERVED = /[A-Za-z0-9\-._~]/;

/** Percent-encode what isn't printable ASCII, decode escapes of unreserved characters, upper-case the rest. */
export function normalizeForMatch(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    if (code > 0x20 && code < 0x7f) out += ch;
    else for (const b of new TextEncoder().encode(ch)) out += "%" + b.toString(16).toUpperCase().padStart(2, "0");
  }
  return out.replace(/%([0-9a-fA-F]{2})/g, (_, hex: string) => {
    const c = String.fromCharCode(parseInt(hex, 16));
    return UNRESERVED.test(c) ? c : "%" + hex.toUpperCase();
  });
}

/** The agent name on a user-agent line, lower-cased: "*" or the leading product token. */
function agentName(value: string): string {
  const v = value.trim();
  if (v.startsWith("*")) return "*";
  const m = /^[A-Za-z_-]+/.exec(v);
  return m ? m[0].toLowerCase() : "";
}

export function parseRobots(text: string): Group[] {
  const groups: Group[] = [];
  let current: Group | null = null;
  let lastWasAgent = false;
  for (const rawLine of text.split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(agentName(value));
      lastWasAgent = true;
    } else if (key === "allow" || key === "disallow") {
      lastWasAgent = false;
      if (!current || !value) continue; // rules before any user-agent, or an empty rule, mean nothing
      current.rules.push({ allow: key === "allow", pattern: normalizeForMatch(value) });
    }
    // sitemap, crawl-delay and unknown lines are ignored and don't end a group
  }
  return groups;
}

/** The merged rules that apply to a token: its own groups, else the "*" groups, else none. */
export function rulesFor(groups: Group[], token = ROBOTS_TOKEN): RobotsRule[] {
  const t = token.toLowerCase();
  const own = groups.filter((g) => g.agents.includes(t));
  const chosen = own.length ? own : groups.filter((g) => g.agents.includes("*"));
  return chosen.flatMap((g) => g.rules);
}

/** Does a pattern ("*" wildcards, optional final "$") match the start of the path? Linear-time glob match. */
export function patternMatches(pattern: string, path: string): boolean {
  let p = pattern;
  let anchored = false;
  if (p.endsWith("$")) {
    anchored = true;
    p = p.slice(0, -1);
  }
  if (!anchored) p += "*"; // a pattern is a prefix
  let pi = 0;
  let si = 0;
  let star = -1;
  let mark = 0;
  while (si < path.length) {
    if (pi < p.length && p[pi] !== "*" && p[pi] === path[si]) {
      pi++;
      si++;
    } else if (pi < p.length && p[pi] === "*") {
      star = pi++;
      mark = si;
    } else if (star !== -1) {
      pi = star + 1;
      si = ++mark;
    } else {
      return false;
    }
  }
  while (pi < p.length && p[pi] === "*") pi++;
  return pi === p.length;
}

/** Is this path (with its query) allowed by these rules? */
export function isAllowed(rules: RobotsRule[], pathAndQuery: string): boolean {
  const path = normalizeForMatch(pathAndQuery || "/");
  if (path === "/robots.txt") return true;
  let best: RobotsRule | null = null;
  for (const rule of rules) {
    if (!patternMatches(rule.pattern, path)) continue;
    if (
      !best ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow && !best.allow)
    ) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}

/** Shorthand: may our token fetch this path, given robots.txt text? */
export function robotsAllows(text: string, pathAndQuery: string, token = ROBOTS_TOKEN): boolean {
  return isAllowed(rulesFor(parseRobots(text), token), pathAndQuery);
}
