// Lead search: Places Text Search -> each business's own homepage fetched in parallel -> site signals
// -> ranked by fit for what the freelancer sells -> one decisive reason and an opener per lead.
// Budget: the whole reply must land in ASI:One under 20 s; this runs in about 4-8 s.
import "server-only";
import { randomBytes } from "node:crypto";
import type { Lead, Offer, Signal } from "@/lib/contracts";
import { db } from "@/lib/db";
import { searchPlaces, type Place } from "@/lib/places";
import { fetchPage } from "@/lib/safe-fetch";
import { scoreSite } from "@/lib/signals";
import { writeOpeners } from "@/lib/leads/openers";
import { directoryOf } from "@/lib/leads/directories";

export type StoredLead = Omit<Lead, "name" | "address" | "phone" | "website" | "rating" | "reviewCount" | "mapsUrl" | "primaryType">;

export type SearchOutcome = {
  searchId: string;
  offer: Offer;
  offerText: string;
  niche: string;
  city: string;
  leads: Lead[]; // only the ones shown now
  totalFound: number; // places returned by Google
  totalQualified: number; // places with a real reason
  shownFrom: number; // 1-based number of the first lead shown
};

const MIN_FIT = 0.3;

function siteKey(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function placeSignals(p: Place): Signal[] {
  const out: Signal[] = [];
  const directory = directoryOf(p.website);
  if (!p.website)
    out.push({ id: "no_website", severity: 1, evidence: "No website at all on its Google listing", offers: ["website", "seo", "booking"] });
  else if (directory)
    out.push({ id: "no_website", severity: 0.95, evidence: `Its Google listing links to a ${directory} page instead of a website of its own`, offers: ["website", "seo", "booking"] });
  if (p.rating !== null && p.reviewCount !== null && p.reviewCount >= 5 && p.rating < 4.0)
    out.push({ id: "low_rating", severity: p.rating < 3.5 ? 0.85 : 0.65, evidence: `Rated ${p.rating.toFixed(1)}★ from ${p.reviewCount} Google reviews`, offers: ["reviews"] });
  if (p.reviewCount !== null && p.reviewCount < 15)
    out.push({ id: "few_reviews", severity: p.reviewCount < 5 ? 0.7 : 0.55, evidence: `Only ${p.reviewCount} Google review${p.reviewCount === 1 ? "" : "s"}`, offers: ["reviews", "seo"] });
  return out;
}

function rank(signals: Signal[], offer: Offer): { fit: number; reason: Signal | null; others: Signal[] } {
  if (offer === "booking" && signals.some((s) => s.id === "has_online_booking")) return { fit: 0, reason: null, others: [] };
  const relevant = signals.filter((s) => s.severity > 0 && (offer === "other" ? true : s.offers.includes(offer))).sort((a, b) => b.severity - a.severity);
  if (!relevant.length) return { fit: 0, reason: null, others: [] };
  const fit = Math.min(1, relevant[0].severity + 0.05 * (relevant.length - 1));
  return { fit, reason: relevant[0], others: relevant.slice(1, 4) };
}

export function toLead(p: Place, s: StoredLead): Lead {
  return { ...s, name: p.name, address: p.address, phone: p.phone, website: p.website, rating: p.rating, reviewCount: p.reviewCount, mapsUrl: p.mapsUrl, primaryType: p.primaryType };
}

export async function runSearch(args: {
  senderId: string;
  sessionId?: string;
  offer: Offer;
  offerText: string;
  niche: string;
  city: string;
  count: number;
  deadline: number; // epoch ms by which we must have an answer
}): Promise<SearchOutcome> {
  // Google orders by prominence: the first 20 are the most established businesses, which rarely need
  // help. Up to 3 pages (60 places) reach the smaller ones. Each page's homepages are fetched as soon as
  // that page arrives, while the next page is requested, so a slow network still reaches page 3.
  const query = `${args.niche} in ${args.city}`;
  const msLeft = () => args.deadline - Date.now();
  // One business often has two listings with the same site: the first seen is checked, and the one
  // with more reviews is kept for the list.
  const seen = new Map<string, Place>();
  const checks: Promise<{ place: Place; fit: number; reason: Signal | null; others: Signal[] }>[] = [];
  const check = (p: Place) => {
    const key = p.website ? siteKey(p.website) : `id:${p.placeId}`;
    const prev = seen.get(key);
    if (prev) {
      if ((p.reviewCount ?? 0) > (prev.reviewCount ?? 0)) seen.set(key, p);
      return;
    }
    seen.set(key, p);
    checks.push(
      (async () => {
        const signals = [...placeSignals(p)];
        // a directory profile is not the business's own site: nothing on it is theirs to judge
        if (p.website && !directoryOf(p.website)) {
          // slow sites are left unjudged ("not inspected"), never a stall: the answer must land in time
          const page = await fetchPage(p.website, { timeoutMs: Math.max(1500, Math.min(3500, msLeft() - 4500)), maxBytes: 1_500_000 });
          const site = scoreSite({ url: p.website, finalUrl: page.finalUrl, html: page.html, fetchError: page.error, httpStatus: page.status });
          signals.push(...site.signals);
        }
        return { place: seen.get(key) ?? p, ...rank(signals, args.offer) };
      })(),
    );
  };
  const first = await searchPlaces(query, args.senderId);
  first.places.forEach(check);
  let nextPageToken = first.nextPageToken;
  for (let page = 2; page <= 3 && nextPageToken && msLeft() > 6_500; page++) {
    const more = await searchPlaces(query, args.senderId, { pageToken: nextPageToken, timeoutMs: Math.min(2500, msLeft() - 5000) }).catch(() => null);
    if (!more) break;
    more.places.forEach(check);
    nextPageToken = more.nextPageToken;
  }
  const scored = await Promise.all(checks);
  const places = [...seen.values()];

  const qualified = scored
    .filter((x) => x.reason && x.fit >= MIN_FIT)
    // most decisive first; among equals, the more established business (more reviews) first
    .sort((a, b) => b.fit - a.fit || (b.place.reviewCount ?? 0) - (a.place.reviewCount ?? 0));

  const stored: StoredLead[] = qualified.map((x, i) => ({
    n: i + 1,
    placeId: x.place.placeId,
    reason: x.reason!,
    others: x.others,
    fit: Math.round(x.fit * 100) / 100,
    opener: "",
  }));
  const shownCount = Math.min(args.count, stored.length);
  const shown = qualified.slice(0, shownCount).map((x, i) => toLead(x.place, stored[i]));

  const openers = await writeOpeners(shown, args.offerText, Math.max(1500, Math.min(6000, msLeft() - 1500)));
  shown.forEach((l, i) => {
    l.opener = openers[i];
    stored[i].opener = openers[i];
  });

  const searchId = randomBytes(8).toString("hex");
  await db()`
    insert into searches (id, sender_id, session_id, offer, offer_text, niche, city, leads, shown, next_page_token)
    values (${searchId}, ${args.senderId}, ${args.sessionId ?? null}, ${args.offer}, ${args.offerText}, ${args.niche}, ${args.city},
            ${JSON.stringify(stored)}::jsonb, ${shownCount}, ${nextPageToken})`.catch(() => {});

  return {
    searchId,
    offer: args.offer,
    offerText: args.offerText,
    niche: args.niche,
    city: args.city,
    leads: shown,
    totalFound: places.length,
    totalQualified: stored.length,
    shownFrom: 1,
  };
}

export type StoredSearch = {
  id: string;
  offer: Offer;
  offer_text: string;
  niche: string;
  city: string;
  leads: StoredLead[];
  shown: number;
};

export async function latestSearch(senderId: string): Promise<StoredSearch | null> {
  const rows = (await db()`
    select id, offer, offer_text, niche, city, leads, shown from searches
    where sender_id = ${senderId} and created_at > now() - interval '24 hours'
    order by created_at desc limit 1`) as StoredSearch[];
  return rows[0] ?? null;
}

// "more": the next leads of the latest search. Names and details are fetched live again.
export async function moreFromLatest(senderId: string, count: number, deadline: number): Promise<SearchOutcome | null> {
  const s = await latestSearch(senderId);
  if (!s) return null;
  const next = s.leads.slice(s.shown, s.shown + count);
  if (!next.length) return { searchId: s.id, offer: s.offer, offerText: s.offer_text, niche: s.niche, city: s.city, leads: [], totalFound: s.leads.length, totalQualified: s.leads.length, shownFrom: s.shown + 1 };
  const { places } = await searchPlaces(`${s.niche} in ${s.city}`, senderId);
  const byId = new Map(places.map((p) => [p.placeId, p]));
  const leads = next.filter((l) => byId.has(l.placeId)).map((l) => toLead(byId.get(l.placeId)!, l));
  const openers = await writeOpeners(leads, s.offer_text, Math.max(1500, Math.min(6000, deadline - Date.now() - 1500)));
  leads.forEach((l, i) => (l.opener = openers[i]));
  const updated = s.leads.map((l) => {
    const i = leads.findIndex((x) => x.placeId === l.placeId);
    return i >= 0 ? { ...l, opener: openers[i] } : l;
  });
  await db()`update searches set shown = ${s.shown + next.length}, leads = ${JSON.stringify(updated)}::jsonb where id = ${s.id}`.catch(() => {});
  return { searchId: s.id, offer: s.offer, offerText: s.offer_text, niche: s.niche, city: s.city, leads, totalFound: s.leads.length, totalQualified: s.leads.length, shownFrom: s.shown + 1 };
}
