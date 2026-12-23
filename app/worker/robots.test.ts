import { describe, expect, it } from "vitest";
import { normalizeForMatch, parseRobots, patternMatches, robotsAllows, rulesFor } from "./robots";

describe("patternMatches", () => {
  it.each([
    ["/", "/anything", true],
    ["/fish", "/fish", true],
    ["/fish", "/fish.html", true],
    ["/fish", "/Fish.asp", false],
    ["/fish*", "/fishheads/yummy.html", true],
    ["/*.php", "/index.php", true],
    ["/*.php", "/folder/filename.php?parameters", true],
    ["/*.php", "/windows.PHP", false],
    ["/*.php$", "/filename.php", true],
    ["/*.php$", "/filename.php?parameters", false],
    ["/*.php$", "/filename.php5", false],
    ["/fish*.php", "/fishheads/catfish.php?parameters", true],
    ["/fish*.php", "/Fish.PHP", false],
    ["/$", "/", true],
    ["/$", "/page", false],
    ["/a*b*c", "/aXXbYYc", true],
    ["/a*b*c", "/aXXbYY", false],
    ["/a$b", "/a$b", true],
  ])("%s vs %s → %s", (pattern, path, want) => expect(patternMatches(pattern, path)).toBe(want));

  it("stays fast on hostile patterns", () => {
    const t = performance.now();
    expect(patternMatches("/" + "*a".repeat(200) + "b", "/" + "a".repeat(5000))).toBe(false);
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe("normalizeForMatch", () => {
  it("encodes non-ASCII, decodes unreserved escapes, upper-cases the rest", () => {
    expect(normalizeForMatch("/ä")).toBe("/%C3%A4");
    expect(normalizeForMatch("/%7efoo%2fbar")).toBe("/~foo%2Fbar");
    expect(normalizeForMatch("/%41")).toBe("/A");
  });
});

describe("groups", () => {
  it("prefers our own group over *, case-insensitively, and merges repeated groups", () => {
    const groups = parseRobots(`
User-agent: *
Disallow: /

User-Agent: paperdeskapp
Disallow: /private
Sitemap: https://example.com/sitemap.xml

user-agent: PaperdeskApp/2.0
Disallow: /secret
`);
    const rules = rulesFor(groups);
    expect(rules.map((r) => r.pattern)).toEqual(["/private", "/secret"]);
  });

  it("joins consecutive user-agent lines into one group", () => {
    const text = "User-agent: googlebot\nUser-agent: paperdeskapp\nDisallow: /x\n\nUser-agent: *\nDisallow: /";
    expect(robotsAllows(text, "/x/y")).toBe(false);
    expect(robotsAllows(text, "/other")).toBe(true);
  });

  it("falls back to * and ignores other bots", () => {
    const text = "User-agent: googlebot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin";
    expect(robotsAllows(text, "/article")).toBe(true);
    expect(robotsAllows(text, "/admin/x")).toBe(false);
  });

  it("ignores rules before any user-agent, comments and empty disallows", () => {
    expect(robotsAllows("Disallow: /\nUser-agent: *\nDisallow:   # nothing", "/a")).toBe(true);
    expect(robotsAllows("User-agent: * # all\nDisallow: /a # not a", "/a/b")).toBe(false);
  });

  it("allows everything with no matching group or an empty file", () => {
    expect(robotsAllows("", "/x")).toBe(true);
    expect(robotsAllows("User-agent: otherbot\nDisallow: /", "/x")).toBe(true);
    expect(robotsAllows("<html><body>Not found</body></html>", "/x")).toBe(true);
  });
});

describe("longest match wins", () => {
  const text = `User-agent: *
Disallow: /news
Allow: /news/public
Disallow: /*.pdf$
Allow: /page
Disallow: /page
Disallow: /search?
Allow: /ä`;

  it.each([
    ["/news/2024", false],
    ["/news/public/a", true],
    ["/news/public/a.pdf", true], // "/news/public" (12) beats "/*.pdf$" (7)
    ["/files/a.pdf", false],
    ["/files/a.pdf?x=1", true],
    ["/page", true], // tie: allow wins
    ["/search?q=x", false],
    ["/search", true],
    ["/robots.txt", true],
    ["/%C3%A4", true],
  ])("%s → %s", (path, want) => expect(robotsAllows(text, path)).toBe(want));

  it("never blocks robots.txt itself", () => {
    expect(robotsAllows("User-agent: *\nDisallow: /", "/robots.txt")).toBe(true);
  });
});
