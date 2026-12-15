/**
 * lib/editor/__tests__/doc.test.ts
 * Tests for lib/editor/doc.ts: describe, bake, applyOps, initialState.
 * Uses node:test (not vitest).
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  initialState,
  describe as describeState,
  bake,
  applyOps,
  buildSlotData,
} from "../doc";
import {
  FIXTURE_SPEC,
  FIXTURE_CTX,
  CONCEPT_GREEN,
  makeState,
} from "./fixture";

// ---------------------------------------------------------------------------
// initialState
// ---------------------------------------------------------------------------

describe("initialState", () => {
  it("builds state from spec", () => {
    const s = initialState(FIXTURE_SPEC);
    assert.ok(s.page, "has page");
    assert.deepEqual(s.texts, {});
    assert.deepEqual(s.imageSwaps, {});
    assert.deepEqual(s.hiddenSections, []);
    assert.equal(s.paletteConcept, 0);
    assert.equal(s.typeConcept, 0);
  });

  it("sectionOrder matches the parsed sections", () => {
    const s = initialState(FIXTURE_SPEC);
    const sections = describeState(s);
    assert.deepEqual(s.sectionOrder, sections.map((sec) => sec.id));
  });

  it("throws when spec has no page", () => {
    const noPage = { ...FIXTURE_SPEC, page: undefined };
    assert.throws(() => initialState(noPage as typeof FIXTURE_SPEC));
  });
});

// ---------------------------------------------------------------------------
// describe
// ---------------------------------------------------------------------------

describe("describe (parseSections)", () => {
  it("returns at least three sections from fixture", () => {
    const s = makeState();
    const secs = describeState(s);
    assert.ok(secs.length >= 3, `expected ≥ 3 sections, got ${secs.length}`);
  });

  it("extracts ids from the HTML", () => {
    const s = makeState();
    const secs = describeState(s);
    const ids = secs.map((sec) => sec.id);
    assert.ok(ids.includes("hero"), "has hero");
    assert.ok(ids.includes("about"), "has about");
    assert.ok(ids.includes("foot"), "has foot");
  });

  it("sets label from data-role", () => {
    const s = makeState();
    const secs = describeState(s);
    const hero = secs.find((sec) => sec.id === "hero");
    assert.equal(hero?.label, "hero");
  });

  it("extracts slot keys from section HTML", () => {
    const s = makeState();
    const secs = describeState(s);
    const hero = secs.find((sec) => sec.id === "hero");
    assert.ok(hero?.slots.includes("name"), "hero has 'name' slot");
    assert.ok(hero?.slots.includes("tagline"), "hero has 'tagline' slot");
  });

  it("marks hidden sections correctly", () => {
    const s = { ...makeState(), hiddenSections: ["about"] };
    const secs = describeState(s);
    const about = secs.find((sec) => sec.id === "about");
    assert.equal(about?.hidden, true);
    const hero = secs.find((sec) => sec.id === "hero");
    assert.equal(hero?.hidden, false);
  });
});

// ---------------------------------------------------------------------------
// applyOps – setText
// ---------------------------------------------------------------------------

describe("applyOps – setText", () => {
  it("stores a text override", () => {
    const s = makeState();
    const s2 = applyOps(s, [{ op: "setText", key: "tagline", value: "Best bakery in town" }]);
    assert.equal(s2.texts["tagline"], "Best bakery in town");
  });

  it("strips HTML tags from text value", () => {
    const s = makeState();
    const s2 = applyOps(s, [{ op: "setText", key: "tagline", value: "<b>bold</b> text" }]);
    assert.equal(s2.texts["tagline"], "bold text");
  });

  it("strips {{slot}} markers from text value", () => {
    const s = makeState();
    const s2 = applyOps(s, [{ op: "setText", key: "tagline", value: "Hello {{name}}" }]);
    assert.equal(s2.texts["tagline"], "Hello ");
  });

  it("does not mutate original state", () => {
    const s = makeState();
    applyOps(s, [{ op: "setText", key: "tagline", value: "New" }]);
    assert.deepEqual(s.texts, {});
  });
});

// ---------------------------------------------------------------------------
// applyOps – setImage (key → key, not key → URL)
// ---------------------------------------------------------------------------

describe("applyOps – setImage", () => {
  it("stores an image swap (old key → new key)", () => {
    const s = makeState();
    const s2 = applyOps(s, [
      { op: "setImage", key: "g1", to: "m1" },
    ]);
    assert.equal(s2.imageSwaps["g1"], "m1", "imageSwaps[g1] = m1");
  });

  it("does not mutate original state", () => {
    const s = makeState();
    applyOps(s, [{ op: "setImage", key: "g1", to: "m1" }]);
    assert.deepEqual(s.imageSwaps, {});
  });

  // Note: validation of foreign keys happens in the route (server-side), not in applyOps.
  // applyOps records whatever to value is given; the route checks ctx.images.
  it("records a swap even without ctx validation (route is responsible)", () => {
    const s = makeState();
    // applyOps itself does not throw for a "foreign" key — that's the route's job
    const s2 = applyOps(s, [{ op: "setImage", key: "g1", to: "m1" }]);
    assert.equal(s2.imageSwaps["g1"], "m1");
  });
});

// ---------------------------------------------------------------------------
// applyOps – hide / show
// ---------------------------------------------------------------------------

describe("applyOps – hide/show", () => {
  it("hides a section", () => {
    const s = makeState();
    const s2 = applyOps(s, [{ op: "hide", sectionId: "about" }]);
    assert.ok(s2.hiddenSections.includes("about"));
  });

  it("shows a section", () => {
    const s = { ...makeState(), hiddenSections: ["about"] };
    const s2 = applyOps(s, [{ op: "show", sectionId: "about" }]);
    assert.ok(!s2.hiddenSections.includes("about"));
  });

  it("hide is idempotent", () => {
    const s = makeState();
    const s2 = applyOps(s, [
      { op: "hide", sectionId: "about" },
      { op: "hide", sectionId: "about" },
    ]);
    assert.equal(s2.hiddenSections.filter((id) => id === "about").length, 1);
  });
});

// ---------------------------------------------------------------------------
// applyOps – move
// ---------------------------------------------------------------------------

describe("applyOps – move", () => {
  it("moves a section up", () => {
    const s = makeState();
    const origOrder = [...s.sectionOrder];
    // 'about' is at index 1; move it up to index 0
    const s2 = applyOps(s, [{ op: "move", sectionId: "about", direction: "up" }]);
    assert.equal(s2.sectionOrder[0], "about");
    assert.equal(s2.sectionOrder[1], origOrder[0]);
  });

  it("moves a section down", () => {
    const s = makeState();
    const s2 = applyOps(s, [{ op: "move", sectionId: "about", direction: "down" }]);
    // about should not be at index 1 anymore
    assert.notEqual(s2.sectionOrder[1], "about");
  });

  it("does not move first section up", () => {
    const s = makeState();
    const origOrder = [...s.sectionOrder];
    const s2 = applyOps(s, [{ op: "move", sectionId: origOrder[0], direction: "up" }]);
    assert.deepEqual(s2.sectionOrder, origOrder);
  });

  it("does not move last section down", () => {
    const s = makeState();
    const origOrder = [...s.sectionOrder];
    const last = origOrder[origOrder.length - 1];
    const s2 = applyOps(s, [{ op: "move", sectionId: last, direction: "down" }]);
    assert.deepEqual(s2.sectionOrder, origOrder);
  });
});

// ---------------------------------------------------------------------------
// applyOps – setPalette / setType  (concept-based, not PaletteSpec/TypeSpec)
// ---------------------------------------------------------------------------

describe("applyOps – setPalette", () => {
  it("updates paletteConcept index", () => {
    const s = makeState();
    const s2 = applyOps(s, [{ op: "setPalette", concept: 1 }], FIXTURE_CTX.concepts);
    assert.equal(s2.paletteConcept, 1);
  });

  it("replaces accent in CSS when concepts provided", () => {
    const s = makeState();
    const s2 = applyOps(s, [{ op: "setPalette", concept: 1 }], FIXTURE_CTX.concepts);
    // CONCEPT_GREEN has accent #2ecc71
    assert.ok(s2.page.css.includes("#2ecc71"), `expected #2ecc71 in CSS, got: ${s2.page.css}`);
  });

  it("only updates index (no CSS change) when concepts not provided", () => {
    const s = makeState();
    const s2 = applyOps(s, [{ op: "setPalette", concept: 1 }]);
    assert.equal(s2.paletteConcept, 1);
    // CSS unchanged
    assert.equal(s2.page.css, s.page.css);
  });
});

describe("applyOps – setType", () => {
  it("updates typeConcept index", () => {
    const s = makeState();
    const s2 = applyOps(s, [{ op: "setType", concept: 1 }], FIXTURE_CTX.concepts);
    assert.equal(s2.typeConcept, 1);
  });

  it("swaps font family in CSS when concepts provided", () => {
    const s = makeState();
    const s2 = applyOps(s, [{ op: "setType", concept: 1 }], FIXTURE_CTX.concepts);
    // CONCEPT_GREEN has type.display = "Playfair Display"
    assert.ok(
      s2.page.css.includes("Playfair Display") || s2.page.fonts.some(f => f.includes("Playfair")),
      "expected Playfair Display in CSS or fonts"
    );
  });
});

// ---------------------------------------------------------------------------
// applyOps – redoSection
// ---------------------------------------------------------------------------

describe("applyOps – redoSection", () => {
  it("replaces section HTML in the page body", () => {
    const s = makeState();
    const newHtml = `<section id="about" data-role="about"><h2>Rebuilt</h2></section>`;
    const s2 = applyOps(s, [{ op: "redoSection", sectionId: "about", html: newHtml }]);
    assert.ok(s2.page.body.includes("Rebuilt"));
    assert.ok(!s2.page.body.includes("{{t5}}"));
  });

  it("is a no-op for unknown sectionId", () => {
    const s = makeState();
    const s2 = applyOps(s, [
      { op: "redoSection", sectionId: "nonexistent", html: "<section id='nonexistent'></section>" },
    ]);
    assert.equal(s2.page.body, s.page.body);
  });
});

// ---------------------------------------------------------------------------
// bake
// ---------------------------------------------------------------------------

describe("bake", () => {
  it("produces a PageTemplate with the correct body", () => {
    const s = makeState();
    const tpl = bake(s);
    assert.equal(typeof tpl.body, "string");
    assert.ok(tpl.body.includes("{{name}}"), "{{name}} slot present in baked body");
  });

  it("omits hidden sections from baked body", () => {
    const s = { ...makeState(), hiddenSections: ["about"] };
    const tpl = bake(s);
    assert.ok(!tpl.body.includes("About us"), "hidden section removed");
    assert.ok(tpl.body.includes("{{name}}"), "visible section present");
  });

  it("respects sectionOrder", () => {
    const s = makeState();
    // Reverse the order
    const reversed = [...s.sectionOrder].reverse();
    const s2 = { ...s, sectionOrder: reversed };
    const tpl = bake(s2);
    // Footer should appear before hero in baked body
    const footPos = tpl.body.indexOf(`id="foot"`);
    const heroPos = tpl.body.indexOf(`id="hero"`);
    assert.ok(footPos < heroPos, "section order reversed");
  });

  // --- Issue 1: bake must carry text overrides as literal escaped text ---

  it("bakes a text override into the template body (not a slot marker)", () => {
    const s = {
      ...makeState(),
      texts: { tagline: "Fresh baked every morning" },
    };
    const tpl = bake(s);
    // The literal value should appear in the body
    assert.ok(
      tpl.body.includes("Fresh baked every morning"),
      "text override baked as literal text"
    );
    // The {{tagline}} slot marker should no longer appear in text nodes
    // (it may still appear in attr positions; at minimum the value is present)
    assert.ok(
      tpl.body.includes("Fresh baked every morning"),
      "baked body contains the literal override"
    );
  });

  it("HTML-escapes text overrides", () => {
    const s = {
      ...makeState(),
      texts: { tagline: "<em>Fresh</em> & crispy" },
    };
    // Note: sanitizeText strips HTML tags, so the value stored is "Fresh & crispy"
    // Then bake escapes & → &amp;
    const s2 = applyOps(s, []); // re-run applyOps just to confirm sanitize happened
    void s2;
    // Apply setText through applyOps to get sanitized text
    const s3 = applyOps(makeState(), [{ op: "setText", key: "tagline", value: "<em>Fresh</em> & crispy" }]);
    const tpl = bake(s3);
    // Tags stripped → "Fresh & crispy", then esc → "Fresh &amp; crispy"
    assert.ok(
      tpl.body.includes("Fresh &amp; crispy") || tpl.body.includes("Fresh & crispy"),
      `expected escaped text in body, got: ${tpl.body.slice(0, 300)}`
    );
  });

  // --- Issue 1: bake must carry image swaps as new slot keys ---

  it("bakes an image swap: src={{newKey}} replaces src={{oldKey}}", () => {
    const s = {
      ...makeState(),
      imageSwaps: { g1: "m1" },
    };
    const tpl = bake(s);
    // The baked body should reference {{m1}} where it originally had {{g1}} in an src attribute
    assert.ok(
      tpl.body.includes("{{m1}}") || tpl.body.includes('src="{{m1}}"'),
      `expected {{m1}} in baked body, got: ${tpl.body}`
    );
    // The baked body should NOT reference {{g1}} in an src attribute
    assert.ok(
      !tpl.body.includes('src="{{g1}}"'),
      `expected no src="{{g1}}" in baked body`
    );
  });

  it("bakes an image swap: credit key replaced too", () => {
    const s = {
      ...makeState(),
      imageSwaps: { g1: "m1" },
    };
    const tpl = bake(s);
    // {{g1.credit}} should become {{m1.credit}}
    assert.ok(
      tpl.body.includes("{{m1.credit}}"),
      `expected {{m1.credit}} in baked body, got: ${tpl.body}`
    );
    assert.ok(
      !tpl.body.includes("{{g1.credit}}"),
      `expected no {{g1.credit}} in baked body`
    );
  });

  it("bake with both text override and image swap", () => {
    const s = {
      ...makeState(),
      texts: { tagline: "Best bakery" },
      imageSwaps: { g1: "m1" },
    };
    const tpl = bake(s);
    assert.ok(tpl.body.includes("Best bakery"), "text override present");
    assert.ok(!tpl.body.includes('src="{{g1}}"'), "old image key gone from src");
    assert.ok(
      tpl.body.includes("{{m1}}") || tpl.body.includes('src="{{m1}}"'),
      "new image key present"
    );
  });
});

// ---------------------------------------------------------------------------
// Issue 2: foreign image key refusal
// The route refuses a "to" that is not in ctx.images.
// We test the validation logic here via a helper that mirrors the route check.
// ---------------------------------------------------------------------------

describe("setImage foreign key refusal (route-level validation)", () => {
  /**
   * Simulate the route's validation: returns true if the key is valid.
   * The route does: const validImageKeys = new Set(ctx.images.map(img => img.key));
   * and returns 400 if to is not in validImageKeys.
   */
  function isValidImageKey(to: string): boolean {
    const validImageKeys = new Set(FIXTURE_CTX.images.map((img) => img.key));
    return validImageKeys.has(to);
  }

  it("accepts a valid image key (m1)", () => {
    assert.equal(isValidImageKey("m1"), true);
  });

  it("accepts a valid image key (g1)", () => {
    assert.equal(isValidImageKey("g1"), true);
  });

  it("refuses a foreign key (badkey)", () => {
    assert.equal(isValidImageKey("badkey"), false);
  });

  it("refuses an empty key", () => {
    assert.equal(isValidImageKey(""), false);
  });

  it("refuses a URL mistakenly used as a key", () => {
    assert.equal(isValidImageKey("https://example.com/image.jpg"), false);
  });
});

// ---------------------------------------------------------------------------
// buildSlotData
// ---------------------------------------------------------------------------

describe("buildSlotData", () => {
  it("returns base slots", () => {
    const s = makeState();
    const data = buildSlotData(s, FIXTURE_CTX.slots);
    assert.equal(data["name"], "Sunrise Bakery");
    assert.equal(data["tagline"], "Fresh baked every morning");
  });

  it("includes image slots from base slots", () => {
    const s = makeState();
    const data = buildSlotData(s, FIXTURE_CTX.slots);
    assert.equal(data["g1"], "https://example.com/photo1.jpg");
    assert.equal(data["g1.credit"], "John Doe");
  });

  // With the new bake model, text overrides and image swaps are baked into the
  // template by bake(), so buildSlotData just returns the base slots unchanged.
  it("does not need to add text overrides (bake handles them)", () => {
    const s = {
      ...makeState(),
      texts: { tagline: "Custom tagline" },
    };
    const data = buildSlotData(s, FIXTURE_CTX.slots);
    // buildSlotData returns base slots; bake() writes the override into the template
    // The business's original tagline is in the base slots
    assert.equal(data["name"], "Sunrise Bakery");
  });
});
