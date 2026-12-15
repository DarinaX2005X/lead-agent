/**
 * lib/editor/__tests__/fixture.ts
 * Shared test fixture: a minimal CouldBeSpec with a page template,
 * an EditorContext, and helpers for building test states.
 *
 * Uses node:test compatible values only (no vitest globals).
 *
 * Note: PaletteSpec and TypeSpec do NOT exist in the real @/lib/couldbe.
 * Palette/type data lives in EditorContext.concepts (Concept[]).
 */

import type { CouldBeSpec } from "@/lib/couldbe";
import type { PageTemplate, SlotData } from "@/lib/couldbe/html";
import type { EditorContext, Concept } from "@/lib/editor/context";
import type { EditorState } from "@/lib/editor/doc";
import { initialState } from "@/lib/editor/doc";

// ---------------------------------------------------------------------------
// Minimal page template with two sections and one image slot
// ---------------------------------------------------------------------------

export const FIXTURE_PAGE: PageTemplate = {
  body: `<header id="hero" data-role="hero">
  <h1>{{name}}</h1>
  <p>{{tagline}}</p>
  <a href="tel:{{tel}}">{{phone}}</a>
</header>
<section id="about" data-role="about">
  <h2>About us</h2>
  <p>{{t5}}</p>
  {{#rating}}<span class="rating">★ {{rating}} ({{reviews_count}} reviews)</span>{{/rating}}
</section>
<section id="gallery" data-role="gallery">
  <img src="{{g1}}" alt="Gallery photo">
  <p>{{g1.credit}}</p>
</section>
<footer id="foot" data-role="footer">
  <p>© {{name}}</p>
</footer>`,
  css: `:root {
  --field: #ffffff;
  --surface: #f5f5f5;
  --ink: #111111;
  --quiet: #666666;
  --accent: #4ba3e3;
  --on-accent: #ffffff;
  --font-display: 'Inter', sans-serif;
  --font-body: 'Inter', sans-serif;
}
body { font-family: var(--font-body); margin: 0; }
header { background: var(--accent); color: var(--on-accent); padding: 2rem; }
section { padding: 2rem; }
footer { background: var(--surface); padding: 1rem; }`,
  fonts: ["https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap"],
};

// ---------------------------------------------------------------------------
// Concepts for test (replaces PaletteSpec/TypeSpec)
// ---------------------------------------------------------------------------

export const CONCEPT_BLUE: Concept = {
  label: "Ocean Blue",
  gamut: {
    field: "#ffffff",
    surface: "#f0f5ff",
    ink: "#0d1a2e",
    quiet: "#5a7ea0",
    accent: "#4ba3e3",
    on_accent: "#ffffff",
  },
  type: {
    display: "Inter",
    body: "Inter",
  },
  fontsUrl: "https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap",
};

export const CONCEPT_GREEN: Concept = {
  label: "Forest Green",
  gamut: {
    field: "#ffffff",
    surface: "#f0fff4",
    ink: "#0d2e1a",
    quiet: "#5a8070",
    accent: "#2ecc71",
    on_accent: "#ffffff",
  },
  type: {
    display: "Playfair Display",
    body: "Source Serif 4",
  },
  fontsUrl:
    "https://fonts.googleapis.com/css2?family=Playfair+Display:wght@700&family=Source+Serif+4&display=swap",
};

// ---------------------------------------------------------------------------
// Minimal CouldBeSpec
// ---------------------------------------------------------------------------

export const FIXTURE_SPEC: CouldBeSpec = {
  v: 1,
  palette: "enamel-blue",
  type: "sign",
  hero: "board",
  lead: "rating",
  sections: ["services", "reviews"],
  voice: "plain",
  copy: { headline: "Fresh baked every morning", sub: null, cta: null, servicesTitle: null, reviewsTitle: null, serviceNotes: [] },
  siteFacts: { since: null, licence: null, promise: null },
  page: FIXTURE_PAGE,
} as CouldBeSpec;

// ---------------------------------------------------------------------------
// Slot data
// ---------------------------------------------------------------------------

export const FIXTURE_SLOTS: SlotData = {
  name: "Sunrise Bakery",
  tagline: "Fresh baked every morning",
  phone: "(503) 555-0123",
  tel: "5035550123",
  rating: "4.8",
  reviews_count: "142",
  t5: "We've been baking in Portland since 1987.",
  g1: "https://example.com/photo1.jpg",
  "g1.credit": "John Doe",
  m1: "https://example.com/meal1.jpg",
  "m1.credit": "Chef Smith",
};

// ---------------------------------------------------------------------------
// EditorContext
// ---------------------------------------------------------------------------

export const FIXTURE_CTX: EditorContext = {
  slug: "sunrise-bakery",
  name: "Sunrise Bakery",
  title: "Sunrise Bakery – Portland's Favourite",
  description: "Portland's favorite bakery since 1987.",
  published: FIXTURE_SPEC,
  slots: FIXTURE_SLOTS,
  images: [
    { key: "g1", src: "https://example.com/photo1.jpg", alt: "Bakery front", credit: "John Doe" },
    { key: "m1", src: "https://example.com/meal1.jpg", alt: "Fresh bread", credit: "Chef Smith" },
  ],
  concepts: [CONCEPT_BLUE, CONCEPT_GREEN],
  chosen: 0,
  source: "https://sunrise-bakery.example.com",
  imageSources: { m1: "https://sunrise-bakery.example.com/img/bread.jpg" },
};

// ---------------------------------------------------------------------------
// Factory helpers
// ---------------------------------------------------------------------------

/** Build an initial EditorState from the fixture spec */
export function makeState(): EditorState {
  return initialState(FIXTURE_SPEC);
}

/** A state with 'about' section hidden */
export function makeStateWithHidden(): EditorState {
  const s = makeState();
  return { ...s, hiddenSections: ["about"] };
}
