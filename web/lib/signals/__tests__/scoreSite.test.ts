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
    assert.ok(ids("<!-- <meta name=\"viewport\" content=\"width=device-width\"> -->").includes("no_viewport_meta"));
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

  it("reports title, description, builder, and legacy issues", () => {
    assert.ok(ids(fixture("no_title")).includes("no_title"));
    assert.ok(ids(fixture("no_meta_description")).includes("no_meta_description"));
    assert.equal(scoreSite({ url: "https://example.com", html: fixture("builder_template"), now }).generator, "Wix");
    assert.ok(ids(fixture("builder_template")).includes("builder_template"));
    assert.ok(ids(fixture("flash_or_legacy")).includes("flash_or_legacy"));
  });

  it("returns only site_unreachable for fetch failures and bot walls", () => {
    for (const name of ["cloudflare_challenge", "access_denied", "parked_domain"]) {
      const result = scoreSite({ url: "https://example.com", html: fixture(name), now });
      assert.equal(result.reachable, false, name);
      assert.equal(result.viewportMeta, null, name);
      assert.deepEqual(result.signals.map((signal) => signal.id), ["site_unreachable"], name);
    }
    assert.equal(scoreSite({ url: "https://example.com", html: null, fetchError: "dns_failed", now }).signals[0].severity, 0.95);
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

  it("returns no negative signals for a healthy modern site", () => {
    const result = scoreSite({ url: "https://example.com", html: fixture("healthy_site"), now });
    assert.equal(result.reachable, true);
    assert.deepEqual(result.signals.filter((signal) => signal.id !== "has_online_booking"), []);
  });
});
