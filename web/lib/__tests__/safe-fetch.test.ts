// The web app's guard for fetching a business's site or its images (lib/safe-fetch.ts): every hop is
// checked before connecting, and every connection resolves the name itself and refuses loopback,
// private, link-local, CGNAT, ULA and other non-public addresses, v4 and v6, so DNS rebinding and
// redirects to the inside cannot slip past.
// Run from app/web: `npx tsx --conditions=react-server --test lib/__tests__/safe-fetch.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns/promises";
import { allowedUrl, fetchImage, fetchPage, isPublicIp } from "../safe-fetch";

describe("isPublicIp", () => {
  it("refuses every non-public range", () => {
    for (const ip of ["127.0.0.1", "10.0.0.1", "172.31.255.255", "192.168.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "fe80::1", "fc00::1", "fd00::1", "::ffff:127.0.0.1", "64:ff9b::a00:1", "2002:a00:1::", "ff02::1"])
      assert.equal(isPublicIp(ip), false, ip);
  });
  it("accepts public unicast", () => {
    for (const ip of ["8.8.8.8", "2606:4700:4700::1111", "::ffff:1.1.1.1"]) assert.equal(isPublicIp(ip), true, ip);
  });
});

describe("allowedUrl (checked on the first URL and on every redirect hop)", () => {
  it("refuses literals of the inside, other schemes, credentials and odd ports", () => {
    for (const u of ["http://127.0.0.1/", "http://0x7f.1/", "http://2130706433/", "http://[::1]/", "http://[fd00::1]/", "http://169.254.169.254/", "http://localhost/", "http://x.localhost/", "http://metadata.google.internal/", "file:///etc/passwd", "gopher://example.com/", "http://user:pw@example.com/", "http://example.com:22/"])
      assert.equal(allowedUrl(new URL(u)), false, u);
  });
  it("accepts ordinary public addresses", () => {
    for (const u of ["https://example.com/", "http://example.com:8080/x", "https://8.8.8.8/"]) assert.equal(allowedUrl(new URL(u)), true, u);
  });
});

describe("fetch through the guarded connection", () => {
  it("refuses a public name that resolves to loopback (as a page and as an image)", async (t) => {
    const addrs = await dns.lookup("localtest.me", { all: true }).catch(() => []);
    if (!addrs.length) return t.skip("no DNS here");
    const page = await fetchPage("http://localtest.me/", { timeoutMs: 4000 });
    assert.equal(page.error, "blocked");
    const img = await fetchImage("http://localtest.me/a.png", { timeoutMs: 4000 });
    assert.deepEqual(img, { ok: false, error: "blocked" });
  });
  it("refuses literal inside addresses before any connection", async () => {
    assert.equal((await fetchPage("http://169.254.169.254/latest/meta-data/")).error, "blocked");
    assert.deepEqual(await fetchImage("http://[::1]/x.png"), { ok: false, error: "blocked" });
  });
});
