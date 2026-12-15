// Lead search: Places Text Search -> each business's own homepage fetched in parallel (failures confirmed,
// lib/leads/verify.ts) -> site signals -> ranked by fit for what the freelancer sells -> one decisive
// reason and an opener per lead. A single query runs in about 4-8 s; a planned search (several kinds and
// cities, lib/leads/plan.ts) widens query by query until it has a decent list or runs out of time.
import "server-only";
import { randomBytes } from "node:crypto";
import type { Lead, Offer, Signal } from "@/lib/contracts";
import { db } from "@/lib/db";
import { searchAlternative } from "./alternative";
import { budgetLeft } from "@/lib/places-budget";
import { PlacesError, searchPlaces, type Place } from "@/lib/places";
import { fetchPage } from "@/lib/safe-fetch";
import { scoreSite } from "@/lib/signals";
import { writeOpeners } from "@/lib/leads/openers";
import { directoryOf } from "@/lib/leads/directories";
import { checkSite, countryTld, findSite, knownBrands, placeWords, type LookupBudget } from "@/lib/leads/verify";
import { finishContacts, gatherContacts, hasDirect, withPhone, type Contacts } from "@/lib/leads/contacts";
import { after } from "next/server";
import type { SearchPlan } from "@/lib/leads/plan";
import { placeDetails } from "@/lib/pitch/place";
import { leadName, ownerFirstName } from "@/lib/leads/brand";
import { byStory } from "@/lib/leads/story";
import { keepSearch } from "@/lib/leads/memory";

// brand: the name the business goes by (lib/leads/brand.ts); owner: the owner's first name when its own site says it
export type StoredLead = Omit<Lead, "name" | "address" | "phone" | "website" | "rating" | "reviewCount" | "mapsUrl" | "primaryType"> & { brand?: string; owner?: string | null };

export type SearchOutcome = {
  searchId: string;
  offer: Offer;
  offerText: string;
  niche: string;
  city: string;
  leads: Lead[]; // only the ones shown now
  totalFound: number; // places returned by Google
  totalQualified: number; // places with a real reason
  droppedNoContact?: number; // qualified, but no way to reach them was published anywhere
  shownFrom: number; // 1-based number of the first lead shown
  directory?: boolean;
  queries?: number; // Maps queries run
  basicShare?: number; // share of the businesses read from basic listings (no website, phone or rating known)
};

const MIN_FIT = 0.3;
export const NOT_INSPECTED = /^could not (inspect|check)/i;

function siteKey(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function placeSignals(p: Place): Signal[] {
  const out: Signal[] = [];
  // a basic listing (the day's full Google calls are spent) does not say whether there is a website, a
  // rating or reviews: nothing is claimed from it, the business's site is looked up by its name instead
  if (p.full === false) return out;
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

// A lead must have something a designer can honestly offer. A small signal (no tap-to-call link, no meta
// description, a site builder) can come along as an extra, never as the reason on its own: a modern,
// good site is not pitched for one of those.
const SUBSTANTIVE: Record<Offer, Set<string> | null> = {
  website: new Set(["no_website", "site_unreachable", "no_viewport_meta", "stale_copyright", "no_https", "flash_or_legacy", "no_title"]),
  seo: new Set(["no_website", "site_unreachable", "no_title", "no_meta_description", "no_https", "no_viewport_meta", "few_reviews"]),
  booking: new Set(["no_online_booking", "no_website"]),
  reviews: new Set(["low_rating", "few_reviews"]),
  other: null,
};

export function rankSignals(signals: Signal[], offer: Offer): { fit: number; reason: Signal | null; others: Signal[] } {
  if (offer === "booking" && signals.some((s) => s.id === "has_online_booking")) return { fit: 0, reason: null, others: [] };
  // one story per lead (lib/leads/story.ts): what customers lose comes before what only dates a site
  const relevant = byStory(
    // "could not inspect" says something about our visit, not the site: never a reason to pitch
    signals.filter((s) => s.severity > 0 && !NOT_INSPECTED.test(s.evidence) && (offer === "other" ? true : s.offers.includes(offer))),
    (s) => s.severity,
  );
  const must = SUBSTANTIVE[offer];
  const reason = relevant.find((s) => !must || must.has(s.id)) ?? null;
  if (!reason) return { fit: 0, reason: null, others: [] };
  const others = relevant.filter((s) => s !== reason);
  const fit = Math.min(1, reason.severity + 0.05 * others.length);
  return { fit, reason, others: others.slice(0, 3) };
}

export function toLead(p: Place, s: StoredLead): Lead {
  return { ...s, name: p.name, address: p.address, phone: p.phone, website: p.website, rating: p.rating, reviewCount: p.reviewCount, mapsUrl: p.mapsUrl, primaryType: p.primaryType };
}

type Scored = { place: Place; fit: number; reason: Signal | null; others: Signal[]; contacts?: Contacts; name: string | null; owner: string | null };

// Checks businesses as their listings arrive: each one's own site is fetched (and a failure confirmed or
// set aside, lib/leads/verify.ts), scored, and ranked for what the freelancer sells.
function makeChecker(offer: Offer, msLeft: () => number, directOnly = false) {
  const seen = new Map<string, Place>(); // one business often has two listings with the same site
  const checks: Promise<Scored>[] = [];
  let browserChecks = directOnly ? 0 : 3; // real-browser checks of server errors per search
  // lookups for a business's real site per search: businesses looked up, and page fetches spent on it
  // (a planned search checks up to a few hundred businesses; most need no lookup at all)
  let lookups = directOnly ? 0 : 60;
  const budget: LookupBudget = { fetches: 300 };
  const add = (p: Place) => {
    const key = p.website ? siteKey(p.website) : `id:${p.placeId}`;
    const prev = seen.get(key);
    if (prev) {
      if ((p.reviewCount ?? 0) > (prev.reviewCount ?? 0)) seen.set(key, p);
      return;
    }
    seen.set(key, p);
    checks.push(
      (async () => {
        let signals = [...placeSignals(p)];
        let judged: { url: string; html: string | null } | null = null; // the site read for this business
        // no website on the listing (or only a directory page): look for one under the business's name
        // before calling it a business without a site
        if (!p.website || directoryOf(p.website)) {
          const own = lookups-- > 0 ? await findSite(p.name, countryTld(p.address), msLeft, budget, placeWords(p.address)) : null;
          if (own) {
            judged = { url: own.page.finalUrl || own.url, html: own.page.html };
            signals = signals.filter((s) => s.id !== "no_website");
            signals.push(...scoreSite({ url: own.url, finalUrl: own.page.finalUrl, html: own.page.html, fetchError: own.page.error, httpStatus: own.page.status }).signals);
          }
        }
        // a directory profile is not the business's own site: nothing on it is theirs to judge
        if (p.website && !directoryOf(p.website)) {
          // slow sites are left unjudged ("not inspected"), never a stall: the answer must land in time
          const page = await fetchPage(p.website, { timeoutMs: Math.max(1500, Math.min(3500, msLeft() - 4500)), maxBytes: 1_500_000 });
          const unconfirmed = directOnly && (!page.html || page.html.length < 500 || siteKey(page.finalUrl || p.website) !== siteKey(p.website));
          const failed = unconfirmed || Boolean(page.error) || (page.status ?? 200) >= 400 || !page.html;
          const useBrowser = failed && (page.status ?? 0) >= 500 && browserChecks > 0;
          if (useBrowser) browserChecks--;
          // past the lookup budget a failure is simply not checked further, so it says nothing
          const site = failed ? (lookups-- > 0 ? await checkSite(p.website, p.name, page, msLeft, useBrowser, budget, placeWords(p.address), countryTld(p.address)) : { url: p.website, page, movedFrom: null, html: null, status: page.status, error: page.error, unverified: true }) : null;
          if (!site?.unverified) {
            const url = site?.url ?? p.website;
            judged = { url: (site ? site.page.finalUrl : page.finalUrl) || url, html: site ? site.html : page.html };
            signals.push(...scoreSite({ url, finalUrl: site?.page.finalUrl ?? page.finalUrl, html: site ? site.html : page.html, fetchError: site ? site.error : page.error, httpStatus: site ? site.status : page.status }).signals);
          }
        }
        const ranked = rankSignals(signals, offer);
        // where the designer can reach a business worth pitching: what its own home page published; its
        // contact page is read after the list has gone out (finishContacts), so the answer stays quick
        const contacts = ranked.reason ? await gatherContacts(judged, p.website, directOnly ? Math.min(2000, msLeft() - 1800) : 0).catch(() => undefined) : undefined;
        // the name it goes by (a stuffed listing gives way to the name on its own site); none: not a lead
        const name = leadName(p.name, p.primaryType, p.address, judged?.html);
        return { place: seen.get(key) ?? p, ...ranked, contacts, name, owner: ranked.reason ? ownerFirstName(judged?.html) : null };
      })(),
    );
  };
  return { add, checks, seen };
}

const channelsOf = (x: Scored) => withPhone(x.contacts, x.place.phone);
const qualifiedOf = (scored: Scored[]) =>
  scored
    .filter((x) => x.reason && x.fit >= MIN_FIT)
    // a business that can be written to (email, form, social, WhatsApp) before one with only a phone;
    // then the most decisive reason; among equals, the more established business (more reviews)
    .sort((a, b) => Number(hasDirect(channelsOf(b))) - Number(hasDirect(channelsOf(a))) || b.fit - a.fit || (b.place.reviewCount ?? 0) - (a.place.reviewCount ?? 0));

// Runs Maps queries in priority order, each up to `pages` result pages, while time and the call budget
// last, and stops early once `target` businesses qualify. Then stores the search and writes openers.
async function runQueries(args: {
  senderId: string;
  sessionId?: string;
  offer: Offer;
  offerText: string;
  niche: string; // the label stored and shown ("tech companies and AI startups")
  city: string; // likewise ("Astana and Almaty")
  directory?: Place[];
  preview?: boolean; // local test only, never store contacts or schedule work
  queries: string[];
  pages: number;
  count: number;
  target: number;
  minQueries?: number; // run at least this many before stopping early (one per city)
  maxCalls: number;
  deadline: number;
  firstPagesTogether?: boolean; // ask every query's first page at once (a short answer window)
}): Promise<SearchOutcome> {
  const msLeft = () => args.deadline - Date.now();
  const t0 = Date.now();
  const marks: string[] = [];
  const mark = (what: string) => marks.push(`${what} ${Date.now() - t0}`);
  const checker = makeChecker(args.offer, msLeft, Boolean(args.directory));
  args.directory?.forEach(checker.add);
  let calls = 0;
  let firstError: unknown = null;
  let nextPageToken: string | null = null;
  type Found = Awaited<ReturnType<typeof searchPlaces>> | null;
  const ask = (qi: number, query: string, token: string | null, page = 1): Promise<Found> => {
    calls++;
    return searchPlaces(query, args.senderId, token ? { pageToken: token, page, spendFull: qi === 0, timeoutMs: Math.max(800, Math.min(2500, msLeft() - 5000)) } : { spendFull: qi === 0, timeoutMs: Math.max(1500, Math.min(5000, msLeft() - 4000)) }).catch((e) => {
      if (qi === 0 && !token) firstError = e;
      return null;
    });
  };
  // first pages asked together are checked as each arrives; a slow extra one is not waited for past the
  // time its sites still need to be checked in
  const late = () => msLeft() < 4_500;
  const firsts = args.firstPagesTogether
    ? args.queries.slice(0, args.maxCalls).map((q, qi) =>
        ask(qi, q, null).then((r) => {
          if (r && (qi === 0 || !late())) r.places.forEach(checker.add);
          return r;
        }),
      )
    : [];
  const atMost = (p: Promise<Found>) => Promise.race([p, new Promise<Found>((r) => setTimeout(() => r(null), Math.max(0, msLeft() - 4_500)))]);
  for (const [qi, query] of args.queries.entries()) {
    const prefetched = qi < firsts.length;
    if (!prefetched && (calls >= args.maxCalls || msLeft() < 6_500)) break;
    let token: string | null = null;
    for (let page = 1; page <= args.pages && (page === 1 && prefetched ? true : calls < args.maxCalls && msLeft() > (page > 1 ? 5_000 : 6_500)); page++) {
      if (page > 1 && !token) break;
      const r: Found = page === 1 && prefetched ? await (qi === 0 ? firsts[qi] : atMost(firsts[qi])) : await ask(qi, query, page > 1 ? token : null, page);
      if (!r) break;
      if (!(page === 1 && prefetched)) r.places.forEach(checker.add);
      token = r.nextPageToken;
    }
    if (qi === 0) nextPageToken = token;
    if (firstError) throw firstError;
    // stop widening once there is a decent list
    // (a single search reads all its queries: it does not wait for the sites between them)
    if (args.target < 999 && args.queries.length > 1 && qi + 1 >= (args.minQueries ?? 1) && qualifiedOf(await Promise.all(checker.checks)).length >= args.target) break;
  }
  // a listing with no website that is really an office of a large company is not a lead; the listings are
  // known now, so that model call runs while the sites are still being checked
  const noSite = [...checker.seen.values()].filter((p) => !p.website || directoryOf(p.website)).map((p) => p.name);
  const brandsCall = knownBrands(args.directory ? [] : noSite, Math.max(1500, Math.min(7000, msLeft() - 2000)));
  mark("listings");
  // a site still being checked when the answer is due is left out (not inspected), never waited for
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cutoff = new Promise<null>((r) => { timer = setTimeout(() => r(null), Math.max(0, msLeft() - 1500)); });
  const scored = (await Promise.all(checker.checks.map((c) => Promise.race([c, cutoff])))).filter((x): x is Scored => x !== null);
  clearTimeout(timer);
  mark("sites");
  const brands = await brandsCall;
  mark("brands");
  const worth = qualifiedOf(scored).filter((x) => !(x.reason?.id === "no_website" && brands.has(x.place.name)));
  // a listing that names nobody ("Plumber in Phoenix", "Plumbers Near Me …") and has no site naming it is
  // not a business a designer can write to by name
  const named = worth.filter((x) => x.name);
  // a business nobody can reach is not a lead: no phone on its listing and nothing on its own site
  const qualified = named.filter((x) => channelsOf(x).length > 0);

  const stored: StoredLead[] = qualified.map((x, i) => ({
    n: i + 1,
    placeId: x.place.placeId,
    reason: x.reason!,
    others: x.others,
    fit: Math.round(x.fit * 100) / 100,
    opener: "",
    brand: x.name!,
    owner: x.owner,
    ...(x.contacts ? { contacts: x.contacts } : {}),
  }));
  const shownCount = Math.min(args.count, stored.length);
  const shown = qualified.slice(0, shownCount).map((x, i) => toLead({ ...x.place, name: x.name! }, stored[i]));

  const openers = writeOpeners(shown);
  shown.forEach((l, i) => {
    l.opener = openers[i];
    stored[i].opener = openers[i];
  });

  mark("openers");
  console.log(`search timing (ms): ${marks.join(", ")}, ${checker.seen.size} businesses, ${calls} Maps pages, deadline left ${msLeft()}`);
  const searchId = randomBytes(8).toString("hex");
  if (!args.preview) {
    // "pitch 3" and "more" read this record, so a failed write is tried again
    for (let attempt = 0; attempt < 3; attempt++) {
      const ok = await db()`
        insert into searches (id, sender_id, session_id, offer, offer_text, niche, city, leads, shown, next_page_token)
        values (${searchId}, ${args.senderId}, ${args.sessionId ?? null}, ${args.offer}, ${args.offerText}, ${args.niche}, ${args.city},
                ${JSON.stringify(stored)}::jsonb, ${shownCount}, ${nextPageToken})
        on conflict (id) do nothing`.then(
        () => true,
        (e) => (console.error("search not stored", (e as Error).message), false),
      );
      if (ok) break;
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
    laterContacts(searchId, stored);
    // a search with a proper list is kept, so asking again (or a designer out of lookups) gets it at once
    if (!args.directory && stored.length >= 3) await keepSearch({ niche: args.niche, city: args.city, offer: args.offer, offerText: args.offerText, leads: stored });
  }

  return {
    searchId,
    offer: args.offer,
    offerText: args.offerText,
    niche: args.niche,
    city: args.city,
    leads: shown,
    totalFound: checker.seen.size,
    totalQualified: stored.length,
    droppedNoContact: named.length - qualified.length,
    shownFrom: 1,
    directory: Boolean(args.directory),
    queries: Math.min(args.queries.length, Math.max(1, calls)),
    basicShare: checker.seen.size ? [...checker.seen.values()].filter((p) => p.full === false).length / checker.seen.size : 0,
  };
}

// Contact pages left for later are read once the answer has gone out (4 at a time), and the stored search
// gets the channels they publish, so "pitch 3" and the proof page use them.
function laterContacts(searchId: string, stored: StoredLead[]): void {
  const todo = stored.filter((l) => (l.contacts as Contacts | undefined)?.later);
  if (!todo.length) return;
  const work = async () => {
    for (let i = 0; i < todo.length; i += 4)
      await Promise.all(todo.slice(i, i + 4).map(async (l) => (l.contacts = await finishContacts(l.contacts as Contacts, 4000))));
    // only the contacts change: the row is read again so a "more" in the meantime keeps its openers
    const rows = (await db()`select leads from searches where id = ${searchId}`.catch(() => [])) as { leads: StoredLead[] }[];
    if (!rows[0]) return;
    const done = new Map(todo.map((l) => [l.placeId, l.contacts]));
    const leads = rows[0].leads.map((l) => (done.has(l.placeId) ? { ...l, contacts: done.get(l.placeId) } : l));
    await db()`update searches set leads = ${JSON.stringify(leads)}::jsonb where id = ${searchId}`.catch((e) => console.error("later contacts not stored", (e as Error).message));
  };
  try {
    after(work);
  } catch {
    void work();
  }
}

type DirectoryQuery = {
  senderId: string; sessionId?: string; offer: Offer; offerText: string;
  niche: string; city: string; count: number; deadline: number;
};

// Open directory records supply only the candidates. Every search reads the actual sites again.
export async function runDirectorySearch(args: DirectoryQuery, preview = false): Promise<SearchOutcome | null> {
  if (args.offer === "reviews") return null;
  const directory = await searchAlternative(args.niche, args.city, 1000);
  if (!directory.length) return null;
  return runQueries({ ...args, directory, preview, queries: [], pages: 0, target: 0, maxCalls: 0 });
}

// One kind of business in one city. Google orders by prominence and its first 20 are the most established
// businesses, which rarely need help, so up to 3 pages are read, and alongside them "small …", which brings
// up the independent businesses whose sites most often need the work.
export async function runSearch(args: {
  senderId: string;
  sessionId?: string;
  offer: Offer;
  offerText: string;
  niche: string;
  city: string;
  count: number;
  deadline: number; // epoch ms by which we must have an answer
  maxCalls?: number; // Maps pages at most (a refresh of a kept search uses one)
  mainOnly?: boolean; // only the search as asked, without its "small …" phrasing
}): Promise<SearchOutcome> {
  const queries = [`${args.niche} in ${args.city}`];
  if (!args.mainOnly && /^[\x20-\x7e]+$/.test(args.niche) && !/^(small|independent|local)\b/i.test(args.niche)) queries.push(`small ${args.niche} in ${args.city}`);
  if (!args.mainOnly && args.offer !== "reviews") {
    const remaining = await budgetLeft().catch(() => null);
    if (remaining?.text_enterprise.today === 0) {
      const local = await runDirectorySearch(args);
      if (local) return local;
    }
  }
  try {
    return await runQueries({ ...args, queries, pages: args.maxCalls === 1 ? 1 : 3, target: 999, maxCalls: args.maxCalls ?? 4, firstPagesTogether: true });
  } catch (error) {
    if (error instanceof PlacesError && ["quota", "not_configured", "upstream"].includes(error.code)) {
      const local = await runDirectorySearch(args);
      if (local) return local;
    }
    throw error;
  }
}

const joinWords = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// A planned search (lib/leads/plan.ts): every kind in priority order, in every city, two pages per query,
// widening to the next query only while fewer than `target` businesses qualify.
export async function runPlannedSearch(args: {
  senderId: string;
  sessionId?: string;
  offer: Offer;
  offerText: string;
  plan: SearchPlan;
  count: number;
  target?: number;
  maxCalls?: number;
  deadline: number;
}): Promise<SearchOutcome> {
  const queries: string[] = [];
  for (const kind of args.plan.kinds) for (const q of kind.queries) for (const city of args.plan.cities) queries.push(`${q} in ${city}`);
  const cityNames = args.plan.cities.map((c) => c.replace(/,.*$/, "").trim());
  return runQueries({
    senderId: args.senderId,
    sessionId: args.sessionId,
    offer: args.offer,
    offerText: args.offerText,
    niche: args.plan.label,
    city: joinWords(cityNames),
    queries,
    pages: 2,
    count: args.count,
    target: args.target ?? 8,
    minQueries: args.plan.cities.length, // every city gets searched
    maxCalls: args.maxCalls ?? 8, // inside the free Google allowance
    deadline: args.deadline,
  });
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
  // details live from Google by id (a search may have run several queries in several cities)
  const details = await Promise.all(next.map((l) => placeDetails(l.placeId, 3000).catch(() => null)));
  const leads = next.flatMap((l, i) => {
    const d = details[i];
    return d ? [toLead({ placeId: d.placeId, name: l.brand ?? d.name, address: d.address, phone: d.phone, website: d.website, rating: d.rating, reviewCount: d.reviewCount, mapsUrl: d.mapsUrl, primaryType: d.primaryType, status: null }, l)] : [];
  });
  const openers = writeOpeners(leads);
  leads.forEach((l, i) => (l.opener = openers[i]));
  const updated = s.leads.map((l) => {
    const i = leads.findIndex((x) => x.placeId === l.placeId);
    return i >= 0 ? { ...l, opener: openers[i] } : l;
  });
  await db()`update searches set shown = ${s.shown + next.length}, leads = ${JSON.stringify(updated)}::jsonb where id = ${s.id}`.catch(() => {});
  return { searchId: s.id, offer: s.offer, offerText: s.offer_text, niche: s.niche, city: s.city, leads, totalFound: s.leads.length, totalQualified: s.leads.length, shownFrom: s.shown + 1 };
}
