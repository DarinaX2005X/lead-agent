// Searches kept for later (table search_memory), so the suggested prompts and anything asked again are
// answered at once without a Google Maps call, and a designer never meets a bare "daily limit":
//   - every live search with 3 or more good leads is kept, keyed by kind of business, city and offer;
//   - the suggested prompts (agent profiles, the landing example) are prepared ahead from earlier searches
//     (prepareMemory), with the few Places calls that needs taken from the free budget;
//   - a search asked again within a few days is served from memory, said plainly;
//   - when the day's lookups are spent, the closest kept search (same kind of business, or same city)
//     is served instead, said plainly too.
// Serving copies the leads into the designer's own search, so "pitch 3", "more" and filters work as usual.
import "server-only";
import { randomBytes } from "node:crypto";
import { OFFERS, type Lead, type Offer } from "@/lib/contracts";
import { defaultOfferText } from "@/lib/leads/parse";
import { db } from "@/lib/db";
import { knownPlace, type Place } from "@/lib/places";
import { remember } from "@/lib/places-budget";
import { placeDetails } from "@/lib/pitch/place";
import { fetchPage } from "@/lib/safe-fetch";
import { gatherContacts, hasDirect, withPhone, type Contacts } from "@/lib/leads/contacts";
import { storyRank } from "@/lib/leads/story";
import { leadName } from "@/lib/leads/brand";
import { writeOpeners } from "@/lib/leads/openers";
import { NOT_INSPECTED, rankSignals, toLead, type SearchOutcome, type StoredLead } from "@/lib/leads/search";

// searched_at: when the search itself ran (what the designer is told); prepared_at: when it was last made ready
export type Memory = { key: string; niche: string; city: string; offer: Offer; offerText: string; leads: StoredLead[]; prepared_at: string; searched_at: string };

const STATE = /,.*$/;
export const nicheKey = (n: string) => n.toLowerCase().replace(/^(small|independent|local)\s+/, "").replace(/\s+/g, " ").trim();
export const cityKey = (c: string) => c.toLowerCase().replace(STATE, "").replace(/\s+/g, " ").trim();
export const memoryKey = (niche: string, city: string, offer: Offer) => `${offer}|${nicheKey(niche)}|${cityKey(city)}`;

// The memory is shared by every designer, so it holds only canonical words, never what one person typed:
// the kind of business in lower case and the city in title case, letters, digits and a few marks only.
// no dots: "evil.com" or "www.x.io" would be turned into links by a chat client
const SAFE = /^[\p{L}\p{N}][\p{L}\p{N} &'-]{1,59}$/u;
const LINKISH = /\.[a-z]{2,}|www/i;
export function canonicalNiche(n: string): string | null {
  const k = nicheKey(n);
  return SAFE.test(k) && !LINKISH.test(k) ? k : null;
}
export function canonicalCity(c: string): string | null {
  const k = cityKey(c);
  if (!SAFE.test(k) || LINKISH.test(k)) return null;
  return k.replace(/(^|[\s-])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase());
}

export async function keepSearch(a: { niche: string; city: string; offer: Offer; offerText: string; leads: StoredLead[]; searchedAt?: string }): Promise<void> {
  const niche = canonicalNiche(a.niche);
  const city = canonicalCity(a.city);
  if (a.leads.length < 3 || !niche || !city || !(OFFERS as readonly string[]).includes(a.offer)) return;
  const at = a.searchedAt ?? new Date().toISOString();
  // the offer's own plain name, never the designer's words; on a repeat only the leads and times change
  await db()`
    insert into search_memory (key, niche, city, offer, offer_text, leads, searched_at)
    values (${memoryKey(niche, city, a.offer)}, ${niche}, ${city}, ${a.offer}, ${defaultOfferText(a.offer)}, ${JSON.stringify(a.leads)}::jsonb, ${at})
    on conflict (key) do update set niche = excluded.niche, city = excluded.city, offer_text = excluded.offer_text, leads = excluded.leads, prepared_at = now(), searched_at = excluded.searched_at
      where jsonb_array_length(excluded.leads) >= least(jsonb_array_length(search_memory.leads), 5)`.catch((e) => console.error("search not kept", (e as Error).message));
}

export async function findMemory(niche: string, city: string, offer: Offer, maxDays = 7): Promise<Memory | null> {
  const rows = (await db()`
    select key, niche, city, offer, offer_text as "offerText", leads, prepared_at, searched_at from search_memory
    where key = ${memoryKey(niche, city, offer)} and searched_at > now() - make_interval(days => ${maxDays})`.catch(() => [])) as Memory[];
  return rows[0] ?? null;
}

// The closest kept search: the same kind of business elsewhere, else the same city, the freshest first.
export async function closestMemory(niche: string | null, city: string | null, offer: Offer, maxDays = 14): Promise<Memory | null> {
  const n = niche ? nicheKey(niche) : "";
  const c = city ? cityKey(city) : "";
  const rows = (await db()`
    select key, niche, city, offer, offer_text as "offerText", leads, prepared_at, searched_at from search_memory
    where searched_at > now() - make_interval(days => ${maxDays})
      and (split_part(key, '|', 2) = ${n} or split_part(key, '|', 3) = ${c})
    order by (split_part(key, '|', 2) = ${n} and split_part(key, '|', 3) = ${c}) desc,
             (split_part(key, '|', 2) = ${n}) desc, (offer = ${offer}) desc, searched_at desc
    limit 1`.catch(() => [])) as Memory[];
  return rows[0] ?? null;
}

// Leads of a kept search that can be shown again (named, and found on the site itself)
export const usable = (m: Memory | null) => (m ? m.leads.filter((l) => l.brand && !NOT_INSPECTED.test(l.reason.evidence)).length : 0);

export function whenSaid(iso: string): string {
  const h = (Date.now() - new Date(iso).getTime()) / 3600_000;
  if (h < 1) return "a little earlier";
  if (h < 20) return "earlier today";
  if (h < 44) return "yesterday";
  return `${Math.round(h / 24)} days ago`;
}

// The kept leads as this designer's own search, shown now; no Places call (the cache holds the details).
export async function serveMemory(senderId: string, sessionId: string | undefined, kept: Memory, count: number): Promise<SearchOutcome> {
  // what reaches the designer is canonical again, whatever a row holds
  const niche = canonicalNiche(kept.niche) ?? canonicalNiche(kept.key.split("|")[1] ?? "") ?? "businesses";
  const city = canonicalCity(kept.city) ?? canonicalCity(kept.key.split("|")[2] ?? "") ?? "your area";
  const m: Memory = { ...kept, niche, city, offerText: defaultOfferText(kept.offer) };
  const places = await Promise.all(m.leads.map((l) => knownPlace(l.placeId)));
  const usable = m.leads.flatMap((l, i) => (places[i] && l.brand && !NOT_INSPECTED.test(l.reason.evidence) ? [{ l, p: places[i]! }] : []));
  const stored: StoredLead[] = usable.map(({ l }, i) => ({ ...l, n: i + 1 }));
  const shown: Lead[] = usable.slice(0, count).map(({ p }, i) => toLead({ ...p, name: stored[i].brand! }, stored[i]));
  const openers = writeOpeners(shown.map((x, i) => ({ ...x, owner: stored[i].owner ?? null })));
  shown.forEach((x, i) => {
    x.opener = openers[i];
    stored[i].opener = openers[i];
  });
  const searchId = randomBytes(8).toString("hex");
  await db()`
    insert into searches (id, sender_id, session_id, offer, offer_text, niche, city, leads, shown, next_page_token)
    values (${searchId}, ${senderId}, ${sessionId ?? null}, ${m.offer}, ${m.offerText}, ${m.niche}, ${m.city}, ${JSON.stringify(stored)}::jsonb, ${shown.length}, ${null})`;
  return { searchId, offer: m.offer, offerText: m.offerText, niche: m.niche, city: m.city, leads: shown, totalFound: stored.length, totalQualified: stored.length, shownFrom: 1, queries: 0 };
}

// ---------- preparing the suggested prompts ahead, from earlier searches ----------

const HOST = /\b((?:[a-z0-9-]+\.)+[a-z]{2,})\b/i;

async function siteOf(l: StoredLead, place: Place | null): Promise<string | null> {
  if (place?.website) return place.website;
  const checked = (l.contacts as Contacts | undefined)?.checked?.[0];
  if (checked) return checked;
  const rows = (await db()`select site_url from pitches where place_id = ${l.placeId} and site_url <> '' order by created_at desc limit 1`.catch(() => [])) as { site_url: string }[];
  if (rows[0]) return rows[0].site_url;
  const host = [l.reason.evidence, ...l.others.map((o) => o.evidence)].map((e) => e.match(HOST)?.[1]).find((h) => h && !/^(google|facebook|yelp)\./i.test(h));
  return host ? `https://${host}` : null;
}

// One earlier lead made ready to show again: its name, its site and its published contacts, kept in the
// Places cache as a basic listing (pp:). Null when it has no real name or nothing to reach it by.
async function hydrate(raw: StoredLead, offer: Offer, deadline: number): Promise<StoredLead | null> {
  // an earlier search may have ranked by older rules: its findings are ranked again by today's
  const ranked = rankSignals([raw.reason, ...raw.others].filter((x) => x && !NOT_INSPECTED.test(x.evidence)), offer);
  if (!ranked.reason || ranked.fit < 0.3) return null;
  const l: StoredLead = { ...raw, reason: ranked.reason, others: ranked.others };
  const known = await knownPlace(l.placeId);
  const details = known ? null : await placeDetails(l.placeId, 3000).catch(() => null);
  const name = known?.name ?? details?.name;
  if (!name) return null;
  const type = known?.primaryType ?? details?.primaryType ?? null;
  const address = known?.address ?? details?.address ?? null;
  const brand = l.brand ?? leadName(name, type, address);
  if (!brand) return null;
  const website = l.reason.id === "no_website" ? null : await siteOf(l, known);
  if (l.reason.id !== "no_website" && !website) return null;
  let contacts = l.contacts as Contacts | undefined;
  if (!contacts?.channels?.length && website && Date.now() < deadline - 4000) {
    const page = await fetchPage(website, { timeoutMs: 4000, maxBytes: 1_500_000 }).catch(() => null);
    contacts = await gatherContacts(page?.html ? { url: page.finalUrl || website, html: page.html } : null, website, 3000).catch(() => undefined);
  }
  const phone = known?.phone ?? details?.phone ?? null;
  const mapsUrl = known?.mapsUrl ?? details?.mapsUrl ?? null;
  // no phone in a basic listing: the Google Maps listing (where the phone is shown) is the way to reach them
  if (!withPhone(contacts, phone).length && mapsUrl && /^https:\/\/(maps\.google\.com|www\.google\.com\/maps)\//.test(mapsUrl))
    contacts = { channels: [{ kind: "listing", value: "Google Maps listing", url: mapsUrl }], checked: contacts?.checked ?? [] };
  if (!withPhone(contacts, phone).length) return null;
  if (!known)
    await remember(`pp:${l.placeId}`, {
      placeId: l.placeId,
      name,
      address,
      phone,
      website,
      rating: details?.rating ?? null,
      reviewCount: details?.reviewCount ?? null,
      mapsUrl: details?.mapsUrl ?? null,
      primaryType: type,
      status: null,
      full: false,
    } satisfies Place);
  return { ...l, brand, ...(contacts ? { contacts } : {}) };
}

// The best earlier search for this kind of business and city (any designer's: only ids, findings and the
// business's own published contacts are kept), made ready to show at once.
export async function prepareMemory(a: { niche: string; city: string; offer: Offer; offerText: string }, deadline: number, want = 8): Promise<number> {
  const rows = (await db()`
    select leads, searched_at as created_at from search_memory where key = ${memoryKey(a.niche, a.city, a.offer)}
    union all
    select leads, created_at from (select leads, created_at from searches
    where offer = ${a.offer} and lower(regexp_replace(niche, '^(small|independent|local)\\s+', '')) = ${nicheKey(a.niche)}
      and lower(split_part(city, ',', 1)) = ${cityKey(a.city)} and created_at > now() - interval '14 days'
    order by (leads->0 ? 'contacts') desc, jsonb_array_length(leads) desc, created_at desc limit 12) s`.catch(() => [])) as { leads: StoredLead[]; created_at: string }[];
  const seen = new Set<string>();
  const candidates: StoredLead[] = [];
  for (const r of rows)
    for (const l of r.leads)
      if (!seen.has(l.placeId) && candidates.length < want * 5) {
        seen.add(l.placeId);
        candidates.push(l);
      }
  // a few at a time, best leads first, until enough are ready or time is up
  const out: StoredLead[] = [];
  for (let i = 0; i < candidates.length && out.length < want && Date.now() < deadline - 3000; i += 8) {
    const ready = await Promise.all(candidates.slice(i, i + 8).map((l) => hydrate(l, a.offer, deadline).catch(() => null)));
    out.push(...ready.filter((x): x is StoredLead => x !== null));
  }
  // the order a live search gives: businesses you can write to first, then the strongest story
  out.sort((x, y) => Number(hasDirect(withPhone(y.contacts as Contacts | undefined, null))) - Number(hasDirect(withPhone(x.contacts as Contacts | undefined, null))) || storyRank(x.reason.id) - storyRank(y.reason.id));
  out.splice(want);
  // what the designer is told is when the newest of those searches ran
  const newest = rows.map((r) => new Date(r.created_at).getTime()).filter(Number.isFinite).sort((x, y) => y - x)[0];
  await keepSearch({ ...a, leads: out, searchedAt: newest ? new Date(newest).toISOString() : undefined });
  return out.length;
}
