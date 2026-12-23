import { FetchError, MESSAGES } from "./errors";

/*
 * Reject non-public IP literals (in every spelling the URL parser accepts) and local host names.
 * publicFetch.ts also checks DNS inside the Node socket connector. Every redirect is checked again.
 */

const MAX_URL_LENGTH = 8192;

/** Host name suffixes that never name a public website. */
const LOCAL_SUFFIXES = ["localhost", "local", "internal", "home.arpa", "localdomain", "lan", "intranet"];

/** WHATWG-style IPv4 parse: 1 to 4 parts, each decimal, octal (leading 0) or hex (0x). Returns 4 bytes or null. */
export function parseIPv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length > 1 && parts[parts.length - 1] === "") parts.pop();
  if (parts.length === 0 || parts.length > 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    let n: number;
    if (/^0x[0-9a-f]*$/i.test(part)) n = part.length === 2 ? 0 : parseInt(part.slice(2), 16);
    else if (/^0[0-7]+$/.test(part)) n = parseInt(part.slice(1), 8);
    else if (/^(0|[1-9][0-9]*)$/.test(part)) n = parseInt(part, 10);
    else return null;
    if (!Number.isFinite(n)) return null;
    nums.push(n);
  }
  const last = nums.pop()!;
  if (nums.some((n) => n > 255)) return null;
  if (last >= 256 ** (4 - nums.length)) return null;
  let value = last;
  nums.forEach((n, i) => (value += n * 256 ** (3 - i)));
  return [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
}

/** IPv6 text (no brackets, no zone) to eight 16-bit groups, or null. Accepts "::" and a trailing dotted IPv4. */
export function parseIPv6(text: string): number[] | null {
  let s = text.toLowerCase();
  if (!s || s.includes("%")) return null;
  // Rewrite a trailing dotted IPv4 ("::ffff:1.2.3.4") as two hex groups.
  const lastColon = s.lastIndexOf(":");
  const tail = s.slice(lastColon + 1);
  if (tail.includes(".")) {
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(tail)) return null;
    const b = tail.split(".").map(Number);
    if (b.some((x) => x > 255)) return null;
    s = s.slice(0, lastColon + 1) + ((b[0] << 8) | b[1]).toString(16) + ":" + ((b[2] << 8) | b[3]).toString(16);
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parse = (h: string) => (h === "" ? [] : h.split(":"));
  const head = parse(halves[0]);
  const rest = halves.length === 2 ? parse(halves[1]) : [];
  if (![...head, ...rest].every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  const toNums = (gs: string[]) => gs.map((g) => parseInt(g, 16));
  if (halves.length === 1) return head.length === 8 ? toNums(head) : null;
  const missing = 8 - head.length - rest.length;
  if (missing < 1) return null;
  return [...toNums(head), ...new Array<number>(missing).fill(0), ...toNums(rest)];
}

const inV4 = (b: number[], net: number[], bits: number) => {
  const a = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
  const n = ((net[0] << 24) | (net[1] << 16) | (net[2] << 8) | net[3]) >>> 0;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (a & mask) === (n & mask);
};

/** Ranges from the IANA special-purpose registry that aren't the public internet. */
const V4_PRIVATE: Array<[number[], number]> = [
  [[0, 0, 0, 0], 8], // "this network", unspecified
  [[10, 0, 0, 0], 8],
  [[100, 64, 0, 0], 10], // CGNAT shared space
  [[127, 0, 0, 0], 8],
  [[169, 254, 0, 0], 16], // link-local (cloud metadata)
  [[172, 16, 0, 0], 12],
  [[192, 0, 0, 0], 24], // IETF protocol assignments
  [[192, 0, 2, 0], 24], // TEST-NET-1
  [[192, 88, 99, 0], 24], // old 6to4 relay
  [[192, 168, 0, 0], 16],
  [[198, 18, 0, 0], 15], // benchmarking
  [[198, 51, 100, 0], 24], // TEST-NET-2
  [[203, 0, 113, 0], 24], // TEST-NET-3
  [[224, 0, 0, 0], 4], // multicast
  [[240, 0, 0, 0], 4], // reserved, and 255.255.255.255
];

export function isPublicIPv4(b: number[]): boolean {
  return !V4_PRIVATE.some(([net, bits]) => inV4(b, net, bits));
}

export function isPublicIPv6(g: number[]): boolean {
  // NAT64 well-known prefix 64:ff9b::/96 carries an IPv4 address.
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) {
    return isPublicIPv4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255]);
  }
  // 6to4 2002::/16 carries an IPv4 address in the next 32 bits.
  if (g[0] === 0x2002) return isPublicIPv4([g[1] >> 8, g[1] & 255, g[2] >> 8, g[2] & 255]);
  // Only global unicast 2000::/3 is public. That rules out ::, ::1, IPv4-mapped/compatible (::/8),
  // 64:ff9b:1::/48, 100::/64, fc00::/7 (ULA), fe80::/10, fec0::/10 and ff00::/8 (multicast).
  if ((g[0] & 0xe000) !== 0x2000) return false;
  if (g[0] === 0x2001 && g[1] < 0x200) return false; // 2001::/23 IETF assignments (Teredo, benchmarking, ORCHID)
  if (g[0] === 0x2001 && g[1] === 0xdb8) return false; // documentation
  if (g[0] === 0x3fff && g[1] < 0x1000) return false; // 3fff::/20 documentation
  return true;
}

/** Why a host can't be fetched, or null when it looks like a public website. */
export function hostProblem(hostname: string): "not-public" | null {
  const host = hostname.toLowerCase();
  if (host.startsWith("[")) {
    const groups = parseIPv6(host.slice(1, -1));
    return groups && isPublicIPv6(groups) ? null : "not-public";
  }
  const name = host.replace(/\.+$/, "");
  if (!name) return "not-public";
  if (/^[0-9a-fx.]+$/i.test(name)) {
    const v4 = parseIPv4(name);
    if (v4) return isPublicIPv4(v4) ? null : "not-public";
  }
  if (!name.includes(".")) return "not-public"; // single label: "localhost", "intranet", "router"
  if (LOCAL_SUFFIXES.some((s) => name === s || name.endsWith("." + s))) return "not-public";
  return null;
}

/**
 * Check a link before fetching it. Returns the parsed URL (host punycoded, non-ASCII path and query
 * percent-encoded, numeric IPv4 spellings normalized) or throws a FetchError.
 */
export function checkUrl(raw: string, redirected = false): URL {
  const text = raw.trim();
  if (!text || text.length > MAX_URL_LENGTH) throw new FetchError("bad-url", redirected ? MESSAGES.redirectBad : MESSAGES.badLink);
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    if (redirected) throw new FetchError("bad-url", MESSAGES.redirectBad);
    throw new FetchError("bad-url", /^[a-z][a-z0-9+.-]*:/i.test(text) ? MESSAGES.badLink : MESSAGES.needScheme);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new FetchError("bad-url", redirected ? MESSAGES.redirectBad : MESSAGES.needScheme);
  }
  if (url.username || url.password) {
    throw new FetchError("bad-url", "Links with a user name or password in them can't be fetched.");
  }
  if (!url.hostname) throw new FetchError("bad-url", redirected ? MESSAGES.redirectBad : MESSAGES.badLink);
  if (hostProblem(url.hostname)) {
    throw new FetchError("not-public", redirected ? MESSAGES.redirectNotPublic : MESSAGES.notPublic);
  }
  // Only the standard web ports: stops the server probing other services on a public host.
  if (url.port && url.port !== "80" && url.port !== "443") throw new FetchError("bad-url", redirected ? MESSAGES.redirectBad : MESSAGES.badPort);
  return url;
}
