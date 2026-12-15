// The checks that keep a redesign true to the business's brand and apart from the studio's other pages.
// Run from app/web: `npx tsx --test lib/studio/__tests__/brand.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { brandFaults, brandOnPage, brandText, contrastOf, darkFlip, lightGamut, lightSite, tooClose, type Brand } from "../brand";
import { keywordName, listingName, neutralName, shortName, stuffedName } from "../names";

const aloha: Brand = { source: "site", light: 0.92, field: "#ffffff", colours: [{ c: "#eb552a", share: 0.06, from: "logo" }, { c: "#1988bb", share: 0.02, from: "header" }] };
const teal: Brand = { source: "site", light: 0.9, field: "#ffffff", colours: [{ c: "#01a9c6", share: 0.1, from: "first screen" }] };

describe("brandFaults", () => {
  it("sends back a light, colourful brand turned dark", () => {
    assert.ok(brandFaults(aloha, { field: "#14213d", accent: "#eb552a" }).some((f) => /dark/.test(f)));
  });
  it("sends back a palette that drops every brand colour", () => {
    assert.ok(brandFaults(aloha, { field: "#ffffff", accent: "#2e7d32" }).some((f) => /none of their brand colours/.test(f)));
  });
  it("sends back a default warm cream for a cool brand, and keeps it for a warm one", () => {
    assert.ok(brandFaults(teal, { field: "#f6f1e6", accent: "#017f92" }).some((f) => /cream/.test(f)));
    assert.ok(!brandFaults(aloha, { field: "#faf4e9", accent: "#d4411a" }).some((f) => /cream/.test(f)));
  });
  it("passes a lifted version of their own brand", () => {
    assert.deepEqual(brandFaults(teal, { field: "#f4fbfc", accent: "#017f92", ink: "#10292e" }), []);
  });
});

describe("tooClose", () => {
  const recent = [{ field: "#14213d", accent: "#f2b544", display: "Anton" }];
  it("catches the same dark field with the same accent", () => {
    assert.match(tooClose({ field: "#102040", accent: "#e8b030", display: "Oswald" }, recent) ?? "", /repeats/);
  });
  it("lets a different page through", () => {
    assert.equal(tooClose({ field: "#ffffff", accent: "#eb552a", display: "Pacifico" }, recent), null);
  });
});

describe("brandOnPage", () => {
  it("notices when none of their colours reached the rendered page", () => {
    const pal = { light: 0.2, field: "#1c1c1c", top: [{ c: "#1c1c1c", share: 0.8 }], saturated: [{ c: "#2e9e4a", share: 0.05 }] };
    assert.ok(brandOnPage(aloha, [pal]));
    assert.equal(brandOnPage(aloha, [{ ...pal, saturated: [{ c: "#e95a2c", share: 0.05 }] }]), null);
  });
});

describe("names", () => {
  it("recognises a listing name stuffed with search words, and shortens it", () => {
    const stuffed = "Plumbers Near Me, Water Heater, and Plumbing Services of Phoenix";
    assert.equal(stuffedName(stuffed), true);
    assert.equal(shortName(stuffed), "Plumbers Near Me");
    assert.equal(stuffedName("Brimhall Family Dentistry, PLLC"), true);
    assert.equal(stuffedName("Prime Roofing"), false);
    assert.equal(shortName("Williams Flower & Gift - Portland Florist"), "Williams Flower & Gift");
  });
});

describe("search phrases are not names", () => {
  it("never shows a search phrase as a business name, and labels the business by what and where instead", () => {
    const listing = "Plumbers Near Me, Water Heater, and Plumbing Services of Phoenix";
    assert.equal(listingName(listing, "plumber", "Phoenix"), "Plumber in Phoenix");
    for (const n of ["Plumbers Near Me", "Best Plumber Phoenix", "Cheap Roofing Mesa", "Affordable Movers", "24/7 Locksmith", "Top Rated Dentist", "Plumbing Services of Phoenix"])
      assert.equal(keywordName(n, n.includes("Dentist") ? "dentist" : "plumber", ["Phoenix"]), true, n);
    for (const n of ["Prime Roofing", "All Aloha Plumbing", "Roofing Pros", "Brimhall Family Dentistry", "Top Hat Chimney"])
      assert.equal(keywordName(n, "roofing_contractor", ["Mesa"]), false, n);
  });
  it("prefers a name read from their signs, then the listing's head, then the plain label", () => {
    assert.equal(listingName("Prime Roofing", "roofing_contractor", "Mesa"), "Prime Roofing");
    assert.equal(listingName("Plumbers Near Me - Phoenix", "plumber", "Phoenix", "Saguaro Plumbing"), "Saguaro Plumbing");
    assert.equal(listingName("Williams Flower & Gift - Portland Florist", "florist", "Portland"), "Williams Flower & Gift");
    assert.equal(neutralName("roofing_contractor", "Mesa"), "Roofing contractor in Mesa");
    assert.equal(neutralName(null, null), null);
  });
});

// the brands the studio really measured: a white site full of photos measures about 0.65, not 0.9
const brimhall: Brand = { source: "site", light: 0.65, field: "#ffffff", colours: [{ c: "#01a9c6", share: 0.096, from: "first screen" }, { c: "#a9b657", share: 0.017, from: "first screen" }] };
const chattanooga: Brand = { source: "site", light: 0.64, field: "#969184", colours: [{ c: "#77c5e5", share: 1.7, from: "header" }, { c: "#389d32", share: 0.17, from: "header" }, { c: "#ffe54f", share: 0.14, from: "header" }, { c: "#000088", share: 0.02, from: "first screen" }] };
const shearer: Brand = { source: "site", light: 0.7, field: "#ffffd9", colours: [{ c: "#96ba37", share: 0.24, from: "logo" }, { c: "#013877", share: 0.13, from: "header" }, { c: "#772b1a", share: 0.04, from: "header" }] };
const nightclub: Brand = { source: "site", light: 0.2, field: "#0b0b12", colours: [{ c: "#ff2d95", share: 0.1, from: "logo" }] };
const pal = (top: [string, number][]) => ({ light: 0.5, field: top[0][0], top: top.map(([c, share]) => ({ c, share })), saturated: [] });

describe("light sites stay light", () => {
  it("knows a white site full of photos is light, and says so", () => {
    for (const b of [brimhall, chattanooga, shearer]) assert.equal(lightSite(b), true);
    assert.equal(lightSite(nightclub), false);
    assert.match(brandText(brimhall), /Their site is light/);
  });
  it("sends back the dark systems the reruns chose", () => {
    assert.ok(brandFaults(brimhall, { field: "#07545f", accent: "#c99a4a" }).some((f) => f.startsWith("DARK FIELD")));
    assert.ok(brandFaults(chattanooga, { field: "#050e4d", accent: "#ffe54f" }).some((f) => f.startsWith("DARK FIELD")));
    assert.ok(!brandFaults(nightclub, { field: "#120d1a", accent: "#ff2d95" }).some((f) => f.startsWith("DARK FIELD")));
  });
  it("blocks a rendered page whose first screen is mostly dark, field or hero band", () => {
    assert.match(darkFlip(shearer, [{ width: 1440, palette: pal([["#772b1a", 0.46], ["#fdf6e0", 0.3]]) }]) ?? "", /46% of the new first screen at 1440 px is dark/);
    assert.equal(darkFlip(shearer, [{ width: 1440, palette: pal([["#fdf6e0", 0.7], ["#772b1a", 0.08]]) }]), null);
    assert.equal(darkFlip(nightclub, [{ width: 390, palette: pal([["#0b0b12", 0.8]]) }]), null);
  });
  it("sets a light system in their own hue, with readable ink and accent", () => {
    const g = lightGamut(brimhall, { field: "#07545f", accent: "#c99a4a", ink: "#f5f5f5" });
    assert.ok(contrastOf(g.ink, g.field) >= 7, `ink ${g.ink} on ${g.field}`);
    assert.ok(contrastOf(g.quiet, g.field) >= 4.5, `quiet ${g.quiet} on ${g.field}`);
    assert.ok(contrastOf(g.on_accent, g.accent) >= 4.5, `on_accent ${g.on_accent} on ${g.accent}`);
    assert.equal(brandFaults(brimhall, g).some((f) => f.startsWith("DARK FIELD")), false);
  });
});
