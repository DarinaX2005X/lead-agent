// The could-be design spec: what a designer decides for one business, never the business's facts.
// Pure and client-safe: CouldBe renders from it. Stored as jsonb on the pitch, so it holds NO Google Places
// content (no review text, rating, phone, address, hours, photo URLs). Copy and site facts come only from
// the business's own website text, and validation keeps them only when they are grounded there.

import type { PageTemplate } from "./html";

export type Trade = "trades" | "health" | "beauty" | "food" | "other";

// ---------- hero compositions ----------
// board:     the name painted on a fascia board, tagline under it; calm, works for every business.
// window:    their best photo as the shop window, the name board overlapping its lower edge (needs a photo).
// statement: a full-bleed field of the paint with one plain sentence of what they do; the name small above it as the sign.
// proof:     the strongest real proof is the subject (rating with a quoted review, years in trade, licence, a promise).
export const HEROES = ["board", "window", "statement", "proof"] as const;
export type HeroId = (typeof HEROES)[number];

// ---------- the proof that leads ----------
// rating, reviews: from Google at render; photo: their photo; since, licence, promise: quoted from their own site;
// open: open-now status from Google at render.
export const LEADS = ["rating", "reviews", "photo", "since", "licence", "promise", "open"] as const;
export type LeadId = (typeof LEADS)[number];

// ---------- sections after the hero (the final contact band is always last and not listed) ----------
export const SECTIONS = ["services", "reviews", "photos", "about", "hours", "area"] as const;
export type SectionId = (typeof SECTIONS)[number];

// ---------- voice of the copy ----------
// plain: short and factual. warm: neighbourly, first person plural. expert: precise, trade terms the customer knows.
// lively: energetic but no hype, no exclamation marks.
export const VOICES = ["plain", "warm", "expert", "lively"] as const;
export type VoiceId = (typeof VOICES)[number];

// ---------- palettes: sign-writer and shop colours, each tested for contrast (see palettes.check in DESIGN) ----------
export type Palette = {
  label: string; // what it feels like, for the model
  trades: Trade[];
  dark: boolean;
  paint: string; // the business's colour: fascia, call button, marks
  onPaint: string; // text on paint
  paper: string; // page field
  plate: string; // grouped blocks
  ink: string; // main text
  quiet: string; // secondary text
  line: string; // hairlines and outlines
  star: string; // rating stars (decorative: the figure beside them carries the value)
  paintText?: string; // paint used as text on paper when paint itself is under 4.5:1 there
};
// Measured (script, WCAG): onPaint/paint >= 5.1, ink/paper >= 12.8, ink/plate >= 11.5, quiet/paper >= 5.7,
// quiet/plate >= 4.9, paint (or paintText) as text on paper >= 5.2 for every palette.

export const PALETTES = {
  "enamel-blue": { label: "enamel blue sign, clean and dependable", trades: ["trades", "other"], dark: false, paint: "#1D4D8A", onPaint: "#F7F1E3", paper: "#F6F3EE", plate: "#E7E9EC", ink: "#1A1F24", quiet: "#545C64", line: "rgba(26,31,36,.14)", star: "#C98A1E" },
  "hi-vis": { label: "safety orange on warm white, urgent and practical", trades: ["trades"], dark: false, paint: "#E4572E", onPaint: "#1B0F08", paper: "#F7F4EF", plate: "#EEE6DC", ink: "#1B1A17", quiet: "#5A5650", line: "rgba(27,26,23,.14)", star: "#C9781A", paintText: "#A63A1C" },
  workshop: { label: "dark workshop with a signal orange, tough and modern", trades: ["trades", "other"], dark: true, paint: "#FF7A3D", onPaint: "#1A0E06", paper: "#16191C", plate: "#22272C", ink: "#F1EEE6", quiet: "#A9AEB3", line: "rgba(241,238,230,.16)", star: "#FFB067" },
  "clinic-teal": { label: "deep teal on white, clinical and kind", trades: ["health"], dark: false, paint: "#0D6A5E", onPaint: "#F4FBF8", paper: "#F5F7F5", plate: "#E3EBE7", ink: "#14231F", quiet: "#4F625C", line: "rgba(20,35,31,.14)", star: "#C98A1E" },
  "fresh-mint": { label: "soft mint field with forest ink, fresh and gentle", trades: ["health", "beauty"], dark: false, paint: "#1E5B4E", onPaint: "#F2FBF7", paper: "#EEF5F1", plate: "#DDEBE4", ink: "#12302A", quiet: "#4A665E", line: "rgba(18,48,42,.14)", star: "#B9801C" },
  "calm-navy": { label: "navy and porcelain, calm and established", trades: ["health", "other", "trades"], dark: false, paint: "#23395B", onPaint: "#F4F6F9", paper: "#F4F6F9", plate: "#E3E8EF", ink: "#17202C", quiet: "#56606E", line: "rgba(23,32,44,.14)", star: "#C98A1E" },
  oxblood: { label: "oxblood and cream, classic salon", trades: ["beauty", "food"], dark: false, paint: "#8A2B45", onPaint: "#FBF1F3", paper: "#F7F2EF", plate: "#EFE3E1", ink: "#2A1A1F", quiet: "#6E5A60", line: "rgba(42,26,31,.14)", star: "#C98A1E" },
  blush: { label: "blush pink with plum, soft and personal", trades: ["beauty"], dark: false, paint: "#6B2D4F", onPaint: "#FBEFF4", paper: "#F8ECE8", plate: "#F0DAD4", ink: "#3A1A28", quiet: "#765360", line: "rgba(58,26,40,.14)", star: "#B9712A" },
  noir: { label: "near-black with rose, evening and stylish", trades: ["beauty", "food"], dark: true, paint: "#EBA6AC", onPaint: "#2A1216", paper: "#1A1718", plate: "#272224", ink: "#F4ECE8", quiet: "#B6A9A6", line: "rgba(244,236,232,.16)", star: "#EBA6AC" },
  "bottle-green": { label: "bottle green and cream, traditional kitchen", trades: ["food", "other"], dark: false, paint: "#1F5A3B", onPaint: "#F7F1E3", paper: "#F6F2E9", plate: "#E6E9DD", ink: "#1C2219", quiet: "#566052", line: "rgba(28,34,25,.14)", star: "#C98A1E" },
  tomato: { label: "tomato red on warm paper, hungry and cheerful", trades: ["food"], dark: false, paint: "#B93A25", onPaint: "#FFF4E8", paper: "#FBF4EA", plate: "#F1E3D0", ink: "#2A1A12", quiet: "#6B574A", line: "rgba(42,26,18,.14)", star: "#C9781A" },
  terracotta: { label: "terracotta on sand, sunny and handmade", trades: ["food", "beauty", "other"], dark: false, paint: "#9E4426", onPaint: "#FFF3EA", paper: "#F4EADD", plate: "#E9D9C5", ink: "#2B1D14", quiet: "#68523F", line: "rgba(43,29,20,.14)", star: "#B9712A" },
  "ink-charcoal": { label: "charcoal and paper, neutral and serious", trades: ["other", "trades", "health"], dark: false, paint: "#2E3440", onPaint: "#F4F1EA", paper: "#F4F2EE", plate: "#E7E4DE", ink: "#1C1F24", quiet: "#585C63", line: "rgba(28,31,36,.14)", star: "#C98A1E" },
  forest: { label: "forest green and stone, outdoors and grounded", trades: ["trades", "other", "food"], dark: false, paint: "#2D5A3D", onPaint: "#F3F6EE", paper: "#F3F2EC", plate: "#E3E5DA", ink: "#1B231D", quiet: "#545E55", line: "rgba(27,35,29,.14)", star: "#C98A1E" },
} as const satisfies Record<string, Palette>;
export type PaletteId = keyof typeof PALETTES;
export const PALETTE_IDS = Object.keys(PALETTES) as PaletteId[];

// ---------- type pairings (fonts declared in styles/fonts.ts, variables on <html>) ----------
export type TypePair = {
  label: string;
  trades: Trade[];
  display: string; // CSS font-family for the name and headings
  body: string;
  weight: number; // display weight
  wdth?: number; // only Archivo has a width axis
  upper: boolean; // display set in capitals (only short names and headings)
  tracking: string; // display letter-spacing
  scale: number; // optical size factor for the display: condensed faces fit more
};
export const TYPES = {
  sign: { label: "wide heavy sign lettering, sturdy and local", trades: ["trades", "food", "other"], display: "var(--font-archivo)", body: "var(--font-archivo)", weight: 800, wdth: 125, upper: false, tracking: "-0.01em", scale: 1 },
  condensed: { label: "tall condensed capitals like a van livery, bold and practical", trades: ["trades", "other"], display: "var(--font-barlow-condensed)", body: "var(--font-barlow)", weight: 700, upper: true, tracking: "0.01em", scale: 1.22 },
  rounded: { label: "rounded friendly sans, gentle and welcoming", trades: ["health", "food", "other"], display: "var(--font-nunito)", body: "var(--font-nunito)", weight: 800, upper: false, tracking: "-0.01em", scale: 1.05 },
  geometric: { label: "light geometric capitals, refined and calm", trades: ["beauty", "health"], display: "var(--font-jost)", body: "var(--font-jost)", weight: 500, upper: true, tracking: "0.08em", scale: 0.92 },
  grotesk: { label: "crisp newspaper grotesk, confident and direct", trades: ["food", "health", "trades", "beauty", "other"], display: "var(--font-schibsted)", body: "var(--font-schibsted)", weight: 800, upper: false, tracking: "-0.02em", scale: 1.04 },
} as const satisfies Record<string, TypePair>;
export type TypeId = keyof typeof TYPES;
export const TYPE_IDS = Object.keys(TYPES) as TypeId[];

// ---------- the spec ----------
export type CouldBeSpec = {
  v: 1;
  palette: PaletteId;
  type: TypeId;
  hero: HeroId;
  lead: LeadId;
  sections: SectionId[];
  voice: VoiceId;
  copy: {
    headline: string; // <= 64 chars: what they do, for whom, where. Used large in the statement hero, as the line under the name elsewhere
    sub: string | null; // <= 140 chars: one supporting sentence
    cta: string | null; // <= 26 chars: label for the booking or quote action, a verb ("Book a free estimate")
    servicesTitle: string | null; // <= 32 chars
    reviewsTitle: string | null; // <= 32 chars
    serviceNotes: { name: string; note: string }[]; // <= 90 chars each, only for listed services
  };
  siteFacts: {
    since: string | null; // quoted from their site: "Since 1998", "Family owned since 1998"
    licence: string | null; // "Licensed ROC #210334"
    promise: string | null; // "24/7 emergency service", "Same-day appointments"
  };
  // The page the studio designed and built for this business (lib/couldbe/html.ts): sanitized HTML and CSS
  // with slots for every Google fact. When present it is what CouldBe shows; the fields above are the
  // safe page drawn by CouldBe's own renderer when generation fails.
  page?: PageTemplate;
};

// What the pitch builder knows per pitch. All text is untrusted business content.
export type CouldBeSpecInput = {
  name: string;
  primaryType: string | null;
  trade: Trade;
  siteText: string | null;
  siteTitle: string | null;
  tagline: string | null;
  services: string[];
  cta: string | null;
  has: { phone: boolean; booking: boolean; maps: boolean; address: boolean; rating: boolean; reviews: number; hours: boolean; photo: boolean; open: boolean };
};
