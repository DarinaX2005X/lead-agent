// The owner's proof page speaks plainly: no pixel counts, browser names or vague old-markup claims, and
// the designer's profile only ever yields web addresses. Run from app/web:
// `npx tsx --conditions=react-server --test lib/pitch/__tests__/plain.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { madeNote, plainReading, vagueLegacy } from "../plain";
import { designerFrom, priceLine, webUrl } from "../designer";

const JARGON = /\bpx\b|Chrome|font tags?|markup|frames or Flash|contrast/i;

describe("plain words", () => {
  it("rewrites measured findings without pixels or browser names", () => {
    const cases = [
      { title: "Wider than the screen", fact: "The page is 615 px wide on a 390 px phone screen.", meaning: "It slides sideways under the thumb and part of it sits off the screen." },
      { title: "Text too small to read", fact: "38% of the words show smaller than 12 px on a phone screen.", meaning: "Most people need about 16 px to read without zooming, so they squint or leave." },
      { title: "Links too small to tap", fact: "21 of 52 links and buttons are smaller than 32 px on the screen.", meaning: "A thumb easily hits the wrong one." },
      { title: "Slow to open on a phone", fact: "The page was still loading after 8 seconds in Chrome on a phone.", meaning: "Many visitors give up." },
      { title: "Not built for phones", fact: "There is no mobile layout, so the browser shrinks the whole desktop page to 40% of its size and most words show about 6 px tall.", meaning: "Visitors have to pinch and zoom." },
      { title: "Built the old way", fact: "The page still uses font tags, markup from the 1990s that modern sites dropped long ago.", meaning: "Hard to update." },
      { title: "Marked “Not secure”", fact: "The site loads over plain http, without encryption.", meaning: "Chrome shows “Not secure” next to the address." },
    ];
    for (const c of cases) {
      const out = plainReading(c);
      assert.doesNotMatch(`${out.title} ${out.fact} ${out.meaning}`, JARGON, JSON.stringify(out));
    }
    assert.match(plainReading(cases[0]).fact, /1\.6 times as wide/);
    assert.match(plainReading(cases[5]).fact, /1990s/);
  });
  it("names which old technique was found, and holds back a finding that does not say", () => {
    assert.match(plainReading({ title: "Built the old way", fact: "The page still embeds Flash, which no browser has played since 2021.", meaning: "" }).fact, /Flash/);
    assert.match(plainReading({ title: "Built the old way", fact: "The page still uses frameset tags, markup from the 1990s.", meaning: "" }).fact, /frames/);
    assert.equal(vagueLegacy({ title: "Built the old way", fact: "Uses page markup from the early 2000s (font tags, frames or Flash)." }), true);
    assert.equal(vagueLegacy({ title: "Built the old way", fact: "Legacy markup or an outdated platform was found." }), true);
    assert.equal(vagueLegacy({ title: "Built the old way", fact: "The page still uses font tags, markup from the 1990s." }), false);
  });
  it("says how the redesign was made without counts or tool names", () => {
    for (const w of [true, false]) assert.doesNotMatch(madeNote(w), /Chrome|real computer|checked \d|times for|contrast/i);
  });
});

describe("designer profile", () => {
  it("keeps only web addresses and sensible values", () => {
    assert.equal(webUrl("javascript:alert(1)"), null);
    assert.equal(webUrl("data:image/png;base64,AAAA"), null);
    assert.equal(webUrl("https://user:pw@example.com"), null);
    assert.equal(webUrl("http://localhost"), null);
    assert.equal(webUrl("https://dana.design/work"), "https://dana.design/work");
    const d = designerFrom({ sender: "s1", name: "  Dana   Reyes ", portfolio_url: "javascript:x", price_from_usd: "1500", timeline: "2 weeks", logo_url: "ftp://x.example/a.png", payment_url: "https://pay.example/dana" });
    assert.deepEqual(d, { name: "Dana Reyes", portfolioUrl: null, priceFromUsd: 1500, timeline: "2 weeks", paymentUrl: "https://pay.example/dana", logoUrl: null });
    assert.equal(designerFrom({ sender: "s1", price_from_usd: -5 }), null);
    assert.equal(priceLine(1500), "From $1,500");
  });
});

describe("site and listing disagree", () => {
  it("names the number and town their site shows against the listing", async () => {
    const { listingMismatch } = await import("../mismatch");
    const m = listingMismatch("All Aloha Plumbing San Diego (619) 613-2147 Page not found", { phone: "(480) 447-8153", city: "Tempe" });
    assert.equal(m?.fact, "Their website shows a San Diego number, (619) 613-2147, but their Google listing gives (480) 447-8153 in Tempe.");
    assert.equal(listingMismatch("Call (480) 447-8153 or 480.447.8153", { phone: "+1 480-447-8153", city: "Tempe" }), null);
    assert.equal(listingMismatch("No phone on the page", { phone: "(480) 447-8153", city: "Tempe" }), null);
    assert.equal(listingMismatch("Call 555 123 4567", { phone: null, city: "Tempe" }), null);
  });
});
