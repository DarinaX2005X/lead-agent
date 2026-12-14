// Validation and the safe fallback for could-be specs. Pure, no I/O, never throws.
import {
  HEROES,
  LEADS,
  SECTIONS,
  VOICES,
  PALETTES,
  PALETTE_IDS,
  TYPES,
  TYPE_IDS,
  type CouldBeSpec,
  type CouldBeSpecInput,
  type HeroId,
  type LeadId,
  type PaletteId,
  type SectionId,
  type Trade,
  type TypeId,
  type VoiceId,
} from "./spec";
import { parseTemplate } from "./html";

const LIMITS = { headline: 64, sub: 140, cta: 26, title: 32, note: 90, fact: 48 };

// Words that make a local site read as an ad or as generated. A field that uses one is dropped,
// unless the business's own site says it (then it is theirs to say).
const HYPE = /\b(best|#1|number one|leading|premier|world[- ]class|unmatched|unbeatable|top[- ]rated|guarantee[ds]?|revolutionary|seamless|effortless|magic(al)?|cutting[- ]edge|state[- ]of[- ]the[- ]art|one[- ]stop|elevate|unlock|journey|look no further|second to none)\b/i;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
function pick<T>(arr: readonly T[], seed: string): T {
  return arr[hash(seed) % arr.length];
}

// Normalise model or stored text: plain characters, no dashes as punctuation, no exclamation marks, capped.
// Strict: a line longer than its cap is dropped, never cut mid-phrase.
function strictText(v: unknown, max: number): string | null {
  const s = cleanText(v, 10_000);
  return s && s.length <= max ? s : null;
}
// A sentence made of chopped fragments ("Family owned. Upfront pricing. Same day service") reads as generated.
function chopped(s: string): boolean {
  const parts = s.split(/[.;]\s+/).filter(Boolean);
  return parts.length >= 2 && parts.filter((p) => p.trim().split(/\s+/).length <= 3).length >= 2;
}

export function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  let s = v
    .replace(/[\u0000-\u001f\u007f<>`*_#]/g, " ")
    .replace(/\s+[–—-]\s+/g, ", ")
    .replace(/[–—]/g, ", ")
    .replace(/!+/g, ".")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,;:]+$/, "");
  if (!s) return null;
  if (s.length > max) {
    const cut = s.slice(0, max);
    const sp = cut.lastIndexOf(" ");
    s = (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[,;:]+$/, "");
  }
  return s;
}

function oneOf<T extends string>(v: unknown, list: readonly T[]): T | null {
  return typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null;
}

// ---------- shape check (render time, stored jsonb) ----------
export function parseCouldBeSpec(stored: unknown): CouldBeSpec | null {
  if (!stored || typeof stored !== "object") return null;
  const o = stored as Record<string, unknown>;
  const palette = oneOf(o.palette, PALETTE_IDS);
  const type = oneOf(o.type, TYPE_IDS);
  const hero = oneOf(o.hero, HEROES);
  const lead = oneOf(o.lead, LEADS);
  const voice = oneOf(o.voice, VOICES) ?? "plain";
  if (!palette || !type || !hero || !lead) return null;
  const sections = Array.isArray(o.sections)
    ? [...new Set(o.sections.map((s) => oneOf(s, SECTIONS)).filter((s): s is SectionId => Boolean(s)))]
    : [];
  const c = (o.copy && typeof o.copy === "object" ? o.copy : {}) as Record<string, unknown>;
  const headline = strictText(c.headline, LIMITS.headline);
  if (!headline) return null;
  const sub = strictText(c.sub, LIMITS.sub);
  const notes = Array.isArray(c.serviceNotes) ? c.serviceNotes : [];
  const f = (o.siteFacts && typeof o.siteFacts === "object" ? o.siteFacts : {}) as Record<string, unknown>;
  const page = parseTemplate(o.page);
  return {
    v: 1,
    palette,
    type,
    hero,
    lead,
    voice,
    sections: sections.length ? sections : ["services", "reviews", "hours", "area"],
    copy: {
      headline,
      sub: sub && !chopped(sub) ? sub : null,
      cta: strictText(c.cta, LIMITS.cta),
      servicesTitle: strictText(c.servicesTitle, LIMITS.title),
      reviewsTitle: strictText(c.reviewsTitle, LIMITS.title),
      serviceNotes: notes
        .map((n) => {
          const r = (n && typeof n === "object" ? n : {}) as Record<string, unknown>;
          const name = cleanText(r.name, 80);
          const note = strictText(r.note, LIMITS.note);
          return name && note ? { name, note } : null;
        })
        .filter((n): n is { name: string; note: string } => Boolean(n))
        .slice(0, 8),
    },
    siteFacts: {
      since: strictText(f.since, LIMITS.fact),
      licence: strictText(f.licence, LIMITS.fact),
      promise: strictText(f.promise, LIMITS.fact),
    },
    ...(page ? { page } : {}),
  };
}

// ---------- grounding (generation time): nothing the business did not say ----------
function norm(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9#]+/g, " ").trim();
}
function sourceOf(input: CouldBeSpecInput): string {
  return [input.siteText, input.siteTitle, input.tagline, input.cta, input.services.join(" . ")].filter(Boolean).join(" . ");
}
// Every number in the text must appear in the source; hype only if the source itself uses it.
function grounded(text: string, src: string, srcNorm: string): boolean {
  const nums = text.match(/\d[\d,.:]*/g) ?? [];
  for (const n of nums) {
    const bare = n.replace(/[,.:]+$/, "");
    if (!src.includes(bare) && !srcNorm.includes(norm(bare))) return false;
  }
  const h = text.match(HYPE);
  if (h && !srcNorm.includes(norm(h[0]))) return false;
  return true;
}
// A site fact must be a (near) quote: all its words of 3+ letters and all its numbers occur in the site text.
const CONNECTIVES = new Set(["since", "est", "established", "the", "and", "for"]);
function quoted(fact: string, siteNorm: string): boolean {
  const words = norm(fact)
    .split(" ")
    .filter((w) => (w.length >= 3 || /\d/.test(w)) && !CONNECTIVES.has(w));
  return words.length > 0 && words.every((w) => siteNorm.includes(w));
}

export function groundSpec(raw: unknown, input: CouldBeSpecInput): { spec: CouldBeSpec | null; issues: string[] } {
  const issues: string[] = [];
  const fb = fallbackCouldBeSpec(input);
  if (!raw || typeof raw !== "object") return { spec: null, issues: ["shape: not an object"] };
  // One bad field does not cost the whole design: each required field the model got wrong takes the fallback's.
  const o = { ...(raw as Record<string, unknown>) };
  const copyIn = (o.copy && typeof o.copy === "object" ? { ...(o.copy as Record<string, unknown>) } : {}) as Record<string, unknown>;
  if (!oneOf(o.palette, PALETTE_IDS)) (issues.push(`palette "${String(o.palette)}" invalid`), (o.palette = fb.palette));
  if (!oneOf(o.type, TYPE_IDS)) (issues.push(`type "${String(o.type)}" invalid`), (o.type = fb.type));
  if (!oneOf(o.hero, HEROES)) (issues.push(`hero "${String(o.hero)}" invalid`), (o.hero = fb.hero));
  if (!oneOf(o.lead, LEADS)) (issues.push(`lead "${String(o.lead)}" invalid`), (o.lead = fb.lead));
  if (!strictText(copyIn.headline, LIMITS.headline)) (issues.push(`headline invalid or too long ("${String(copyIn.headline)}")`), (copyIn.headline = fb.copy.headline));
  o.copy = copyIn;
  if (issues.length >= 3) return { spec: null, issues: [...issues, "shape: too many invalid fields"] };
  const parsed = parseCouldBeSpec(o);
  if (!parsed) return { spec: null, issues: [...issues, "shape: unusable"] };
  const src = sourceOf(input);
  const srcNorm = norm(src);
  const siteNorm = norm([input.siteText, input.siteTitle].filter(Boolean).join(" "));
  const s = parsed;

  const keep = (field: string, v: string | null): string | null => {
    if (!v) return null;
    if (grounded(v, src, srcNorm)) return v;
    issues.push(`copy.${field}: not grounded in their site ("${v}")`);
    return null;
  };
  s.copy.headline = keep("headline", s.copy.headline) ?? fb.copy.headline;
  s.copy.sub = keep("sub", s.copy.sub);
  s.copy.cta = keep("cta", s.copy.cta);
  s.copy.servicesTitle = keep("servicesTitle", s.copy.servicesTitle);
  s.copy.reviewsTitle = keep("reviewsTitle", s.copy.reviewsTitle);
  const svc = new Map(input.services.map((x) => [norm(x), x]));
  s.copy.serviceNotes = s.copy.serviceNotes
    .filter((n) => {
      const ok = svc.has(norm(n.name)) && grounded(n.note, src, srcNorm);
      if (!ok) issues.push(`serviceNotes: dropped "${n.name}"`);
      return ok;
    })
    .map((n) => ({ name: svc.get(norm(n.name))!, note: n.note }));

  for (const k of ["since", "licence", "promise"] as const) {
    const v = s.siteFacts[k];
    if (v && !(siteNorm && quoted(v, siteNorm) && grounded(v, src, srcNorm))) {
      issues.push(`siteFacts.${k}: not found on their site ("${v}")`);
      s.siteFacts[k] = null;
    }
  }

  // Palette and type must suit the trade; otherwise the fallback's choice.
  if (!(PALETTES[s.palette].trades as readonly Trade[]).includes(input.trade)) {
    issues.push(`palette ${s.palette} is not for ${input.trade}`);
    s.palette = fb.palette;
  }
  if (!(TYPES[s.type].trades as readonly Trade[]).includes(input.trade)) {
    issues.push(`type ${s.type} is not for ${input.trade}`);
    s.type = fb.type;
  }
  return { spec: fitToData(s, input, issues), issues };
}

// ---------- make every choice possible with the data that exists ----------
function leadAvailable(lead: LeadId, input: CouldBeSpecInput, s: CouldBeSpec): boolean {
  const h = input.has;
  switch (lead) {
    case "rating":
      return h.rating;
    case "reviews":
      return h.reviews > 0;
    case "photo":
      return h.photo;
    case "open":
      return h.open;
    case "since":
      return Boolean(s.siteFacts.since);
    case "licence":
      return Boolean(s.siteFacts.licence);
    case "promise":
      return Boolean(s.siteFacts.promise);
  }
}
function sectionAvailable(sec: SectionId, input: CouldBeSpecInput, s: CouldBeSpec): boolean {
  const h = input.has;
  switch (sec) {
    case "services":
      return input.services.length > 0;
    case "reviews":
      return h.reviews > 0;
    case "photos":
      return h.photo;
    case "about":
      return Boolean(s.siteFacts.since || s.siteFacts.licence || s.siteFacts.promise || s.copy.sub);
    case "hours":
      return h.hours;
    case "area":
      return h.address || h.maps;
  }
}
export function fitToData(s: CouldBeSpec, input: CouldBeSpecInput, issues: string[] = []): CouldBeSpec {
  if (s.hero === "window" && !input.has.photo) {
    issues.push("hero window needs a photo: board");
    s.hero = "board";
  }
  if (!leadAvailable(s.lead, input, s)) {
    const next = (["rating", "promise", "since", "licence", "open", "reviews", "photo"] as LeadId[]).find((l) => leadAvailable(l, input, s));
    issues.push(`lead ${s.lead} has no data: ${next ?? "none"}`);
    s.lead = next ?? "rating";
    if (!next && s.hero === "proof") s.hero = "board";
  }
  if (s.hero === "proof" && !leadAvailable(s.lead, input, s)) s.hero = "board";
  // A licence number is a quiet trust line, never the subject of the first screen.
  if (s.hero === "proof" && s.lead === "licence") {
    const big = (["rating", "promise", "since"] as LeadId[]).find((l) => leadAvailable(l, input, s));
    issues.push(`licence cannot lead the proof hero: ${big ?? "board"}`);
    if (big) s.lead = big;
    else s.hero = "board";
  }
  const order = s.sections.filter((x) => sectionAvailable(x, input, s));
  for (const x of DEFAULT_ORDER[input.trade]) if (!order.includes(x) && sectionAvailable(x, input, s)) order.push(x);
  s.sections = order;
  return s;
}

// ---------- fallback: a considered spec from the data alone, varied by trade and by the business ----------
const DEFAULT_ORDER: Record<Trade, SectionId[]> = {
  trades: ["services", "reviews", "about", "area", "hours", "photos"],
  health: ["services", "about", "reviews", "hours", "area", "photos"],
  beauty: ["photos", "services", "reviews", "hours", "area", "about"],
  food: ["photos", "reviews", "services", "hours", "area", "about"],
  other: ["services", "reviews", "about", "hours", "area", "photos"],
};
const TRADE_VOICE: Record<Trade, VoiceId> = { trades: "plain", health: "warm", beauty: "lively", food: "warm", other: "plain" };

export function fallbackCouldBeSpec(input: CouldBeSpecInput): CouldBeSpec {
  const seed = input.name;
  const palettes = PALETTE_IDS.filter((p) => (PALETTES[p].trades as readonly Trade[]).includes(input.trade));
  const types = TYPE_IDS.filter((t) => (TYPES[t].trades as readonly Trade[]).includes(input.trade));
  const palette: PaletteId = pick(palettes, seed + "p");
  const type: TypeId = pick(types, seed + "t");
  const hasText = Boolean(input.tagline);
  const hero: HeroId = input.has.photo
    ? "window"
    : input.has.rating && input.has.reviews >= 3
      ? pick(["proof", "board"] as const, seed + "h")
      : hasText
        ? pick(["statement", "board"] as const, seed + "h")
        : "board";
  const spec: CouldBeSpec = {
    v: 1,
    palette,
    type,
    hero,
    lead: input.has.rating ? "rating" : input.has.photo ? "photo" : "open",
    sections: [...DEFAULT_ORDER[input.trade]],
    voice: TRADE_VOICE[input.trade],
    copy: {
      headline: cleanText(input.tagline, LIMITS.headline) ?? cleanText(input.services.slice(0, 3).join(", "), LIMITS.headline) ?? input.name.slice(0, LIMITS.headline),
      sub: null,
      cta: cleanText(input.cta, LIMITS.cta),
      servicesTitle: null,
      reviewsTitle: null,
      serviceNotes: [],
    },
    siteFacts: { since: null, licence: null, promise: null },
  };
  return fitToData(spec, input);
}
