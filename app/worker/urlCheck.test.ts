import { describe, expect, it } from "vitest";
import { FetchError } from "./errors";
import { checkUrl, hostProblem, isPublicIPv4, isPublicIPv6, parseIPv4, parseIPv6 } from "./urlCheck";

function codeOf(raw: string, redirected = false): string | null {
  try {
    checkUrl(raw, redirected);
    return null;
  } catch (e) {
    expect(e).toBeInstanceOf(FetchError);
    return (e as FetchError).code;
  }
}

describe("parseIPv4", () => {
  it.each([
    ["127.0.0.1", [127, 0, 0, 1]],
    ["0177.0.0.1", [127, 0, 0, 1]],
    ["2130706433", [127, 0, 0, 1]],
    ["0x7f.1", [127, 0, 0, 1]],
    ["0x7F000001", [127, 0, 0, 1]],
    ["127.1", [127, 0, 0, 1]],
    ["10.1.256", [10, 1, 1, 0]],
    ["0", [0, 0, 0, 0]],
    ["8.8.8.8.", [8, 8, 8, 8]],
  ])("%s", (host, bytes) => expect(parseIPv4(host)).toEqual(bytes));

  it.each(["256.0.0.1", "1.2.3.4.5", "08.1.1.1", "cafe.bad", "4294967296", "1..1", ""])("rejects %s", (h) =>
    expect(parseIPv4(h)).toBeNull(),
  );
});

describe("parseIPv6", () => {
  it.each([
    ["::1", [0, 0, 0, 0, 0, 0, 0, 1]],
    ["::", [0, 0, 0, 0, 0, 0, 0, 0]],
    ["2001:db8::8a2e:370:7334", [0x2001, 0xdb8, 0, 0, 0, 0x8a2e, 0x370, 0x7334]],
    ["::ffff:127.0.0.1", [0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]],
    ["64:ff9b::10.0.0.1", [0x64, 0xff9b, 0, 0, 0, 0, 0x0a00, 1]],
    ["1:2:3:4:5:6:7:8", [1, 2, 3, 4, 5, 6, 7, 8]],
    ["1:2:3:4:5:6:1.2.3.4", [1, 2, 3, 4, 5, 6, 0x102, 0x304]],
    ["fe80::", [0xfe80, 0, 0, 0, 0, 0, 0, 0]],
  ])("%s", (text, groups) => expect(parseIPv6(text)).toEqual(groups));

  it.each(["1:2:3:4:5:6:7:8:9", "1::2::3", "12345::", "fe80::1%eth0", "::1.2.3", "", "1:2:3:4:5:6:7"])("rejects %s", (t) =>
    expect(parseIPv6(t)).toBeNull(),
  );
});

describe("public address ranges", () => {
  it.each([
    "0.0.0.0", "10.0.0.1", "100.64.0.1", "100.127.255.255", "127.0.0.1", "169.254.169.254", "172.16.0.1",
    "172.31.255.255", "192.0.0.8", "192.0.2.1", "192.88.99.1", "192.168.1.1", "198.18.0.1", "198.51.100.1",
    "203.0.113.5", "224.0.0.1", "239.255.255.250", "240.0.0.1", "255.255.255.255",
  ])("v4 %s is not public", (ip) => expect(isPublicIPv4(parseIPv4(ip)!)).toBe(false));

  it.each(["8.8.8.8", "1.1.1.1", "100.63.255.255", "100.128.0.1", "172.32.0.1", "93.184.216.34", "11.0.0.1"])(
    "v4 %s is public",
    (ip) => expect(isPublicIPv4(parseIPv4(ip)!)).toBe(true),
  );

  it.each([
    "::", "::1", "::ffff:127.0.0.1", "::ffff:8.8.8.8", "::127.0.0.1", "fc00::1", "fd12:3456::1", "fe80::1",
    "fec0::1", "ff02::1", "2001:db8::1", "2001::1", "2001:2::1", "64:ff9b::7f00:1", "64:ff9b::10.0.0.1",
    "64:ff9b:1::1", "2002:7f00:1::", "2002:c0a8:101::1", "100::1", "3fff::1",
  ])("v6 %s is not public", (ip) => expect(isPublicIPv6(parseIPv6(ip)!)).toBe(false));

  it.each(["2606:4700::1111", "2a00:1450:4001::200e", "64:ff9b::8.8.8.8", "2002:808:808::1", "2001:4860::8888"])(
    "v6 %s is public",
    (ip) => expect(isPublicIPv6(parseIPv6(ip)!)).toBe(true),
  );
});

describe("hostProblem", () => {
  it.each([
    "localhost", "LOCALHOST", "localhost.", "app.localhost", "printer.local", "db.internal", "router",
    "nas.home.arpa", "box.localdomain", "[::1]", "127.0.0.1", "0177.0.0.1", "0x7f.1", "2130706433",
  ])("%s is refused", (h) => expect(hostProblem(h)).toBe("not-public"));

  it.each(["example.com", "news.ycombinator.com", "xn--bcher-kva.de", "8.8.8.8", "[2606:4700::1111]", "local.example.com"])(
    "%s is fine",
    (h) => expect(hostProblem(h)).toBeNull(),
  );
});

describe("checkUrl", () => {
  it("accepts public http(s) links and normalizes them", () => {
    const u = checkUrl("  https://bücher.de/ä b?q=ü#frag ");
    expect(u.href).toBe("https://xn--bcher-kva.de/%C3%A4%20b?q=%C3%BC#frag");
  });

  it.each([
    ["http://127.0.0.1/", "not-public"],
    ["http://0177.0.0.1/", "not-public"],
    ["http://2130706433/", "not-public"],
    ["http://0x7f.1/", "not-public"],
    ["http://127.1/", "not-public"],
    ["http://0/", "not-public"],
    ["http://[::1]/", "not-public"],
    ["http://[::ffff:127.0.0.1]/", "not-public"],
    ["http://[::ffff:7f00:1]/", "not-public"],
    ["http://[fe80::1]/", "not-public"],
    ["http://169.254.169.254/latest/meta-data", "not-public"],
    ["http://100.100.100.200/", "not-public"],
    ["http://localhost:8080/", "not-public"],
    ["http://foo.localhost/", "not-public"],
    ["http://intranet/", "not-public"],
    ["http://metadata.google.internal/", "not-public"],
    ["http://example.com:8080/", "bad-url"],
    ["https://example.com:22/", "bad-url"],
    ["https://example.com:8443/path", "bad-url"],
    ["http://example.com:6379/", "bad-url"],
    ["ftp://example.com/", "bad-url"],
    ["file:///etc/passwd", "bad-url"],
    ["javascript:alert(1)", "bad-url"],
    ["example.com/article", "bad-url"],
    ["https://user:pw@example.com/", "bad-url"],
    ["http://1.2.3.4.5/", "bad-url"],
    ["", "bad-url"],
    ["https://exa mple.com/", "bad-url"],
    ["https://example.com/" + "a".repeat(9000), "bad-url"],
  ])("%s → %s", (raw, code) => expect(codeOf(raw)).toBe(code));

  it.each(["http://example.com/", "https://example.com/", "http://example.com:80/", "https://example.com:443/x", "http://example.com:443/"])(
    "allows only the standard web ports: %s",
    (raw) => expect(() => checkUrl(raw)).not.toThrow(),
  );

  it("uses redirect wording when a redirect points at another port", () => {
    expect(() => checkUrl("https://example.com:8443/", true)).toThrow("That link redirects to something that isn't a web page.");
    expect(() => checkUrl("https://example.com:8443/")).toThrow(/ports \(80 and 443\)/);
  });

  it("explains what to type when the scheme is missing", () => {
    expect(() => checkUrl("example.com")).toThrow("Use a full link starting with https://");
  });

  it("uses redirect wording for later hops", () => {
    expect(() => checkUrl("http://10.0.0.1/", true)).toThrow("That link redirects to an address that isn't a public website.");
    expect(() => checkUrl("mailto:a@b.c", true)).toThrow("That link redirects to something that isn't a web page.");
  });
});
