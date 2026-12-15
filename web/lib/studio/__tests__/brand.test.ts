// The checks that keep a redesign true to the business's brand and apart from the studio's other pages.
// Run from app/web: `npx tsx --test lib/studio/__tests__/brand.test.ts`
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { brandFaults, brandOnPage, tooClose, type Brand } from "../brand";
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

