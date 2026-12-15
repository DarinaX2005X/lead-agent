// What the landing shows, read from production records: the pitches behind real proof pages, the search
// the hero pitch came from, and each business's live Google Maps details (name, rating, phone, reviews).
// Places content is never written anywhere; this result is cached for a few hours so a busy landing
// does not call Google on every visit. The time-dependent "open now" line and the Google photo (its URL
// expires) are left out for that reason. Anything that fails leaves its part out instead of breaking the page.
import "server-only";
import { cacheLife } from "next/cache";
import { db } from "@/lib/db";
import { getPitch, type PitchRow } from "@/lib/pitch/store";
import { placeDetails, type PlaceDetails } from "@/lib/pitch/place";
import { hostOf } from "@/lib/pitch/readings";
import { parseCouldBeSpec, type CouldBeSpec } from "@/lib/couldbe";
import { tradeOf, type CouldBeData } from "@/components/ui/CouldBe";
import type { Snag } from "@/components/ui/Capture";
import type { LeadRowData } from "@/components/ui/Lead";
import { listingName } from "@/lib/studio/names";
import { businessName } from "@/lib/studio/data";
import { HERO_SLUG, PROOF_SLUGS } from "./config";

export type LandingProof = {
  slug: string;
  kind: "site" | "no_site";
  name: string;
  host: string;
  shot: string | null; // our own capture route; null when there is no site to show
  couldShot: string | null; // the published could-be page's first phone screen as the studio's Chrome rendered it
  snags: Snag[];
  finding: { title: string; fact: string; meaning: string } | null;
  couldBe: CouldBeData;
  spec: CouldBeSpec | null;
  openMs: number | null; // how long the site took to open in Chrome, as measured
  emailSubject: string | null;
};

export type LandingLead = LeadRowData & { opener: string | null };

export type LandingData = {
  hero: LandingProof | null;
  search: { niche: string; city: string; town: string; offer: string; leads: LandingLead[]; heroN: number | null } | null;
  proofs: LandingProof[];
};

type StoredLead = { n: number; placeId: string; reason?: { evidence?: string } | null; opener?: string | null };

function cleanTitle(t: string | null): string | null {
  if (!t) return null;
  const first = t.split(/\s[|:-]\s/)[0].trim();
  return first.length > 2 && first.length <= 46 && !/^(home|welcome|index|page not found|not found|error|404)$/i.test(first) ? first : null;
}

// the name the proof page and /work show (a listing name stuffed with search words is shortened there)
function nameOf(p: PitchRow, place: PlaceDetails | null): string {
  return place || p.display_name ? businessName(p, place) : (cleanTitle(p.site_title) ?? (hostOf(p.site_url) || "A local business"));
}

function proofOf(p: PitchRow, place: PlaceDetails | null): LandingProof {
  const name = nameOf(p, place);
  const ready = p.kind === "site" && p.status === "ready";
  const readings = p.readings ?? [];
  const snags: Snag[] = readings.map((r, i) => ({
    n: i + 1,
    title: r.title,
    detail: [r.fact, r.meaning].filter(Boolean).join(" "),
    at: ready ? r.at : null,
  }));
  const top = readings[0];
  return {
    slug: p.slug,
    kind: p.kind,
    name,
    host: hostOf(p.site_url),
    shot: ready ? `/p/${p.slug}/shot.jpg` : null,
    // the address changes whenever the published page does, so no browser or CDN keeps an older picture
    couldShot: p.couldbe_status === "ready" ? `/p/${p.slug}/could-be/shot.jpg?v=${Date.parse(p.updated_at) || 0}` : null,
    snags,
    finding: top ? { title: top.title, fact: top.fact, meaning: top.meaning } : null,
    couldBe: {
      name,
      trade: tradeOf(place?.primaryType),
      tagline: p.makeover?.tagline ?? null,
      open: null,
      rating: place?.rating ?? null,
      reviewCount: place?.reviewCount ?? null,
      phone: place?.phone ?? null,
      bookingUrl: p.booking_url,
      bookLabel: p.makeover?.cta ?? null,
      mapsUrl: place?.mapsUrl ?? null,
      address: place?.address ?? null,
      services: p.makeover?.services ?? [],
      reviews: place?.reviews ?? [],
      hours: place?.hours ?? [],
      photo: null,
      preparedBy: null,
    },
    spec: p.couldbe_status === "ready" ? parseCouldBeSpec(p.couldbe) : null,
    openMs: p.capture && typeof (p.capture as { navigationMs?: number }).navigationMs === "number" ? (p.capture as { navigationMs: number }).navigationMs : null,
    emailSubject: p.email?.subject ?? null,
  };
}

async function proofFor(slug: string): Promise<{ row: PitchRow; proof: LandingProof } | null> {
  const row = await getPitch(slug).catch(() => null);
  if (!row || row.removed_at) return null;
  const place = await placeDetails(row.place_id, 4000).catch(() => null);
  return { row, proof: proofOf(row, place) };
}

async function searchFor(row: PitchRow): Promise<LandingData["search"]> {
  if (!row.search_id) return null;
  const rows = (await db()`select offer_text, niche, city, leads from searches where id = ${row.search_id}`.catch(() => [])) as {
    offer_text: string;
    niche: string;
    city: string;
    leads: StoredLead[];
  }[];
  const s = rows[0];
  if (!s) return null;
  const first = s.leads.filter((l) => l.n <= 5);
  const details = await Promise.all(first.map((l) => placeDetails(l.placeId, 4000).catch(() => null)));
  const leads: LandingLead[] = [];
  first.forEach((l, i) => {
    const d = details[i];
    if (!d || !l.reason?.evidence) return; // no name, no row: we never guess a business's name
    leads.push({
      n: l.n,
      // a keyword-stuffed listing ("Plumbers Near Me, Water Heater, ...") shows the studio's clean name
      name: listingName(d.name, d.primaryType, s.city.split(",")[0].trim()),
      trade: tradeOf(d.primaryType),
      reason: l.reason.evidence,
      rating: d.rating,
      reviewCount: d.reviewCount,
      pitched: l.n === row.lead_n,
      opener: l.opener || null,
    });
  });
  return { niche: s.niche, city: s.city, town: s.city.split(",")[0].trim(), offer: s.offer_text, leads, heroN: row.lead_n };
}

export async function loadLanding(): Promise<LandingData> {
  "use cache";
  cacheLife({ stale: 600, revalidate: 6 * 3600, expire: 7 * 24 * 3600 });

  const [hero, ...rest] = await Promise.all([proofFor(HERO_SLUG), ...PROOF_SLUGS.map((s) => proofFor(s))]);
  const search = hero ? await searchFor(hero.row).catch(() => null) : null;
  return {
    hero: hero?.proof ?? null,
    search,
    // a before-and-after needs a before: a business that had no site stays out of the gallery
    proofs: rest.filter((x): x is NonNullable<typeof x> => Boolean(x)).map((x) => x.proof).filter((p) => p.kind === "site"),
  };
}
