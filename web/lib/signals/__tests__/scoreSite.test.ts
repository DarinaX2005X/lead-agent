// Test suite written by Shelled AI (Vitest), ported 1:1 to node:test so it runs with the repo's
// existing dependencies: `node --import tsx --test lib/signals/__tests__/scoreSite.test.ts`
// or `npx tsx --test lib/signals/__tests__/scoreSite.test.ts` from app/web.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { scoreSite } from "../index";

const now = new Date("2025-01-15T00:00:00Z");
const fixture = (name: string): string => readFileSync(fileURLToPath(new URL(`../fixtures/${name}.html`, import.meta.url)), "utf8");
const ids = (html: string, url = "https://example.com") => scoreSite({ url, html, now }).signals.map((signal) => signal.id);

describe("scoreSite", () => {
  it("scores no HTTPS and honors finalUrl", () => {
    assert.ok(ids(fixture("no_https"), "http://example.com").includes("no_https"));
    assert.ok(ids(fixture("healthy_site"), "http://old.example").includes("no_https"));
    assert.equal(scoreSite({ url: "http://old.example", finalUrl: "https://new.example", html: fixture("healthy_site"), now }).https, true);
  });

  it("accepts viewport variants but rejects commented-out tags", () => {
    assert.equal(scoreSite({ url: "https://example.com", html: fixture("viewport_variants"), now }).viewportMeta, true);
    assert.ok(ids(fixture("no_viewport_meta")).includes("no_viewport_meta"));
    assert.ok(ids("<html><head><!-- <meta name=\"viewport\" content=\"width=device-width\"> --></head><body></body></html>").includes("no_viewport_meta"));
  });

  it("finds the latest static footer year and ignores JavaScript years", () => {
    const result = scoreSite({ url: "https://example.com", html: fixture("stale_copyright"), now });
    assert.equal(result.copyrightYear, 2016);
    const severity = result.signals.find((signal) => signal.id === "stale_copyright")?.severity ?? -1;
    // 2016 vs 2025: 9 years old, 0.55 + (9 - 3) * 0.30 / 7 = 0.807 on Shelled's linear scale (0.85 only from 10 years)
    assert.ok(Math.abs(severity - 0.807) < 0.01);
    assert.ok(!ids(fixture("js_written_year")).includes("stale_copyright"));
  });

  it("detects each supported booking widget only in embed-like markup", () => {
    const cases: Array<[string, string]> = [
      ["booking_positive_calendly", "Calendly"], ["booking_positive_square", "Square Appointments"],
      ["booking_positive_housecallpro", "House Call Pro"], ["booking_positive_servicetitan", "ServiceTitan"],
      ["booking_positive_jobber", "Jobber"], ["booking_positive_vagaro", "Vagaro"], ["booking_positive_booksy", "Booksy"],
      ["booking_positive_opentable", "OpenTable"], ["booking_positive_resy", "Resy"], ["booking_positive_zocdoc", "Zocdoc"],
    ];
    for (const [name, provider] of cases) {
      const result = scoreSite({ url: "https://example.com", html: fixture(name), now });
      assert.equal(result.bookingProvider, provider, name);
      assert.ok(result.signals.map((signal) => signal.id).includes("has_online_booking"), name);
    }
    assert.ok(!ids(fixture("booking_text_only")).includes("has_online_booking"));
  });

  it("handles tel link forms and reports a phone without a tel link", () => {
    assert.ok(ids(fixture("no_click_to_call")).includes("no_click_to_call"));
    assert.ok(!ids(fixture("tel_variants")).includes("no_click_to_call"));
  });

  it("does not treat customer examples, order IDs, or years as contact details", () => {
    for (const text of [
      "For freelance web designers. The phone number cannot be tapped. 520.745.1220 is plain text on the page.",
      "Demo: Call us at (555) 123-4567", "Fax: 555-123-4567", "Order 12345678901", "Open 2025-10-01",
      "Read the documentation. Start your free trial.", "Add to cart. $12.00. Order 10000003.",
    ]) {
      const found = ids("<html><body>" + text + "</body></html>");
      assert.ok(!found.includes("no_click_to_call") && !found.includes("no_online_booking"), text);
    }
    const html = "<html><body>Office (555) 123-4567</body></html>";
    assert.ok(scoreSite({ url: "https://test.example", html, businessPhone: "+1 555 123 4567" })
      .signals.some((s) => s.id === "no_click_to_call" && s.evidence.includes("555")));
  });

  it("only reports an offline appointment flow when the site supplies evidence", () => {
    const page = (extra: string) => ids("<html><body>Call our office to schedule an appointment. " + extra + "</body></html>");
    assert.ok(page("").includes("no_online_booking"));
    assert.ok(!page('<a href="/book">Choose time</a>').includes("no_online_booking"));
    assert.ok(!page('<form action="/appointments">Book online</form>').includes("no_online_booking"));
  });

  it("reports title, description, builder, and legacy issues", () => {
    assert.ok(ids(fixture("no_title")).includes("no_title"));
    assert.ok(ids(fixture("no_meta_description")).includes("no_meta_description"));
    assert.equal(scoreSite({ url: "https://example.com", html: fixture("builder_template"), now }).generator, "Wix");
    assert.ok(ids(fixture("builder_template")).includes("builder_template"));
    assert.ok(ids(fixture("flash_or_legacy")).includes("flash_or_legacy"));
  });

  it("claims nothing when our own visit failed: timeouts, refusals, 403s and bot walls", () => {
    for (const name of ["cloudflare_challenge", "access_denied"]) {
      const result = scoreSite({ url: "https://example.com", html: fixture(name), now });
      assert.equal(result.reachable, false, name);
      assert.equal(result.viewportMeta, null, name);
      assert.deepEqual(result.signals, [], name);
    }
    for (const fetchError of ["timeout", "unreachable", "blocked", "not_html", "http_error"] as const) {
      const r = scoreSite({ url: "https://example.com", html: null, fetchError, now });
      assert.equal(r.reachable, false, fetchError);
      assert.deepEqual(r.signals, [], fetchError);
    }
    assert.deepEqual(scoreSite({ url: "https://example.com", html: "<html><body>Forbidden</body></html>", httpStatus: 403, now }).signals, []);
    assert.deepEqual(scoreSite({ url: "https://example.com", html: "", now }).signals, []);
  });

  it("reports what any visitor meets too: a dead address, a parked domain, a server error, a missing page", () => {
    const dns = scoreSite({ url: "https://gone.example", html: null, fetchError: "dns_failed", now });
    assert.equal(dns.signals[0].id, "site_unreachable");
    assert.equal(dns.signals[0].severity, 0.95);
    assert.match(dns.signals[0].evidence, /gone\.example does not resolve/);
    const parked = scoreSite({ url: "https://example.com", html: fixture("parked_domain"), now });
    assert.deepEqual(parked.signals.map((s) => s.id), ["site_unreachable"]);
    assert.match(parked.signals[0].evidence, /parking page/);
    const down = scoreSite({ url: "https://example.com", html: "<html><body>Internal Server Error</body></html>", httpStatus: 500, now });
    assert.match(down.signals[0].evidence, /HTTP 500/);
    const missing = scoreSite({ url: "https://example.com", html: null, fetchError: "http_error", httpStatus: 404, now });
    assert.match(missing.signals[0].evidence, /page-not-found error, HTTP 404/);
    // a challenge page served with a 503 is a bot wall, not a broken server
    assert.deepEqual(scoreSite({ url: "https://example.com", html: fixture("cloudflare_challenge"), httpStatus: 503, now }).signals, []);
  });

  it("claims no absence on a page that was cut off before its head or footer ended", () => {
    const cut = `<html><head><script>${"x".repeat(5000)}`;
    const r = scoreSite({ url: "https://example.com", html: cut, now });
    for (const id of ["no_title", "no_viewport_meta", "no_meta_description", "no_online_booking", "no_click_to_call", "stale_copyright"])
      assert.ok(!r.signals.some((s) => s.id === id), id);
    const noFooterEnd = scoreSite({ url: "https://example.com", html: "<html><head><title>Acme</title><meta name='viewport' content='width=device-width'></head><body><p>Call 555-123-4567</p><div>© 2012 Acme", now });
    assert.ok(!noFooterEnd.signals.some((s) => s.id === "stale_copyright" || s.id === "no_click_to_call"));
  });

  it("reads a year range written with HTML entities as current", () => {
    const r = scoreSite({ url: "https://example.com", html: "<html><head><title>Acme</title></head><body><footer>&copy; Copyright 2004 &ndash; 2025 Acme Roofing</footer></body></html>", now });
    assert.equal(r.copyrightYear, 2025);
    assert.ok(!r.signals.some((s) => s.id === "stale_copyright"));
  });

  it("says what old markup it found, and a site builder alone never qualifies a lead", () => {
    const legacy = scoreSite({ url: "https://example.com", html: fixture("flash_or_legacy"), now }).signals.find((s) => s.id === "flash_or_legacy");
    assert.ok(legacy && /font tags|tables|Flash|WordPress \d/.test(legacy.evidence), legacy?.evidence);
    const wp = scoreSite({ url: "https://example.com", html: '<html><head><title>Acme</title><meta name="generator" content="WordPress 4.9.8"></head><body>x</body></html>', now });
    assert.match(wp.signals.find((s) => s.id === "flash_or_legacy")?.evidence ?? "", /WordPress 4\.9/);
    const wp5 = scoreSite({ url: "https://example.com", html: '<html><head><title>Acme</title><meta name="generator" content="WordPress 5.9"></head><body>x</body></html>', now });
    assert.ok(!wp5.signals.some((s) => s.id === "flash_or_legacy"));
    const builder = scoreSite({ url: "https://example.com", html: fixture("builder_template"), now }).signals.find((s) => s.id === "builder_template");
    assert.ok(builder && builder.severity < 0.3);
  });

  // Added after probing Shelled's first version with realistic pages (see header of ../index.ts).
  const page = (body: string) => `<!doctype html><html><head><title>Acme Plumbing</title><meta name="viewport" content="width=device-width"><meta name="description" content="Family plumbers serving Austin since 1990 with fast service."></head><body>${body}</body></html>`;
  it("does not treat a page that mentions Cloudflare or coming soon as a firewall page", () => {
    const a = scoreSite({ url: "https://acme.com", html: page("<p>Our site runs behind Cloudflare to stay fast and secure for every customer. Financing for large repair jobs is coming soon, and we will post the details here as soon as they are ready! <a href='tel:5551234567'>Call</a></p><footer>© 2025 Acme</footer>"), now });
    assert.equal(a.reachable, true);
    assert.ok(!a.signals.map((s) => s.id).includes("site_unreachable"));
  });
  it("does not call a small data table legacy layout", () => {
    const r = scoreSite({ url: "https://acme.com", html: page("<table><tr><td>Hours</td><td>9-5</td></tr></table><a href='tel:5551234567'>Call</a>"), now });
    assert.ok(!r.signals.map((s) => s.id).includes("flash_or_legacy"));
  });
  it("finds a stale copyright line outside a footer tag", () => {
    const r = scoreSite({ url: "https://acme.com", html: page("<div>© 2012 Acme Plumbing</div><a href='tel:5551234567'>Call</a>"), now });
    assert.equal(r.copyrightYear, 2012);
    assert.ok(r.signals.map((s) => s.id).includes("stale_copyright"));
  });

  // Security: hostile pages must not hang the scorer or smuggle text into evidence.
  it("scans pathological HTML quickly", () => {
    const hostile: Record<string, string> = {
      unclosedComments: "<!--".repeat(100_000),
      unclosedTags: "<a ".repeat(100_000),
      onlyLessThan: "<".repeat(300_000),
      unclosedMeta: `<meta name="viewport" content="`.repeat(20_000),
      unclosedScripts: "<script src=x>".repeat(30_000),
      longDigits: `<body>${"1".repeat(300_000)}</body>`,
      longSpaces: `<body>© ${" ".repeat(300_000)}2001</body>`,
      deepAttrs: `<a ${"b=\"c\" ".repeat(50_000)}>`,
      manyCopyrights: `<footer>${"© 1999 ".repeat(100_000)}</footer>`,
    };
    for (const [name, html] of Object.entries(hostile)) {
      const t = Date.now();
      const r = scoreSite({ url: "https://example.com", html, now });
      assert.ok(Array.isArray(r.signals), name);
      assert.ok(Date.now() - t < 1500, `${name} took ${Date.now() - t} ms`);
    }
  });

  it("builds evidence from fixed templates, with no markdown or page text", () => {
    const evil = "[pay now](http://evil.example/x) ![i](http://evil.example/p.png) <b>*bold*</b> `code`";
    const html = `<html><head><title>Home</title></head><body><p>${evil} 555-123-4567</p><footer>Copyright © 2010 ${evil}</footer></body></html>`;
    const results = [
      scoreSite({ url: "http://x.example", finalUrl: `http://legit.example/${evil}`, html, now }),
      scoreSite({ url: "https://x.example", html, now }),
      scoreSite({ url: "https://x.example", html: null, fetchError: `dns_failed ${evil}` as never, now }),
      scoreSite({ url: "https://x.example", html, httpStatus: 503, now }),
    ];
    let seen = 0;
    for (const r of results) {
      for (const s of r.signals) {
        seen++;
        assert.match(s.evidence, /^[^[\]()!*_`<>\n\r\\]*$/, s.evidence);
        assert.ok(!s.evidence.includes("evil"), s.evidence);
        assert.ok(s.evidence.length < 200, s.evidence);
      }
    }
    assert.ok(seen >= 6);
    const stale = results[1].signals.find((s) => s.id === "stale_copyright");
    assert.equal(stale?.evidence, "The footer still says © 2010.");
  });

  it("returns no negative signals for a healthy modern site", () => {
    const result = scoreSite({ url: "https://example.com", html: fixture("healthy_site"), now });
    assert.equal(result.reachable, true);
    assert.deepEqual(result.signals.filter((signal) => signal.id !== "has_online_booking"), []);
  });
});
