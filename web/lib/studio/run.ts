// The could-be studio: redesigns one business's site the way a strong designer would after being handed
// it, as a responsive page for phone, tablet and desktop. Each step has one job, gets the design knowledge
// that job needs (./rules.ts), and is checked before the next one starts:
// 1. read: the real Chrome in the Luxor sandbox reads their site (text, items with prices, tables,
//    images, links, colours, type), screenshots it at desktop and tablet width and lays its photos (and
//    the Google listing's) on one labelled sheet; the reading is stored on the pitch as their inventory.
// 2. understand (asi1, looking at the site and the sheet): what the site is for, its content model, the
//    primary content, what of their identity is strong.
// 3. concepts (asi1): three genuinely different directions for this site, and the one chosen for it.
// 4. layout (asi1): the chosen direction as tokens and a composition per width for every section.
// 5. build (asi1): the page as HTML and CSS, their content placed only through slots.
// 6. render in that Chrome at 390, 768 and 1440 and measure (contrast, also over photos; overflow; taps).
// 7. critic (asi1, looking at the renders at all three widths): publish, or a list of concrete problems.
// 8. revise (asi1): the page with every problem fixed; rendered and judged again; up to three drafts.
// The best measured draft is published with its height at each width. Every step is saved as it ends; a
// run that needs more time than one request pauses and is continued by the next request (runDesign), so
// the proof page shows honest progress and a dead worker is resumed. Never throws.
import "server-only";
import { parseJsonLoose } from "@/lib/llm";
import { fallbackCouldBeSpec } from "@/lib/couldbe/validate";
import type { CouldBeSpec, CouldBeSpecInput } from "@/lib/couldbe/spec";
import { pageDocument, toTemplate, type PageTemplate, type SlotData } from "@/lib/couldbe/html";
import { scrubPlaces } from "@/lib/couldbe/slots";
import { getPitch, getShot, getSigner, getView, saveDisplayName, saveInventory, saveViews, updateDesign, type PitchRow } from "@/lib/pitch/store";
import { placeDetailsForRun, type PlaceDetails } from "@/lib/pitch/place";
import { blockedHome, composeInventory, expandIds, inventorySlots, inventorySource, parseInventory, type Inventory } from "@/lib/site/inventory";
import { gatherSite, measurePalettes } from "@/lib/site/gather";
import type { Palette } from "@/lib/site/inventory";
import { fetchImage } from "@/lib/safe-fetch";
import { brandFaults, brandFrom, brandOnPage, brandText, darkFlip, lightGamut, tooClose } from "./brand";
import { knowledgeFor, sheets } from "./library";
import { blocking, findingsOf, numbersOf, scoreOf, viewFindings, type Finding } from "./audit";
import { businessName, cityOf, pageDataFor, specInputFor } from "./data";
import { keywordName, listingName } from "./names";
import { coverageFindings, coverageOf, lintPage, stripOwnCopy } from "./lint";
import { nextCheck, publishable } from "./checked";
import { chatText, htmlOf, type Seen } from "./llm";
import { buildUser, conceptUser, criticUser, layoutUser, reviseUser, siteBlock, understandUser, type StudioInput } from "./prompts";
import { renderDraft } from "./render";
import { BUILD_SYSTEM, CONCEPT_SYSTEM, CRITIC_SYSTEM, LAYOUT_SYSTEM, MOODBOARD_SYSTEM, REVISE_SYSTEM, SYSTEM_SYSTEM, UNDERSTAND_SYSTEM } from "./rules";
import { designerPublished, openRun, recentLooks, saveDraftShots, saveShot, saveState, type Draft, type Look, type StudioRun } from "./store";
import type { StudioStage, StudioStep } from "./progress";

export const STUDIO_BUDGET_MS = 262_000; // one request's share, inside the 290 s design lease and the 300 s route
const MAX_DRAFTS = 3;
const HARD = /overflow|offscreen|overlap|edge|contrast|h1|images|lint:copy|lint:place|lint:invented|lint:question|lint:search-name|brand:lost|brand:dark|squeeze/; // faults that block publishing
const MAX_CALLS = 5; // requests one design may take before it publishes what it has
const RUN_MAX_AGE_MS = 25 * 60_000; // a run older than this is finished with what it has
const WIDTHS = [390, 768, 1440];
const MODEL = { think: "asi1", quick: "asi1-mini" };

export type Plan = { understand?: Record<string, unknown>; moodboard?: Record<string, unknown>; concepts?: unknown[]; concept?: Record<string, unknown>; chosenWhy?: string; layout?: Record<string, unknown>; system?: Record<string, unknown> };

type Ctx = {
  refresh?: () => Promise<void>;
  slug: string;
  pitch: PitchRow;
  place: PlaceDetails | null;
  input: StudioInput;
  fallbackInput: CouldBeSpecInput;
  base: string;
  deadline: number;
  run: StudioRun;
  slots: SlotData;
  renderSlots: SlotData; // the same, with their site's images at their own addresses (the Luxor Chrome loads them through its egress guard)
  source: string; // their own words, for the lint's grounding checks
  seen: { site: string | null; sheet: string | null }; // what the models look at (JPEG base64), in memory only
  today: Record<number, string | null>; // the original site's first screen at 390, 768 and 1440 (JPEG base64)
  lastFindings: Finding[];
  lastText: string | null;
  lastShots: Seen[];
  shots: Map<number, Buffer>;
  looks: Look[];
};

class Pause extends Error {}
const left = (c: Ctx) => c.deadline - Date.now();
// a step starts only when it can finish in this request; otherwise the run pauses for the next one
const need = (c: Ctx, ms: number) => {
  if (left(c) < ms) throw new Pause();
};
const plan = (c: Ctx): Plan => (c.run.state.brief ?? {}) as Plan;

async function save(c: Ctx): Promise<void> {
  await saveState(c.slug, c.run.state).catch((e) => console.error("studio save failed", c.slug, (e as Error).message));
}

// One logged step: shown on the proof page while it runs ("now"), then its outcome.
async function step<T>(c: Ctx, stage: StudioStage, round: number, label: string, work: (s: StudioStep) => Promise<{ value: T; done: string } | null>, failed: string): Promise<T | null> {
  const s: StudioStep = { stage, round, label, state: "now", at: new Date().toISOString() };
  c.run.state.steps.push(s);
  await save(c);
  const t = Date.now();
  let out: { value: T; done: string } | null = null;
  try {
    out = await work(s);
  } catch (e) {
    console.error("studio step failed", c.slug, stage, (e as Error).message);
  }
  s.ms = Date.now() - t;
  s.state = out ? "done" : "failed";
  s.label = out ? out.done : failed;
  await save(c);
  return out ? out.value : null;
}

type AskOpts<T> = { capMs: number; maxTokens: number; images?: Seen[]; effort?: "low" | "medium" | "high"; temperature?: number; parse: (text: string) => T | null };
// asi1 does the work; asi1-mini answers alongside as the backup, so a slow asi1 never leaves a step empty.
async function ask<T>(c: Ctx, s: StudioStep, system: string, user: string, o: AskOpts<T>): Promise<{ value: T; model: string } | null> {
  const budget = Math.min(o.capMs, left(c) - 4000);
  if (budget < 5000) return null;
  const run = (model: string) =>
    chatText({ system, user, model, maxTokens: o.maxTokens, timeoutMs: budget, images: o.images, effort: o.effort, temperature: o.temperature })
      .then((t) => {
        const v = o.parse(t);
        if (v == null) console.log("studio", c.slug, s.stage, model, "unusable answer", t.length, t.slice(0, 200).replace(/\s+/g, " "));
        return v;
      })
      .catch((e) => {
        console.log("studio", c.slug, s.stage, model, (e as Error).message);
        return null;
      });
  const quick = run(MODEL.quick);
  const think = await run(MODEL.think);
  if (think != null) return { value: think, model: MODEL.think };
  const q = await quick;
  return q != null ? { value: q, model: MODEL.quick } : null;
}

const json = (t: string): Record<string, unknown> | null => {
  try {
    const o = parseJsonLoose<Record<string, unknown>>(t);
    return o && typeof o === "object" ? o : null;
  } catch {
    return null;
  }
};
const hex = (v: unknown, d: string) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : d);
function rgbDist(a: string, b: string): number {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return Math.sqrt(x.reduce((s, v, i) => s + (v - y[i]) ** 2, 0));
}
const fontName = (v: unknown) => (typeof v === "string" ? v.replace(/\b(\d{3}|bold|regular|black|extra|semi|medium|light|italic|weight|variable)\b.*$/i, "").replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim() : "");

// Google values a model repeats are replaced by their slots before anything is stored.
function scrubDeep(v: unknown, slots: SlotData): unknown {
  if (typeof v === "string") return scrubPlaces(`>${v}<`, slots).html.slice(1, -1);
  if (Array.isArray(v)) return v.map((x) => scrubDeep(x, slots));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubDeep(x, slots)]));
  return v;
}

function lookOf(concept: Record<string, unknown>): Look {
  const g = (concept.gamut ?? {}) as Record<string, unknown>;
  const t = (concept.type ?? {}) as Record<string, unknown>;
  const object = typeof concept.idea === "string" ? concept.idea : "";
  return { kind: null, field: hex(g.field, "#ffffff"), accent: hex(g.accent, "#000000"), display: fontName(t.display) || "unknown", object: object.replace(/\s+/g, " ").slice(0, 160) };
}
// The two fields generated pages fall back on (cream paper, deep green or charcoal) are kept only when
// the business owns a colour close to them; otherwise the direction is sent back once.
function hsl(h: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  let hue = 0;
  if (d) hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(hue * 60 + 360) % 360, s, l];
}
function medianField(field: string, owned: string[]): string | null {
  const [h, s, l] = hsl(field);
  const kind = l > 0.82 && h >= 25 && h <= 60 && s < 0.7 ? "a cream or beige field" : l < 0.3 && ((h >= 80 && h <= 175 && s > 0.12) || s < 0.12) ? "a deep green or charcoal field" : null;
  if (!kind) return null;
  return owned.some((o) => /^#[0-9a-f]{6}$/i.test(o) && rgbDist(o.toLowerCase(), field) < 60) ? null : kind;
}
function ownedColours(c: Ctx): string[] {
  const id = (plan(c).understand?.identity ?? {}) as Record<string, unknown>;
  const said = Array.isArray(id.owned_colours) ? id.owned_colours.map((x) => String(x).match(/#[0-9a-f]{6}/i)?.[0] ?? "") : [];
  const inv = c.input.inventory;
  return [...said, ...(inv?.colors.background.map((b) => b.c) ?? []), ...(inv?.colors.buttons ?? [])].filter(Boolean);
}

// A direction that repeats a recent page's lettering and colours is sent back once.
function repeats(look: Look, looks: Look[]): Look | null {
  return (
    looks.slice(0, 8).find((l) => l.display.toLowerCase() === look.display.toLowerCase() && (rgbDist(l.accent, look.accent) < 70 || rgbDist(l.field, look.field) < 50)) ??
    looks.slice(0, 5).find((l) => rgbDist(l.field, look.field) < 40 && rgbDist(l.accent, look.accent) < 80) ??
    null
  );
}

const images = (c: Ctx, which: ("site" | "sheet")[]): Seen[] => {
  const out: Seen[] = [];
  if (which.includes("site") && c.seen.site) out.push({ label: "Their website today, on a 1440 px desktop screen (the top of the home page):", jpeg: c.seen.site });
  if (which.includes("sheet") && c.seen.sheet) out.push({ label: "The image sheet: every image found on their site (m1, m2...) and their Google listing photos (g1, g2...), labelled with its id and size:", jpeg: c.seen.sheet });
  return out;
};

// ids a model names, kept only when they exist in the inventory (or are listing photos)
function existing(c: Ctx, ids: unknown): string[] {
  const all = expandIds(ids);
  return all.filter((id) => id in c.slots || `${id}.title` in c.slots || `${id}.text` in c.slots || `${id}.r1.c1` in c.slots || `${id}.r1.c2` in c.slots);
}

const refreshSlots = async (c: Ctx) => {
  if (c.refresh) await c.refresh();
};

// ---------- 1. read their site ----------
async function read(c: Ctx): Promise<boolean> {
  const listing = ([1, 2, 3, 4, 5, 6].map((n) => c.slots[`g${n}`]).filter(Boolean) as string[]).slice(0, 4);
  const url = c.pitch.kind === "no_site" || !c.pitch.site_url ? null : c.pitch.site_url;
  if (!url && !listing.length) return false;
  need(c, 30_000);
  const stored = parseInventory(c.pitch.inventory);
  const ok = await step<true>(
    c,
    "read",
    0,
    url ? "Reading their site: its pages, photos and what it holds" : "Looking at the photos on their Google listing",
    async () => {
      const g = await gatherSite(url, listing, Math.min(45_000, left(c) - 10_000));
      if (!g.ok) {
        console.log("studio gather failed", c.slug, g.error);
        return null;
      }
      c.seen = { site: g.screenshot ?? null, sheet: g.sheet?.base64 ?? null };
      // the address they gave is a not-found or firewall page: its banner text is not theirs to quote
      if (url && blockedHome(g)) {
        c.run.state.siteBlocked = true;
        c.input.siteText = null;
      }
      // their brand, measured: from the site itself, or (when it is behind a firewall or missing) from the
      // phone capture of it, or from their listing photos
      const blocked = !url || blockedHome(g);
      let capture: Palette | null = null;
      let phonePic: string | null = null;
      if (blocked && url) {
        phonePic = (await getShot(c.slug).catch(() => null))?.bytes.toString("base64") ?? null;
        if (phonePic) capture = (await measurePalettes([phonePic]))[0] ?? null;
        if (phonePic) c.seen.site = phonePic; // the models look at their site as it really shows
      }
      let photoPals: (Palette | null)[] = [];
      if (!url && listing.length) {
        const pics = (await Promise.all(listing.slice(0, 3).map((u) => fetchImage(u, { timeoutMs: 5000 }).catch(() => null)))).flatMap((r) => (r && r.ok && /jpe?g/.test(r.type) ? [r.bytes.toString("base64")] : []));
        photoPals = await measurePalettes(pics);
      }
      c.run.state.brand = brandFrom(!blocked && g.brand ? g.brand : null, capture, photoPals);
      // today's tablet and desktop views are kept only when they show the site, not a firewall's check page
      if (g.today && url && !blockedHome(g)) await saveViews(c.slug, g.today).catch((e) => console.error("views save failed", c.slug, (e as Error).message));
      const inv = stored ?? (url ? composeInventory(g) : null);
      if (inv && !stored) {
        await saveInventory(c.slug, inv).catch((e) => console.error("inventory save failed", c.slug, (e as Error).message));
        c.pitch.inventory = inv;
      }
      if (!url) return { value: true, done: `Looked at ${listing.length} photo${listing.length > 1 ? "s" : ""} from their Google listing` };
      if (!inv) return { value: true, done: "Their site opened, but it holds almost no text to read" };
      if (stored) return { value: true, done: "Looked at their site again" };
      const pages = inv.pages.length;
      const what = [inv.items.length ? `${inv.items.length} items` : "", inv.tables.length ? `${inv.tables.length} table${inv.tables.length > 1 ? "s" : ""}` : "", `${inv.images.length} images`].filter(Boolean).join(", ");
      return { value: true, done: `Read ${pages} page${pages > 1 ? "s" : ""} of their site: ${what}` };
    },
    url ? "Their site could not be read in full this time; designing from what the first visit found" : "Their listing photos could not be opened this time",
  );
  return Boolean(ok);
}

// ---------- 2. what the site is for ----------
async function understand(c: Ctx): Promise<void> {
  need(c, 95_000);
  const checked = (t: string) => {
    const o = json(t);
    if (!o || typeof o.purpose !== "string") return null;
    const primary = (o.primary ?? {}) as Record<string, unknown>;
    const ids = existing(c, primary.ids);
    if (c.input.inventory && !ids.length) {
      // the primary content named only in words: take the ids of the content it called primary
      const prim = Array.isArray(o.content) ? (o.content as Record<string, unknown>[]).find((x) => x && /primary/i.test(String(x.role))) : null;
      ids.push(...existing(c, prim?.ids));
      if (!ids.length) return null;
    }
    o.primary = { ...primary, ids };
    if (Array.isArray(o.content)) o.content = o.content.map((x) => (x && typeof x === "object" ? { ...(x as object), ids: existing(c, (x as Record<string, unknown>).ids) } : x));
    return o;
  };
  const u = await step<Record<string, unknown>>(
    c,
    "understand",
    0,
    "Working out what their site is for and what it holds",
    async (s) => {
      const r = await ask(c, s, UNDERSTAND_SYSTEM, understandUser(c.input), { capMs: 70_000, maxTokens: 9000, effort: "medium", temperature: 0.3, images: images(c, ["site", "sheet"]), parse: checked });
      if (!r) return null;
      s.model = r.model;
      const o = scrubDeep(r.value, c.slots) as Record<string, unknown>;
      await nameFrom(c, o.name);
      const what = String(((o.primary ?? {}) as Record<string, unknown>).what ?? o.purpose).replace(/\s+/g, " ").trim();
      return { value: o, done: `Their site is for: ${what.charAt(0).toLowerCase() + what.slice(1, 110)}` };
    },
    "Could not read the site's purpose in time; planning from its content directly",
  );
  c.run.state.brief = { ...plan(c), understand: u ?? { purpose: "", primary: { ids: [] } } };
  await save(c);
}

// Without a listing, the business is called what it calls itself, as read from the logo and text; kept
// only when every word of it is in their own words or their address.
async function nameFrom(c: Ctx, name: unknown): Promise<void> {
  const inv = parseInventory(c.pitch.inventory);
  const n = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  const known = (c.source + " " + (inv?.host ?? "").replace(/[.-]/g, " ") + " " + (inv?.images ?? []).filter((i) => i.logo).map((i) => i.alt).join(" ") + " " + (c.place?.name ?? "")).toLowerCase();
  const grounded = (x: string) => {
    const words = x.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    return words.length > 0 && words.every((w) => w.length <= 2 || known.includes(w));
  };
  // a business with a listing keeps its listing name, unless that name is stuffed with search words:
  // then it goes by the name the model read from its signs, photos or reviews, or the listing's head
  // (or, when neither is a name but a search phrase, a plain label of what they do and where)
  if (c.place) {
    const pick = listingName(c.place.name, c.place.primaryType, cityOf(c.place), n && grounded(n) ? n : null);
    if (pick === c.place.name) return;
    c.pitch.display_name = pick;
    c.slots.name = c.renderSlots.name = c.input.name = pick;
    await saveDisplayName(c.slug, pick).catch(() => {});
    return;
  }
  if (!inv || n.length < 2 || n.length > 60 || n === inv.name || !grounded(n) || keywordName(n)) return;
  inv.name = n;
  c.pitch.inventory = inv;
  c.slots.name = c.renderSlots.name = c.input.name = n;
  await saveInventory(c.slug, inv).catch(() => {});
}

// Design knowledge for a step, from the studio's private library (lib/studio/library.ts): which parts
// each step reads is itself kept in the library.
async function withKnowledge(system: string, stepName: string): Promise<string> {
  const texts = await knowledgeFor(stepName);
  return texts.length ? `${system}\n\nDESIGN KNOWLEDGE (the studio's own; apply it to this business, never quote it)\n${texts.join("\n\n")}` : system;
}

// ---------- 2b. the moodboard: the art director studies the library for this business ----------
async function moodboard(c: Ctx): Promise<void> {
  need(c, 80_000);
  const lib = await sheets().catch(() => []);
  if (!lib.length) {
    c.run.state.brief = { ...plan(c), moodboard: {} };
    return;
  }
  const r = await step<Record<string, unknown>>(
    c,
    "moodboard",
    0,
    "Studying the studio's reference library for what fits them",
    async (s) => {
      const system = await withKnowledge(MOODBOARD_SYSTEM, "moodboard");
      const seen: Seen[] = [...images(c, ["site"]), ...lib.map((x) => ({ label: `Library sheet "${x.name}":`, jpeg: x.jpeg }))];
      const user = `${siteBlock(c.input, 3000)}\n\nTHEIR BRAND (measured)\n${brandText(c.run.state.brand ?? null)}\n\nStudy the sheets and take the lessons for this business, as the JSON.`;
      const r = await ask(c, s, system, user, { capMs: 75_000, maxTokens: 5000, effort: "medium", temperature: 0.5, images: seen, parse: (t) => {
        const o = json(t);
        return o && Array.isArray(o.lessons) && o.lessons.length ? o : null;
      } });
      if (!r) return null;
      s.model = r.model;
      const n = (r.value.lessons as unknown[]).length;
      return { value: scrubDeep(r.value, c.slots) as Record<string, unknown>, done: `Took ${n} lesson${n > 1 ? "s" : ""} from the studio's library for their site` };
    },
    "The library could not be studied in time; directing from their site and brand",
  );
  c.run.state.brief = { ...plan(c), moodboard: r ?? {} };
  await save(c);
}

// ---------- 4b. the visual system: colours from their brand, type, photos, hierarchy, rhythm ----------
async function system(c: Ctx): Promise<void> {
  need(c, 80_000);
  const contrast = (a: string, b: string) => {
    const lum = (h: string) => {
      const f = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const [r, g, bb] = [1, 3, 5].map((i) => f(parseInt(h.slice(i, i + 2), 16) / 255));
      return 0.2126 * r + 0.7152 * g + 0.0722 * bb;
    };
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const faults = (o: Record<string, unknown>): string[] => {
    const g = (o.colours ?? {}) as Record<string, string>;
    const t = (o.type ?? {}) as Record<string, unknown>;
    const out = [...brandFaults(c.run.state.brand ?? null, g)];
    const okHex = (v: unknown) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
    if (okHex(g.ink) && okHex(g.field) && contrast(g.ink, g.field) < 7) out.push(`ink ${g.ink} on field ${g.field} is ${contrast(g.ink, g.field).toFixed(1)}:1, needs 7:1`);
    if (okHex(g.quiet) && okHex(g.field) && contrast(g.quiet, g.field) < 4.5) out.push(`quiet ${g.quiet} on field ${g.field} is ${contrast(g.quiet, g.field).toFixed(1)}:1, needs 4.5:1`);
    if (okHex(g.on_accent) && okHex(g.accent) && contrast(g.on_accent, g.accent) < 4.5) out.push(`on_accent ${g.on_accent} on accent ${g.accent} is ${contrast(g.on_accent, g.accent).toFixed(1)}:1, needs 4.5:1`);
    const close = tooClose({ field: g.field, accent: g.accent, display: fontName(t.display), hero: typeof o.hero === "string" ? o.hero : "" }, c.looks);
    if (close) out.push(`${close}; this business must not look like another one: decide again from their own brand`);
    return out;
  };
  const r = await step<Record<string, unknown>>(
    c,
    "system",
    0,
    "Choosing their colours, type and photo treatment",
    async (s) => {
      const sys = await withKnowledge(SYSTEM_SYSTEM, "system");
      const base = `${siteBlock(c.input, 2500)}\n\nTHEIR BRAND (measured)\n${brandText(c.run.state.brand ?? null)}\n\nTHE DIRECTION\n${JSON.stringify(plan(c).concept ?? null)}\n\nTHE LAYOUT\n${JSON.stringify(plan(c).layout ?? null).slice(0, 6000)}\n\nTHE LESSONS FROM THE LIBRARY\n${JSON.stringify(plan(c).moodboard ?? null)}`;
      const parse = (t: string) => {
        const o = json(t);
        return o && o.colours && o.type ? o : null;
      };
      let r = await ask(c, s, sys, `${base}\n\nDecide the system as the JSON.`, { capMs: 60_000, maxTokens: 5000, effort: "medium", temperature: 0.5, images: images(c, ["site"]), parse });
      if (!r) return null;
      let why = faults(r.value);
      if (why.length && left(c) > 140_000) {
        const again = await ask(c, s, sys, `${base}\n\nYour first answer was sent back:\n- ${why.join("\n- ")}\n\nDecide the system again as the JSON.`, { capMs: 60_000, maxTokens: 5000, effort: "medium", temperature: 0.5, images: images(c, ["site"]), parse });
        if (again) {
          r = again;
          why = faults(again.value);
        }
      }
      // a light site never gets a dark system: what the model still answers dark is set light in their own hue
      if (why.some((w) => w.startsWith("DARK FIELD"))) {
        r = { ...r, value: { ...r.value, colours: lightGamut(c.run.state.brand ?? null, (r.value.colours ?? {}) as Record<string, string>) } };
        why = faults(r.value);
      }
      s.model = r.model;
      const g = (r.value.colours ?? {}) as Record<string, string>;
      const t = (r.value.type ?? {}) as Record<string, unknown>;
      const display = fontName(t.display);
      return { value: { ...(scrubDeep(r.value, c.slots) as Record<string, unknown>), unresolved: why }, done: `Chose their colours (${[g.field, g.accent].filter(Boolean).join(", ")}) and ${display || "the type"}${why.length ? "; one check still open" : ""}` };
    },
    "The visual system did not arrive in time; building from the direction",
  );
  if (r) {
    const g = (r.colours ?? {}) as Record<string, unknown>;
    const t = (r.type ?? {}) as Record<string, unknown>;
    c.run.state.look = { kind: null, field: hex(g.field, "#ffffff"), accent: hex(g.accent, "#000000"), display: fontName(t.display) || "unknown", object: typeof r.hero === "string" ? r.hero.slice(0, 160) : "" };
  }
  c.run.state.brief = { ...plan(c), system: r ?? {} };
  await save(c);
}

// ---------- 3. three directions at once ----------
// Three art directors work in parallel (and in parallel with the reading of the site's purpose), each
// pointed at a different real source in the business's world; the layout step chooses among them.
const SOURCES = [
  "their own mark: the logo, sign or lettering, and the colours it carries",
  "their photographs: the place, the people, the work or the product as their own photos show it",
  "what they make or do itself: its material and tools, or the printed matter of their trade (a menu, a price list, a timetable, a catalogue, a document)",
];

async function concepts(c: Ctx): Promise<void> {
  need(c, 110_000);
  const one = (t: string) => {
    const o = json(t);
    return o && o.gamut && o.type && typeof o.idea === "string" ? o : null;
  };
  const r = await step<Record<string, unknown>[]>(
    c,
    "concept",
    0,
    "Three art directors sketch directions for their site at once",
    async (s) => {
      const seen = images(c, ["site", "sheet"]);
      const note = plan(c).understand ? undefined : "The lead designer is reading the site's purpose at the same time: work out what the site is for yourself, from the inventory and the screenshot.";
      const system = await withKnowledge(CONCEPT_SYSTEM, "concept");
      const extra = `\n\nTHEIR BRAND (measured)\n${brandText(c.run.state.brand ?? null)}\n\nTHE ART DIRECTOR'S LESSONS FROM THE LIBRARY FOR THIS BUSINESS\n${JSON.stringify(plan(c).moodboard ?? null)}`;
      const outs = await Promise.all(SOURCES.map((src) => ask(c, s, system, conceptUser(c.input, plan(c).understand ?? null, c.looks, src, note) + extra, { capMs: 100_000, maxTokens: 6000, effort: "medium", temperature: 0.9, images: seen, parse: one })));
      const list = outs.filter((x): x is { value: Record<string, unknown>; model: string } => Boolean(x)).map((x) => scrubDeep(x.value, c.slots) as Record<string, unknown>);
      if (!list.length) return null;
      s.model = outs.find(Boolean)?.model;
      return { value: list, done: `Sketched ${list.length} direction${list.length > 1 ? "s" : ""} for their site` };
    },
    "The directions did not arrive in time; laying out from what the site is for",
  );
  c.run.state.brief = { ...plan(c), concepts: r ?? [] };
  await save(c);
}

// The directions the layout may choose from: one that repeats a recent page or falls back on the
// median look the business does not own is left out, as long as another remains.
function candidates(c: Ctx): Record<string, unknown>[] {
  const all = (plan(c).concepts ?? []) as Record<string, unknown>[];
  const fresh = all.filter((x) => {
    const look = lookOf(x);
    return !repeats(look, c.looks) && !medianField(look.field, ownedColours(c));
  });
  return fresh.length ? fresh : all;
}

// ---------- 4. choose a direction and lay it out at three widths ----------
async function layout(c: Ctx): Promise<void> {
  need(c, 95_000);
  const options = candidates(c);
  const width = (x: Record<string, unknown>) => {
    // per-width keys as the model may name them ("desktop", "1440px") become 1440 / 768 / 390
    const out: Record<string, unknown> = { ...x };
    for (const [k, v] of Object.entries(x)) {
      const w = /1440|desktop/i.test(k) ? "1440" : /768|tablet/i.test(k) ? "768" : /390|phone|mobile/i.test(k) ? "390" : null;
      if (w && !out[w]) out[w] = v;
    }
    return out;
  };
  const checked = (t: string) => {
    const o = json(t);
    if (!o || !Array.isArray(o.sections) || !o.sections.length || !o.tokens) return null;
    const secs = (o.sections as Record<string, unknown>[]).filter((x) => x && typeof x === "object").map(width);
    if (!secs.length || secs.some((x) => !x["1440"] || !x["390"])) return null; // every part composed per width
    o.sections = secs.map((x) => ({ ...x, ids: existing(c, x.ids) }));
    if (o.header && typeof o.header === "object") o.header = width(o.header as Record<string, unknown>);
    const n = Number(o.chosen);
    o.chosen = Number.isInteger(n) && n >= 0 && n < Math.max(1, options.length) ? n : 0;
    return o;
  };
  const r = await step<Record<string, unknown>>(
    c,
    "layout",
    0,
    "Choosing a direction and laying the page out for phone, tablet and desktop",
    async (s) => {
      const system = await withKnowledge(LAYOUT_SYSTEM, "layout");
      const r = await ask(c, s, system, layoutUser(c.input, plan(c).understand, options) + `\n\nTHEIR BRAND (measured)\n${brandText(c.run.state.brand ?? null)}\n\nTHE LESSONS TAKEN FROM THE LIBRARY\n${JSON.stringify(plan(c).moodboard ?? null)}`, { capMs: 90_000, maxTokens: 12000, effort: "medium", temperature: 0.5, images: images(c, ["sheet"]), parse: checked });
      if (!r) return null;
      s.model = r.model;
      const n = (r.value.sections as unknown[]).length;
      const chosen = options[r.value.chosen as number];
      // the direction's name: its first sentence, cut at a word
      let idea = String(chosen?.idea ?? "").replace(/\s+/g, " ").trim().split(/(?<=[.:;])\s/)[0].replace(/[.:;]$/, "");
      if (idea.length > 80) idea = idea.slice(0, 80).replace(/\s+\S*$/, "");
      return { value: scrubDeep(r.value, c.slots) as Record<string, unknown>, done: idea ? `Chose a direction: ${idea.charAt(0).toLowerCase() + idea.slice(1)}. Laid out ${n} parts for three screens` : `Laid out ${n} parts of the page for three screens` };
    },
    "The layout did not arrive in time; building from the direction",
  );
  const chosen = r ? options[r.chosen as number] : options[0];
  if (chosen) c.run.state.look = lookOf(chosen);
  c.run.state.brief = { ...plan(c), layout: r ?? {}, concept: chosen ?? {}, chosenWhy: typeof r?.why === "string" ? r.why : "" };
  await save(c);
}

// ---------- 5. the page ----------
function templateFrom(c: Ctx, text: string): { tpl: PageTemplate; dropped: string[] } | null {
  const html = htmlOf(text);
  if (!html) return null;
  const scrub = scrubPlaces(html, c.slots);
  const { tpl, dropped } = toTemplate(scrub.html);
  // a dash used as punctuation in visible text becomes a comma (ranges like 9–5 stay)
  tpl.body = tpl.body.replace(/>([^<]+)</g, (_m, t: string) => ">" + t.replace(/\s+[–—]\s+/g, ", ").replace(/\s+-\s+/g, ", ") + "<");
  // a short label before an inline element keeps its space inside a flex button ("Call <span>" -> "Call(480)")
  tpl.body = tpl.body.replace(/>(\s*[\w’']{1,14}) <(span|b|strong|em|small)\b/g, ">$1&nbsp;<$2");
  // a page without its <h1> is still a page: the lint sends it back; only a stub or an overlong page is refused
  if (tpl.body.length < 400 || tpl.body.length + tpl.css.length > 90_000) {
    console.log("studio template refused", c.slug, tpl.body.length, tpl.css.length, dropped.join(","));
    return null;
  }
  // a page with no media query is a phone column, not a responsive site
  if (!/@media[^{]*min-width/i.test(tpl.css)) console.log("studio template has no width queries", c.slug);
  return { tpl, dropped };
}

function draftSpec(c: Ctx, tpl: PageTemplate): CouldBeSpec {
  return { ...fallbackCouldBeSpec(c.fallbackInput), page: tpl };
}

// Pages of their site the layout gave no place: each is named with the ids it holds, so the build keeps it.
function uncovered(c: Ctx): string {
  const inv = c.input.inventory;
  if (!inv) return "";
  const lay = (plan(c).layout ?? {}) as { sections?: { ids?: string[] }[] };
  const placed = new Set((lay.sections ?? []).flatMap((x) => expandIds(x.ids)));
  const lines: string[] = [];
  inv.pages.forEach((pg, n) => {
    if (n === 0) return;
    const ids = [...inv.blocks.filter((b) => b.page === n && (/^h[1-3]$/.test(b.kind) || b.text.split(/\s+/).length >= 8)).map((b) => b.id), ...inv.items.filter((i) => i.page === n).map((i) => i.id), ...inv.tables.filter((t) => t.page === n).map((t) => t.id)];
    if (ids.length && !ids.some((id) => placed.has(id))) lines.push(`- "${pg.title || pg.url}": ${ids.slice(0, 14).join(", ")}`);
  });
  return lines.length ? `\n\nTHESE PAGES OF THEIR SITE HAVE NO PLACE IN THE LAYOUT YET. Give each one a part of the page (or a well made index with its key content), using its ids:\n${lines.join("\n")}` : "";
}

async function build(c: Ctx): Promise<Draft | null> {
  need(c, 130_000);
  return step<Draft>(
    c,
    "copy",
    1,
    "Building the page with their own words and photos",
    async (s) => {
      const buildSystem = await withKnowledge(BUILD_SYSTEM, "build");
      const r = await ask(c, s, buildSystem, buildUser(c.input, plan(c)) + uncovered(c), { capMs: 110_000, maxTokens: 24000, effort: "low", temperature: 0.4, images: images(c, ["sheet"]), parse: (t) => templateFrom(c, t) });
      if (!r) return null;
      s.model = r.model;
      if (r.value.dropped.length) console.log("studio sanitized", c.slug, r.value.dropped.join(","));
      return { value: { n: 1, spec: draftSpec(c, r.value.tpl), by: "model", model: r.model, changed: [] }, done: "Built the page for phone, tablet and desktop, with their own words and photos" };
    },
    "The page could not be built in time; showing the safe page",
  );
}

// ---------- 6. render at three widths + measured audit + the code checks ----------
async function renderAndAudit(c: Ctx, draft: Draft): Promise<boolean> {
  need(c, 50_000);
  const ok = await step<true>(
    c,
    "render",
    draft.n,
    `Rendering draft ${draft.n} in Chrome on a phone, a tablet and a desktop`,
    async () => {
      if (!draft.spec.page) return null;
      const r = await renderDraft({ html: pageDocument(draft.spec.page, c.renderSlots), widths: WIDTHS }, Math.min(55_000, left(c) - 3000));
      if (!r.ok) {
        console.log("studio render failed", c.slug, draft.n, r.error, "detail" in r ? r.detail : "");
        return null;
      }
      // an image of theirs that does not load is broken on their own site: it is marked in their inventory
      // and its slot disappears, so neither this repair nor any later draft can use it again
      const brokenSrc = new Set([r, ...Object.values(r.views ?? {})].flatMap((v) => v.images.broken));
      const inv0 = parseInventory(c.pitch.inventory);
      const gone = inv0 ? inv0.images.filter((i) => !i.broken && [...brokenSrc].some((b) => b && i.src.startsWith(b.replace(/\.\.\.$/, "").slice(0, 70)))) : [];
      if (inv0 && gone.length) {
        for (const i of gone) i.broken = true;
        await saveInventory(c.slug, inv0).catch(() => {});
        c.pitch.inventory = inv0;
        await refreshSlots(c);
      }
      const primary = existing(c, ((plan(c).understand?.primary ?? {}) as Record<string, unknown>).ids).slice(0, 40);
      if (gone.length) for (const v of [r, ...Object.values(r.views ?? {})]) v.images.broken = [`${gone.map((i) => `{{${i.id}}}`).join(", ")} (broken on their own site, now removed: use another of their images or none)`];
      const findings = [...findingsOf(r), ...viewFindings(r), ...lintPage(draft.spec.page, c.slots, c.source, primary), ...coverageFindings(coverageOf(draft.spec.page, c.input.inventory))];
      const lost = brandOnPage(c.run.state.brand ?? null, [r.palette, ...Object.values(r.views ?? {}).map((v) => v.palette)]);
      if (lost) findings.push({ id: "brand:lost", level: "block", weight: 8, text: "Their brand colours are gone", detail: `${lost}: carry at least one of their own colours (as the accent, a surface or the field), lifted, so the owner recognises their business` });
      const dark = darkFlip(c.run.state.brand ?? null, [r, ...Object.values(r.views ?? {})].map((v) => ({ width: v.width ?? 390, palette: v.palette })));
      if (dark) findings.push({ id: "brand:dark", level: "block", weight: 10, text: "A light site turned into a dark page", detail: dark });
      if (!/@media[^{]*min-width/i.test(draft.spec.page.css)) findings.push({ id: "lint:responsive", level: "fix", weight: 8, text: "The page has no tablet or desktop layout", detail: "the CSS has no min-width media query: the tablet and desktop get a stretched phone column; compose them" });
      draft.numbers = numbersOf(r);
      draft.findings = findings.map(({ detail: _d, ...f }) => (void _d, f));
      draft.score = scoreOf(findings);
      draft.rendered = true;
      c.lastFindings = findings;
      c.lastText = r.pageText;
      const views = [r, ...Object.values(r.views ?? {})].sort((a, b) => (a.width ?? 390) - (b.width ?? 390));
      c.lastShots = views.flatMap((v) => [
        { label: `Draft ${draft.n} at ${v.width ?? 390} px, the first screen:`, jpeg: v.screenshot.base64 },
        ...(v.full ? [{ label: `Draft ${draft.n} at ${v.width ?? 390} px, the whole page:`, jpeg: v.full.base64 }] : []),
      ]);
      const jpeg = Buffer.from(r.screenshot.base64, "base64");
      c.shots.set(draft.n, jpeg);
      // every draft keeps its own first screen at each width: the published one may not be the last
      const pics: Record<number, Buffer> = Object.fromEntries(views.map((v) => [v.width ?? 390, Buffer.from(v.screenshot.base64, "base64")]));
      await saveDraftShots(c.slug, draft.n, pics).catch((e) => console.error("draft shots save failed", c.slug, (e as Error).message));
      await saveShot(c.slug, jpeg)
        .then(() => (c.run.state.shotDraft = draft.n))
        .catch(() => {});
      return { value: true, done: `Rendered draft ${draft.n} in Chrome at 390, 768 and 1440 px in ${Math.round(r.elapsedMs / 100) / 10} s` };
    },
    `Could not open draft ${draft.n} in the browser this time`,
  );
  return Boolean(ok);
}

// ---------- 7. three critics, one per width, at once ----------
type Critique = { verdict: "publish" | "revise"; problems: Record<string, unknown>[] };
async function critique(c: Ctx, draft: Draft): Promise<Critique | null> {
  need(c, 85_000);
  const must = blocking(c.lastFindings);
  const measured = must.length ? `${must.length} measured thing${must.length > 1 ? "s" : ""} to fix` : "passes every measured check";
  const cov = draft.spec.page ? coverageOf(draft.spec.page, c.input.inventory) : null;
  return step<Critique>(
    c,
    "review",
    draft.n,
    `Three critics compare draft ${draft.n} with their site, on a phone, a tablet and a desktop`,
    async (s) => {
      const criticSystem = await withKnowledge(CRITIC_SYSTEM, "critic");
      const atWidth = (w: number) => {
        const mine = must.filter((f) => (w === 390 ? !/^w\d+:/.test(f.id) : f.id.startsWith(`w${w}:`) || !/^w\d+:/.test(f.id) && /^(lint|coverage)/.test(f.id)));
        const user = criticUser({ input: c.input, plan: { understand: plan(c).understand, concept: plan(c).concept }, n: draft.n, width: w, numbers: draft.numbers, must: mine.map((f) => f.detail), coverage: cov, page: c.lastText ?? "", tpl: draft.spec.page! });
        const seen: Seen[] = [];
        const orig = c.today[w];
        if (orig) seen.push({ label: `THE ORIGINAL site today at ${w} px (its first screen):`, jpeg: orig });
        seen.push(...c.lastShots.filter((x) => x.label.includes(`at ${w} px`)));
        return ask(c, s, criticSystem, user + `\n\nTHEIR BRAND (measured on their site)\n${brandText(c.run.state.brand ?? null)}`, {
          capMs: 75_000,
          maxTokens: 6000,
          effort: "medium",
          temperature: 0.3,
          images: seen,
          parse: (t) => {
            const o = json(t);
            if (!o || !Array.isArray(o.problems)) return null;
            return { verdict: o.verdict === "publish" ? "publish" : "revise", problems: (o.problems as Record<string, unknown>[]).filter((p) => p && typeof p === "object").slice(0, 6).map((p) => ({ width: w, ...p })) } as Critique;
          },
        });
      };
      const outs = await Promise.all(WIDTHS.map(atWidth));
      const got = outs.filter((x): x is { value: Critique; model: string } => Boolean(x));
      if (!got.length) return null;
      s.model = got[0].model;
      const problems = got.flatMap((x) => x.value.problems);
      const verdict: Critique["verdict"] = !must.length && got.length === WIDTHS.length && got.every((x) => x.value.verdict === "publish") ? "publish" : "revise";
      const value = { verdict, problems };
      draft.verdict = verdict;
      draft.critique = value;
      draft.problems = problems.map((p) => `${p.width}: ${String(p.wrong ?? "").slice(0, 160)}`);
      if (verdict === "publish") return { value, done: `Draft ${draft.n} ${measured}; the critics would show it to the owner` };
      return { value, done: `Draft ${draft.n} ${measured}; the critics found ${problems.length + must.length} things to change` };
    },
    `Draft ${draft.n} ${measured}; the critics did not answer in time`,
  );
}

// ---------- 8. revise ----------
async function revise(c: Ctx, draft: Draft, cr: Critique, repair = false): Promise<Draft | null> {
  need(c, 130_000);
  const must = c.lastFindings.length ? blocking(c.lastFindings) : (draft.findings ?? []).filter((f) => f.level !== "note").map((f) => ({ ...f, detail: f.text }));
  return step<Draft>(
    c,
    "revise",
    draft.n,
    repair ? `Fixing what the browser measured on draft ${draft.n}` : `Revising draft ${draft.n}`,
    async (s) => {
      const user = reviseUser({ input: c.input, plan: { concept: plan(c).concept, layout: plan(c).layout, system: plan(c).system }, n: draft.n, problems: cr.problems, must: must.map((f) => f.detail), tpl: draft.spec.page! });
      const r = await ask(c, s, REVISE_SYSTEM, user, { capMs: 110_000, maxTokens: 24000, effort: "low", temperature: 0.3, images: c.lastShots.filter((x) => /first screen/.test(x.label)), parse: (t) => templateFrom(c, t) });
      if (!r) return null;
      s.model = r.model;
      return { value: { n: draft.n + 1, spec: draftSpec(c, r.value.tpl), by: "critic", model: r.model, changed: ["page"] }, done: `Revised the page into draft ${draft.n + 1}` };
    },
    `The revision of draft ${draft.n} did not arrive in time`,
  );
}

// ---------- publish the best measured draft ----------
function best(drafts: Draft[]): Draft {
  const pages = drafts.filter((d) => d.spec.page);
  const measured = pages.filter((d) => d.rendered && typeof d.score === "number");
  if (!measured.length) return pages[pages.length - 1] ?? drafts[drafts.length - 1];
  // measured faults decide; a later draft wins a tie (it carries the critic's fixes)
  const faults = (d: Draft) => (d.findings ?? []).filter((f) => f.level !== "note").reduce((s, f) => s + f.weight, 0);
  return measured.reduce((a, b) => (faults(b) <= faults(a) ? b : a));
}

async function publish(c: Ctx): Promise<{ spec: CouldBeSpec; source: "model" | "fallback" } | { unchecked: true }> {
  const st = c.run.state;
  // a draft the browser never checked is not published: one more try of the browser while there is time,
  // and otherwise the run waits (a published page keeps its previous version; a first one stays "being made")
  if (publishable(st.drafts) === "unchecked") {
    const last = [...st.drafts].reverse().find((d) => d.spec.page);
    if (last && left(c) > 60_000) await renderAndAudit(c, last).catch(() => false);
    if (publishable(st.drafts) === "unchecked") {
      const next = nextCheck(st.checking?.tries ?? 0, Date.now());
      st.checking = { tries: next.tries, nextAt: next.nextAt };
      st.steps = st.steps.filter((s) => s.stage !== "check");
      st.steps.push({ stage: "check", round: next.tries, label: next.label, state: "now", at: new Date().toISOString() });
      await save(c);
      console.log("studio unchecked", c.slug, `try ${next.tries}`, next.nextAt);
      return { unchecked: true };
    }
    st.checking = undefined;
    st.steps = st.steps.filter((s) => s.stage !== "check");
  }
  if (!st.drafts.length) st.drafts.push({ n: 1, spec: fallbackCouldBeSpec(c.fallbackInput), by: "fallback", changed: [] });
  const pick = best(st.drafts);
  const checks = st.drafts.filter((d) => d.rendered).length;
  const shot = c.shots.get(pick.n);
  if (shot && st.shotDraft !== pick.n) await saveShot(c.slug, shot).then(() => (st.shotDraft = pick.n)).catch(() => {});
  const source = pick.spec.page ? "model" : "fallback";
  st.final = { n: pick.n, source, rendered: Boolean(pick.rendered), checks, at: new Date().toISOString() };
  st.steps.push({ stage: "publish", round: pick.n, label: pick.rendered ? `Showing draft ${pick.n}, the one that measured best` : "Showing the page", state: "done", at: new Date().toISOString() });
  await save(c);
  const spec = structuredClone(pick.spec);
  // no sentence the model wrote itself is published: what the repair could not replace is taken out
  if (spec.page && c.source.length > 40 && !(await designerPublished(c.slug))) {
    const { tpl, removed } = stripOwnCopy(spec.page, c.source);
    if (removed.length) {
      console.log("studio removed own copy", c.slug, removed.length);
      spec.page = tpl;
    }
  }
  const n = pick.numbers as { height?: number; heights?: Record<string, number> } | undefined;
  if (spec.page && n?.height) spec.page.height = n.height;
  if (spec.page && n?.heights) spec.page.heights = n.heights;
  return { spec, source };
}

export type StudioOutcome = { spec: CouldBeSpec; source: "model" | "fallback" } | { paused: true } | { unchecked: true } | { waiting: true };

async function setup(args: { slug: string; base: string; budgetMs?: number }): Promise<{ c: Ctx; refresh: () => Promise<void>; fallbackInput: CouldBeSpecInput; started: number }> {
  const started = Date.now();
  const p = await getPitch(args.slug);
  if (!p) throw new Error("no pitch");
  const place = await placeDetailsForRun(p.place_id).catch(() => null);
  const fallbackInput = specInputFor(p, place);
  const name = businessName(p, place);
  const c: Ctx = {
    slug: args.slug,
    pitch: p,
    place,
    input: { name, url: p.site_url || null, inventory: null, siteText: p.site_text, listingType: place?.primaryType ?? null, city: cityOf(place), slots: {}, photos: 0 },
    fallbackInput,
    base: args.base,
    deadline: started + (args.budgetMs ?? STUDIO_BUDGET_MS),
    run: { state: { steps: [], drafts: [] }, startedAt: started, updatedAt: started },
    slots: { name },
    renderSlots: { name },
    source: "",
    seen: { site: null, sheet: null },
    today: {},
    lastFindings: [],
    lastText: null,
    lastShots: [],
    shots: new Map(),
    looks: [],
  };
  const refresh = async () => {
    const signer = await getSigner(p.sender_id).catch(() => null);
    const data = await pageDataFor(c.pitch, place, signer?.name ?? null, c.base);
    c.slots = data.slots ?? {};
    const inv: Inventory | null = parseInventory(c.pitch.inventory);
    const own = new Map((inv?.images ?? []).map((i) => [i.id, i.src]));
    c.renderSlots = { ...c.slots, ...inventorySlots(inv, (id) => own.get(id) ?? "") };
    c.input = { ...c.input, name: c.slots.name ?? c.input.name, inventory: inv, slots: c.slots, photos: [1, 2, 3, 4, 5, 6].filter((n) => c.slots[`g${n}`]).length };
    const blocked = Boolean(c.run.state.siteBlocked);
    if (blocked) c.input.siteText = null;
    c.source = [inventorySource(inv), blocked ? null : p.site_text, blocked ? null : p.site_title, c.input.name, ...Object.entries(c.slots).filter(([k]) => !/^(m|l|g)\d|\.img$|\.href$|^(tel|maps|booking|photo|mailto)$/.test(k)).map(([, v]) => v)].filter(Boolean).join(" . ");
  };
  c.refresh = refresh;
  return { c, refresh, fallbackInput, started };
}

// A published page measured again with the current checks; when a fault that blocks publishing is found,
// one repair pass fixes what was measured, and the repaired page replaces it only if it measures better.
export async function repairPublished(args: { slug: string; base: string }): Promise<{ repaired: boolean; before: number; after: number | null }> {
  // a page the designer published from the editor is theirs: never measured again, stripped or replaced here
  if (await designerPublished(args.slug)) return { repaired: false, before: 0, after: null };
  const { c, refresh } = await setup({ ...args, budgetMs: 240_000 });
  await refresh();
  c.run = await openRun(args.slug);
  const st = c.run.state;
  const pick = st.final ? st.drafts.find((d) => d.n === st.final!.n) : null;
  if (!pick?.spec.page) return { repaired: false, before: 0, after: null };
  const current: Draft = { ...structuredClone(pick), rendered: false, critique: undefined, verdict: undefined };
  if (!(await renderAndAudit(c, current))) return { repaired: false, before: 0, after: null };
  const hardOf = (d: Draft) => (d.findings ?? []).filter((f) => f.level === "block" && HARD.test(f.id)).reduce((s, f) => s + f.weight, 0);
  const before = hardOf(current);
  if (!before) return { repaired: false, before, after: null };
  const next = await revise(c, current, { verdict: "revise", problems: [] }, true);
  if (!next) return { repaired: false, before, after: null };
  next.n = Math.max(...st.drafts.map((d) => d.n)) + 1;
  if (!(await renderAndAudit(c, next))) return { repaired: false, before, after: null };
  const after = hardOf(next);
  if (after >= before) {
    // no better repair: the live page still never shows a sentence, number or place the model made up
    if (current.spec.page && c.source.length > 40) {
      const { tpl, removed } = stripOwnCopy(current.spec.page, c.source);
      if (removed.length) {
        const spec = structuredClone(current.spec);
        spec.page = { ...tpl, height: current.spec.page.height, heights: current.spec.page.heights };
        await updateDesign(args.slug, spec);
        return { repaired: true, before, after: before };
      }
    }
    return { repaired: false, before, after };
  }
  st.drafts.push(next);
  st.final = { ...st.final!, n: next.n, checks: st.final!.checks + 1, at: new Date().toISOString() };
  await save(c);
  const spec = structuredClone(next.spec);
  const n = next.numbers as { height?: number; heights?: Record<string, number> } | undefined;
  if (spec.page) {
    if (n?.height) spec.page.height = n.height;
    if (n?.heights) spec.page.heights = n.heights;
    if (c.source.length > 40) spec.page = stripOwnCopy(spec.page, c.source).tpl;
  }
  await updateDesign(args.slug, spec);
  return { repaired: true, before, after };
}

export async function runStudio(args: { slug: string; base: string; budgetMs?: number }): Promise<StudioOutcome> {
  const { c, refresh, fallbackInput, started } = await setup(args);
  try {
    await refresh();
    [c.run, c.looks] = await Promise.all([openRun(args.slug), recentLooks(args.slug).catch(() => [])]);
    const st = c.run.state;
    // a run whose drafts could not be checked waits for its next try of the browser
    if (st.checking && Date.parse(st.checking.nextAt) > Date.now()) return { waiting: true };
    st.steps = st.steps.filter((s) => s.state !== "now"); // a step a dead worker left running is done again
    if (st.final) {
      const d = st.drafts.find((x) => x.n === st.final!.n) ?? st.drafts[st.drafts.length - 1];
      if (d) return { spec: structuredClone(d.spec), source: st.final.source };
    }
    st.calls = (st.calls ?? 0) + 1;
    if (Date.now() - c.run.startedAt > RUN_MAX_AGE_MS || st.calls > MAX_CALLS) return await publish(c);
    await save(c);

    try {
      // the models look at the site and its photos; a continued run looks again (images are never stored)
      if (await read(c)) await refresh();
      const [phone, tab, desk] = await Promise.all([getShot(c.slug).catch(() => null), getView(c.slug, 768).catch(() => null), getView(c.slug, 1440).catch(() => null)]);
      c.today = { 390: phone ? phone.bytes.toString("base64") : null, 768: tab?.toString("base64") ?? null, 1440: desk?.toString("base64") ?? null };
      // the purpose and three directions are worked out at the same time
      const pl = plan(c);
      if (!pl.understand || !pl.moodboard || !pl.concepts) {
        need(c, 110_000);
        await Promise.all([pl.understand ? null : understand(c), pl.moodboard ? null : moodboard(c)]);
        c.run.state.brief = { ...plan(c) };
        if (!plan(c).concepts) await concepts(c);
      }
      if (!plan(c).layout) await layout(c);
      if (!plan(c).system) await system(c);
      if (!st.drafts.length) {
        const d = await build(c);
        if (!d) return await publish(c);
        st.drafts.push(d);
        await save(c);
      }
      for (;;) {
        const d = st.drafts[st.drafts.length - 1];
        if (!d.rendered) {
          if (!(await renderAndAudit(c, d))) break;
        }
        if (d.verdict === "publish") break;
        if (st.drafts.length >= MAX_DRAFTS) {
          // measured faults are never published while a repair can remove them: one last pass that fixes
          // only what the browser measured (overflow, text off the screen or over other text, contrast)
          const hard = (d.findings ?? []).some((f) => f.level === "block" && HARD.test(f.id));
          if (!hard || st.drafts.length > MAX_DRAFTS) break;
          const next = await revise(c, d, { verdict: "revise", problems: [] }, true);
          if (!next) break;
          st.drafts.push(next);
          await save(c);
          continue;
        }
        if (!c.lastShots.length && !d.critique) {
          // continued after a render: render again so the critic has the pictures to look at
          d.rendered = false;
          continue;
        }
        const cr = d.critique ?? (await critique(c, d));
        if (!cr) break;
        if (cr.verdict === "publish") break;
        const next = await revise(c, d, cr);
        if (!next) break;
        st.drafts.push(next);
        await save(c);
      }
      return await publish(c);
    } catch (e) {
      if (e instanceof Pause) {
        await save(c);
        console.log("studio paused", args.slug, `call ${st.calls}`, `${Date.now() - started} ms`);
        return { paused: true };
      }
      throw e;
    }
  } catch (e) {
    console.error("studio failed", args.slug, (e as Error).message);
    const st = c.run.state;
    if (st.drafts.length) return publish(c).catch(() => ({ spec: fallbackCouldBeSpec(fallbackInput), source: "fallback" as const }));
    return { spec: fallbackCouldBeSpec(fallbackInput), source: "fallback" };
  } finally {
    const st = c.run.state;
    console.log(
      "studio call",
      args.slug,
      `${Date.now() - started} ms`,
      st.steps.map((s) => `${s.stage}${s.round || ""}:${s.state}:${s.ms ?? 0}ms${s.model ? `:${s.model}` : ""}`).join(" "),
      st.drafts.map((d) => `d${d.n}=${d.score ?? "-"}`).join(" "),
    );
  }
}
