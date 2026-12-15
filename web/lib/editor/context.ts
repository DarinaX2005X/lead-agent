/**
 * lib/editor/context.ts
 * EditorContext: the runtime context for one slug's editor session.
 *
 * EditorContext = {
 *   slug, name, title, description,
 *   published: CouldBeSpec,
 *   slots: SlotData,
 *   images: { key, src, alt, credit: string | null }[],
 *   concepts: { label, gamut: { field, surface, ink, quiet, accent, on_accent }, type: { display, body } }[],
 *   chosen: number,   -- index into concepts[] that is currently active
 *   source: string,   -- original site URL/content for lintPage
 * }
 */

import "server-only";
import { getPitch, getSigner } from "@/lib/pitch/store";
import { placeDetails } from "@/lib/pitch/place";
import { baseUrl } from "@/lib/pitch/run";
import { parseCouldBeSpec } from "@/lib/couldbe";
import { businessName, pageDataFor } from "@/lib/studio/data";
import { getRun } from "@/lib/studio/store";
import { inventorySource, parseInventory } from "@/lib/site/inventory";
import type { CouldBeSpec } from "@/lib/couldbe";
import type { SlotData } from "@/lib/couldbe/html";

// ---------------------------------------------------------------------------
// Concept gamut / type
// ---------------------------------------------------------------------------

export interface ConceptGamut {
  field: string;
  surface: string;
  ink: string;
  quiet: string;
  accent: string;
  on_accent: string;
}

export interface ConceptType {
  display: string;
  body: string;
}

export interface Concept {
  label: string;
  gamut: ConceptGamut;
  type: ConceptType;
  /** Google Fonts URL for this concept's type pair */
  fontsUrl?: string;
}

// ---------------------------------------------------------------------------
// EditorImage
// ---------------------------------------------------------------------------

export interface EditorImage {
  /** Slot key (m1, m2, g1, …) */
  key: string;
  /** Image URL */
  src: string;
  /** Alt text */
  alt: string;
  /** Credit / caption (null if none) */
  credit: string | null;
}

// ---------------------------------------------------------------------------
// EditorContext
// ---------------------------------------------------------------------------

export interface EditorContext {
  slug: string;
  /** Business display name */
  name: string;
  /** Page title */
  title: string;
  /** Meta description for the export */
  description: string;
  /** The current CouldBe spec (designer's AI redesign, page template, etc.) */
  published: CouldBeSpec;
  /** All slot values for this business */
  slots: SlotData;
  /** All available images for this business */
  images: EditorImage[];
  /** Design concepts (palette + type pairings) */
  concepts: Concept[];
  /** Index into concepts[] that is currently chosen */
  chosen: number;
  /** Source site URL or content (used by lintPage and stripOwnCopy) */
  source: string;
  /** Where each image of their own site really lives (m<N> to its original address), for the export:
   *  fetched through the SSRF-safe path exactly like the /p/[slug]/img/[id] photo proxy does. */
  imageSources: Record<string, string>;
}

// loadContext: the real body, written on import (Shelled wrote the types and a stand-in).
const hex = (v: unknown): string | null => (typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v.trim()) ? v.trim().toLowerCase() : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

function conceptOf(raw: unknown, i: number): Concept | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const g = (o.gamut ?? {}) as Record<string, unknown>;
  const t = (o.type ?? {}) as Record<string, unknown>;
  const gamut = { field: hex(g.field), surface: hex(g.surface), ink: hex(g.ink), quiet: hex(g.quiet), accent: hex(g.accent), on_accent: hex(g.on_accent) };
  if (Object.values(gamut).some((v) => !v) || !str(t.display) || !str(t.body)) return null;
  const idea = str(o.idea).replace(/\s+/g, " ").trim();
  return { label: idea ? idea.split(/[.:;]/)[0].slice(0, 60) : `Direction ${i + 1}`, gamut: gamut as Concept["gamut"], type: { display: str(t.display), body: str(t.body) } };
}

async function readContext(slug: string): Promise<EditorContext | null> {
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at || p.couldbe_status !== "ready") return null;
  const published = parseCouldBeSpec(p.couldbe);
  if (!published?.page) return null;
  const [place, signer, run] = await Promise.all([placeDetails(p.place_id, 4000).catch(() => null), getSigner(p.sender_id).catch(() => null), getRun(slug).catch(() => null)]);
  const data = await pageDataFor(p, place, signer?.name ?? null, baseUrl());
  const slots = data.slots ?? {};
  const name = businessName(p, place);
  const inv = parseInventory(p.inventory);
  const alts = new Map((inv?.images ?? []).map((im) => [im.id, im.alt]));
  const images: EditorImage[] = Object.entries(slots)
    .filter(([k, v]) => /^(g\d+|m\d+)$/.test(k) && typeof v === "string" && /^https?:\/\//.test(v))
    .map(([k, v]) => ({ key: k, src: v as string, alt: alts.get(k) || (k.startsWith("g") ? `Photo of ${name} from its Google listing` : `Image from ${name}'s own site`), credit: (slots[`${k}.credit`] as string | undefined) ?? null }));
  const brief = (run?.state.brief ?? {}) as { concepts?: unknown[]; concept?: unknown };
  const concepts = (brief.concepts ?? []).map(conceptOf).filter((c): c is Concept => Boolean(c));
  const chosenRaw = conceptOf(brief.concept, 0);
  let chosen = chosenRaw ? concepts.findIndex((c) => c.gamut.field === chosenRaw.gamut.field && c.gamut.accent === chosenRaw.gamut.accent && c.type.display === chosenRaw.type.display) : -1;
  if (chosen < 0 && chosenRaw) {
    concepts.unshift(chosenRaw);
    chosen = 0;
  }
  const source = [inventorySource(inv), p.site_text, p.site_title, name, ...Object.entries(slots).filter(([k]) => !/^(m|l|g)\d|\.img$|\.href$|^(tel|maps|booking|photo|mailto)$/.test(k)).map(([, v]) => v)].filter(Boolean).join(" . ");
  const description = (slots.t1 || p.makeover?.tagline || `${name}: services, reviews, hours and how to reach them.`) as string;
  const imageSources = Object.fromEntries((inv?.images ?? []).filter((im) => /^m\d{1,3}$/.test(im.id) && !(im as { broken?: boolean }).broken).map((im) => [im.id, im.src]));
  return { slug, name, title: name, description: description.slice(0, 160), published, slots, images, concepts, chosen, source, imageSources };
}

// One read per editing session: opening the editor reads the pitch, its Google listing and the studio's
// directions fresh; every save, undo and redo after that reuses it for ten minutes on this server instance
// instead of calling Google again (a save used to take about three seconds). Publish forgets it.
const TTL_MS = 10 * 60_000;
const memo = new Map<string, { at: number; ctx: Promise<EditorContext | null> }>();

export function loadContext(slug: string, opts: { fresh?: boolean } = {}): Promise<EditorContext | null> {
  const hit = memo.get(slug);
  if (!opts.fresh && hit && Date.now() - hit.at < TTL_MS) return hit.ctx;
  const ctx = readContext(slug).catch(() => null);
  memo.set(slug, { at: Date.now(), ctx });
  ctx.then((c) => {
    if (!c) memo.delete(slug);
  });
  if (memo.size > 200) memo.delete(memo.keys().next().value as string);
  return ctx;
}

export function forgetContext(slug: string): void {
  memo.delete(slug);
}
