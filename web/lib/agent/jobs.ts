// The work each specialist agent is hired for, as plain functions with structured results:
//   scout   - local businesses by niche and city whose websites let them down (Google Maps + each site)
//   auditor - one website scored 0-100 with checkable evidence (fetched like a browser, read by lib/signals)
//   studio  - a proof page for one business: its site on a phone in a real Chrome (Luxor) next to a redesign
// The Agentverse agents call these through /api/agent/{scout,audit,studio}; the single-agent chat path
// (/api/agent/message) calls them directly. Every result carries Markdown for chat and data for cards.
import "server-only";
import { after } from "next/server";
import type { AgentReply, Offer } from "@/lib/contracts";
import { OFFERS } from "@/lib/contracts";
import { moreFromLatest, latestSearch, runPlannedSearch, runSearch, type SearchOutcome } from "@/lib/leads/search";
import { closestMemory, cityKey, findMemory, nicheKey, serveMemory, usable, whenSaid } from "@/lib/leads/memory";
import { planSearch, type SearchPlan } from "@/lib/leads/plan";
import { parseRequest, defaultOfferText } from "@/lib/leads/parse";
import { FILTER_WORDS, filteredLeads } from "@/lib/agent/filter";
import { FILTERS, type Filter } from "@/lib/agent/conversation";
import { fetchPage } from "@/lib/safe-fetch";
import { scoreSite } from "@/lib/signals";
import { PlacesError } from "@/lib/places";

// Google Maps lookups stay inside Google's free allowance (lib/places-budget.ts); past today's share, this.
export const QUOTA_TEXT =
  "I've used today's share of Google Maps lookups. Frontage stays inside Google's free allowance, so a new search opens again tomorrow. Searches you have already run still work, or say \"compare johnsonroofingaz.com azroofbusters.com\" for a live check of your own shortlist without Maps.";
import { baseUrl, pageUrl, runCapture, senderUrl, startPitch, startUrlPitch, type PitchTarget } from "@/lib/pitch/run";
import { runDesign } from "@/lib/pitch/design";
import { claimStale, failStale, getPitch, getSigner, type PitchRow } from "@/lib/pitch/store";
import { pitchReply } from "@/lib/pitch/chat";
import { studioProgress } from "@/lib/studio/store";
import { hostOf } from "@/lib/pitch/readings";
import { editNote, handoffLinks } from "@/lib/agent/handoff";
import { channelsForPitch, rememberContacts } from "@/lib/agent/pitch-contacts";
import { describe } from "@/lib/leads/contacts";
import { emailFor, esc, kitFor, kitInput, kitText } from "@/lib/agent/kit";
import { byStory } from "@/lib/leads/story";
import { db } from "@/lib/db";
import type { StoredLead } from "@/lib/leads/search";
import type { Signal } from "@/lib/contracts";
import { pitchName } from "@/lib/agent/names";
import { EXAMPLE, businessSource, bare, formatLeads, hasMore, leadBlock, leadOut, md, siteImage, type LeadOut } from "@/lib/agent/format";

// ---------- scout ----------

export type ScoutJob =
  | { op: "search"; offer: Offer; offerText: string; niche: string; city: string; count?: number; filter?: Filter | null; assumedOffer?: boolean }
  | { op: "more" }
  | { op: "filter"; filter: Filter }
  // free text from someone who hired the scout directly ("dentists in Austin with weak websites")
  | { op: "text"; text: string }
  // several kinds and/or cities, "any, prefer X": a plan of queries (lib/leads/plan.ts), made here when
  // only the raw words come in
  | { op: "plan"; offer: Offer; offerText: string; niche: string; city: string; plan?: SearchPlan | null; count?: number };

export type ScoutResult = {
  kind: AgentReply["kind"];
  text: string;
  leads: LeadOut[];
  niche: string | null;
  city: string | null;
  offerText: string | null;
  totalFound: number;
  totalQualified: number;
  shownFrom: number;
  hasMore: boolean;
  elapsedMs: number;
};

const none = (kind: AgentReply["kind"], text: string, started: number): ScoutResult => ({
  kind,
  text,
  leads: [],
  niche: null,
  city: null,
  offerText: null,
  totalFound: 0,
  totalQualified: 0,
  shownFrom: 0,
  hasMore: false,
  elapsedMs: Date.now() - started,
});

function fromOutcome(o: SearchOutcome, isMore: boolean, started: number, extra = ""): ScoutResult {
  return {
    kind: "leads",
    text: formatLeads(o, isMore) + extra,
    leads: o.leads.map(leadOut),
    niche: o.niche,
    city: o.city,
    offerText: o.offerText,
    totalFound: o.totalFound,
    totalQualified: o.totalQualified,
    shownFrom: o.shownFrom,
    hasMore: hasMore(o),
    elapsedMs: Date.now() - started,
  };
}

export function parseScoutJob(v: unknown): ScoutJob | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const str = (x: unknown, max: number) => (typeof x === "string" && x.trim() ? x.trim().slice(0, max) : null);
  const filter = (FILTERS as readonly string[]).includes(String(o.filter)) ? (o.filter as Filter) : null;
  if (o.op === "more") return { op: "more" };
  if (o.op === "filter") return filter ? { op: "filter", filter } : null;
  if (o.op === "text") {
    const text = str(o.text, 800);
    return text ? { op: "text", text } : null;
  }
  if (o.op === "plan") {
    const niche = str(o.niche, 200) ?? "";
    const city = str(o.city, 200);
    if (!city) return null;
    const offer = (OFFERS as readonly string[]).includes(String(o.offer)) ? (o.offer as Offer) : "website";
    return { op: "plan", offer, offerText: str(o.offerText, 30) ?? defaultOfferText(offer), niche, city, plan: parsePlan(o.plan), count: Math.min(10, Math.max(1, Number(o.count) || 6)) };
  }
  if (o.op === "search") {
    const niche = str(o.niche, 50);
    const city = str(o.city, 60);
    if (!niche || !city) return null;
    const offer = (OFFERS as readonly string[]).includes(String(o.offer)) ? (o.offer as Offer) : "website";
    const count = Math.min(10, Math.max(1, Number(o.count) || 5));
    return { op: "search", offer, offerText: str(o.offerText, 30) ?? defaultOfferText(offer), niche: niche.toLowerCase(), city, count, filter, assumedOffer: o.assumedOffer === true };
  }
  return null;
}

function parsePlan(v: unknown): SearchPlan | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const words = (x: unknown, n: number) => (Array.isArray(x) ? x.map((y) => String(y).trim().slice(0, 60)).filter(Boolean).slice(0, n) : []);
  const cities = words(o.cities, 4);
  const kinds = (Array.isArray(o.kinds) ? o.kinds : [])
    .map((k) => ({ label: String((k as Record<string, unknown>)?.label ?? "").slice(0, 50), queries: words((k as Record<string, unknown>)?.queries, 3) }))
    .filter((k) => k.label && k.queries.length)
    .slice(0, 6);
  return cities.length && kinds.length ? { cities, kinds, label: String(o.label ?? kinds[0].label).slice(0, 60), broadened: o.broadened === true } : null;
}

export async function scoutJob(senderId: string, job: ScoutJob, deadline: number, sessionId?: string): Promise<ScoutResult> {
  const started = Date.now();
  try {
    if (job.op === "plan") {
      const plan = job.plan ?? (await planSearch({ offer: job.offer, offerText: job.offerText, niche: job.niche, city: job.city }));
      const o = await runPlannedSearch({ senderId, sessionId, offer: job.offer, offerText: job.offerText, plan, count: job.count ?? 6, deadline });
      if (o.leads.length < 3) {
        const near = await fromClosest(senderId, sessionId, plan.kinds[0]?.label ?? job.niche, plan.cities[0] ?? job.city, job.offer, job.count ?? 6, started, o.leads.length);
        if (near) return near;
        if (!o.leads.length && (o.basicShare ?? 0) > 0.5)
          return none("leads", `Today's detailed Google lookups are used up (Frontage stays inside Google's free allowance), so I could only read the basic listings for ${md(o.niche)} in ${md(o.city)}. They don't say which businesses have a website, and none of the sites I could find by name shows something worth a pitch. Full searches open again tomorrow. Meanwhile, scoring a website and making its proof page need no lookup, so you can paste any address, like "redesign azroofbusters.com".`, started);
      }
      return fromOutcome(o, false, started);
    }
    if (job.op === "more") {
      const o = await moreFromLatest(senderId, 5, deadline);
      if (!o) return none("clarify", `I don't have a recent search for you yet. Tell me what you sell and where, like "${EXAMPLE}".`, started);
      return fromOutcome(o, true, started);
    }
    if (job.op === "filter") return filtered(senderId, job.filter, started);
    let search = job;
    if (job.op === "text") {
      const r = await parseRequest(job.text);
      if (r.intent !== "search") {
        const missing = r.intent === "clarify" ? r.missing : ["niche", "city"];
        return none(
          "clarify",
          missing.length === 2
            ? `Which kind of business, in which city? For example "plumbers in Phoenix" or "dentists in Austin, TX".`
            : missing.includes("city")
              ? `Which city should I look in?`
              : `Which kind of business should I look at?`,
          started,
        );
      }
      // the plain name of the offer reads right in "could use …"; free-text phrasings often do not
      // "with no website", "without online booking": the same narrowing as in a conversation
      const filter: Filter | null = /\b(no|without( a)?)\s+(web ?site|site)\b/i.test(job.text) ? "no_website" : /\b(no|without)\s+online\s+booking\b/i.test(job.text) ? "no_online_booking" : null;
      search = { op: "search", offer: r.offer, offerText: defaultOfferText(r.offer), niche: r.niche, city: r.city, count: r.count, filter };
    }
    const s = search as Extract<ScoutJob, { op: "search" }>;
    // asked before (a suggested prompt, or the same search within a few days): from memory, no lookup
    const kept = await findMemory(s.niche, s.city, s.offer).catch(() => null);
    let o: SearchOutcome;
    let note = "";
    if (kept && usable(kept) >= 3) {
      o = await serveMemory(senderId, sessionId, kept, s.count ?? 5);
      note = `I ran this search ${whenSaid(kept.searched_at)}, so these come straight from it, without a new Google Maps lookup.\n\n`;
    } else {
      try {
        o = await runSearch({ senderId, sessionId, offer: s.offer, offerText: s.offerText, niche: s.niche, city: s.city, count: s.count ?? 5, deadline });
      } catch (e) {
        if (!(e instanceof PlacesError && e.code === "quota")) throw e;
        const near = await fromClosest(senderId, sessionId, s.niche, s.city, s.offer, s.count ?? 5, started);
        if (near) return near;
        throw e;
      }
      // a thin list on a day with few lookups left: the closest earlier search may serve better
      if (!o.directory && o.leads.length < 3) {
        const near = await fromClosest(senderId, sessionId, s.niche, s.city, s.offer, s.count ?? 5, started, o.leads.length);
        if (near) return near;
      }
    }
    // read from basic listings (the day's full ones are spent): say what that means, and what still works
    if ((!o.leads.length || s.filter === "no_website") && (o.basicShare ?? 0) > 0.5)
      return none(
        "leads",
        `Today's detailed Google lookups are used up (Frontage stays inside Google's free allowance), so I could only read the basic listings for ${md(s.niche)} in ${md(s.city)}. They don't say which businesses have a website${o.leads.length ? "" : ", and none of the sites I could find by name shows something worth a pitch"}. Full searches open again tomorrow. Meanwhile, scoring a website and making its proof page need no lookup, so you can paste any address, like "redesign azroofbusters.com".`,
        started,
      );
    if (s.filter && o.leads.length) return filtered(senderId, s.filter, started, note);
    const assumed = s.assumedOffer && o.leads.length ? `\n\nI looked for ones that need a better website. If you sell something else, like SEO or online booking, tell me and I'll rank them for that.` : "";
    return { ...fromOutcome(o, false, started, assumed), text: note + formatLeads(o, false) + assumed };
  } catch (e) {
    if (e instanceof PlacesError && e.code === "quota") {
      const near = "niche" in job && "city" in job ? await fromClosest(senderId, sessionId, String(job.niche), String(job.city), "offer" in job ? job.offer : "website", 5, started).catch(() => null) : null;
      return near ?? none("error", QUOTA_TEXT, started);
    }
    if (e instanceof PlacesError && e.code === "timeout") return none("error", "Google Maps answered too slowly just now. Please send the same request again.", started);
    console.error("scout job failed", (e as Error)?.message);
    return none("error", "Something went wrong on my side while searching. Please send the request again in a moment.", started);
  }
}

// Today's lookups are spent (or the fresh list is thin): the closest search kept from earlier, said plainly,
// with what still works without a lookup. Null when nothing close is kept (or it is no better).
async function fromClosest(senderId: string, sessionId: string | undefined, niche: string, city: string, offer: Offer, count: number, started: number, have = 0): Promise<ScoutResult | null> {
  const m = await closestMemory(niche, city, offer).catch(() => null);
  if (!m || usable(m) <= have) return null;
  const o = await serveMemory(senderId, sessionId, m, count);
  if (o.leads.length <= have) return null;
  const same = nicheKey(m.niche) === nicheKey(niche) && cityKey(m.city) === cityKey(city);
  const head = have
    ? `A fresh search found only ${have} today (Frontage stays inside Google's free allowance, and today's detailed lookups are spent), so here is ${same ? "the same search" : "the closest one"} from ${whenSaid(m.searched_at)}: ${md(m.niche)} in ${md(m.city)}.`
    : `Today's Google Maps lookups are used up (Frontage stays inside Google's free allowance), so here is ${same ? "this search as I ran it" : "the closest search I ran"} ${whenSaid(m.searched_at)}: ${md(m.niche)} in ${md(m.city)}. New searches open again tomorrow.`;
  const tail = `\n\nScoring a website and making its proof page need no lookup, so you can still paste any address, like "redesign azroofbusters.com".`;
  return { ...fromOutcome(o, false, started), text: `${head}\n\n${formatLeads(o, false)}${tail}` };
}

// The leads of the latest search narrowed to one finding ("only the ones without a website").
async function filtered(senderId: string, filter: Filter, started: number, note = ""): Promise<ScoutResult> {
  const s = await latestSearch(senderId);
  if (!s) return none("clarify", `Which businesses and which city should I look at first? Then I can narrow them down to the ones ${FILTER_WORDS[filter]}.`, started);
  const { leads, total } = await filteredLeads(s, filter);
  const base = { niche: s.niche, city: s.city, offerText: s.offer_text, totalFound: s.leads.length, totalQualified: total, shownFrom: 1, hasMore: false };
  if (!leads.length)
    return { ...none("leads", `This search found no ${md(s.niche)} in ${md(s.city)} ${FILTER_WORDS[filter]}. A smaller town nearby or another kind of business may have some.`, started), ...base };
  const head = `**${md(s.niche.charAt(0).toUpperCase() + s.niche.slice(1))} in ${md(s.city)} ${FILTER_WORDS[filter]}** (${leads.length}${total > leads.length ? ` of ${total}` : ""}, with their numbers from the list)`;
  const text = [head, ...leads.map(leadBlock), `Say **"pitch #${leads[0].n}"** for a proof page and the email. _Business data: ${businessSource(leads)}._`].join("\n\n");
  return { kind: "leads", text: note + text, leads: leads.map(leadOut), ...base, elapsedMs: Date.now() - started };
}

// ---------- auditor ----------

export type Finding = { id: string; severity: number; evidence: string; for: Offer[] };
export type AuditResult = {
  kind: "audit" | "clarify" | "error";
  text: string;
  url: string | null;
  finalUrl: string | null;
  host: string | null;
  reachable: boolean;
  score: number | null; // 0-100, higher is healthier
  grade: string | null;
  findings: Finding[];
  strengths: string[]; // what the homepage already does right, said with the score so it is not only a list of faults
  facts: { https: boolean | null; copyrightYear: number | null; builtForPhones: boolean | null; booking: string | null; generator: string | null; loadMs: number | null };
  image: string | null;
  elapsedMs: number;
};

const GRADES: [number, string][] = [
  [85, "A"],
  [70, "B"],
  [55, "C"],
  [40, "D"],
  [0, "F"],
];

// Each finding takes a share of what is left, by how strongly it shows the site is losing customers.
export function scoreFrom(findings: { severity: number }[], reachable: boolean): number {
  if (!reachable) return 0;
  const s = findings.reduce((acc, f) => acc * (1 - 0.5 * Math.max(0, Math.min(1, f.severity))), 1);
  return Math.round(100 * s);
}

export function normalizeUrl(raw: string): URL | null {
  try {
    const u = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
    if (u.username || u.password || !/\.[a-z]{2,}$/i.test(u.hostname)) return null;
    u.hash = "";
    return u;
  } catch {
    return null;
  }
}

export async function auditSite(raw: string, timeoutMs = 6000): Promise<AuditResult> {
  const started = Date.now();
  const empty = { url: null, finalUrl: null, host: null, reachable: false, score: null, grade: null, findings: [], strengths: [], facts: { https: null, copyrightYear: null, builtForPhones: null, booking: null, generator: null, loadMs: null }, image: null };
  const u = normalizeUrl(raw);
  if (!u) return { kind: "clarify", text: `"${raw.slice(0, 80)}" doesn't look like a public website address. Send the full address, like https://example.com.`, ...empty, elapsedMs: Date.now() - started };
  // a site that answers slowly over http but not https still gets read
  let page = await fetchPage(u.href, { timeoutMs, maxBytes: 1_500_000 });
  if (timeoutMs >= 6000 && page.error && page.error !== "blocked" && u.protocol === "https:") {
    const plain = await fetchPage(u.href.replace(/^https:/, "http:"), { timeoutMs: 4000, maxBytes: 1_500_000 });
    if (!plain.error) page = plain;
  }
  if (page.error === "blocked")
    return { kind: "clarify", text: `I only open public websites, and ${u.hostname} isn't one I can open.`, ...empty, url: u.href, host: u.hostname, elapsedMs: Date.now() - started };
  const sig = scoreSite({ url: u.href, finalUrl: page.finalUrl, html: page.html, fetchError: page.error, httpStatus: page.status });
  const findings: Finding[] = sig.signals
    // booking is a sales opening for booking tools, not a fault of the site: it is said, not scored
    .filter((s) => s.severity > 0 && s.id !== "has_online_booking" && s.id !== "no_online_booking")
    .map((s) => ({ id: s.id, severity: Math.round(s.severity * 100) / 100, evidence: bare(s.evidence), for: s.offers }));
  const score = scoreFrom(findings, sig.reachable);
  const grade = GRADES.find(([min]) => score >= min)![1];
  const host = hostOf(page.finalUrl || u.href);
  const facts = { https: sig.https, copyrightYear: sig.copyrightYear, builtForPhones: sig.viewportMeta, booking: sig.bookingProvider, generator: sig.generator, loadMs: page.html ? page.ms : null };
  const year = new Date().getUTCFullYear();
  const strengths = sig.reachable
    ? ([
        sig.https ? "It loads over HTTPS, so browsers show it as secure" : null,
        sig.viewportMeta ? "It is set up to fit phone screens" : null,
        page.html && page.ms < 1000 ? "The server answers in under a second" : null,
        sig.copyrightYear && sig.copyrightYear >= year - 1 ? "The footer shows this year, so the site looks looked after" : null,
        sig.bookingProvider ? `Visitors can book online through ${md(sig.bookingProvider)}` : null,
      ].filter(Boolean) as string[])
    : [];
  const lines = [
    `**${host}: ${score}/100 (${grade})**`,
    !sig.reachable
      ? `The site did not load for me (${page.error === "timeout" ? "no answer within the time limit" : page.error === "dns_failed" ? "the address does not resolve" : page.status ? `HTTP ${page.status}` : "no answer"}). I couldn’t verify what visitors see. Try again before pitching a fix.`
      : findings.length
        ? `What a visitor's browser shows, worst first:\n${findings.map((f) => `- ${f.evidence}.`).join("\n")}`
        : `Why ${score}: I found no technical fault in the homepage HTML. This score covers technical checks only. It doesn’t judge how the page looks or how well it sells, which is what a redesign shows.`,
    strengths.length ? `What it already does well:\n${strengths.map((x) => `- ${x}.`).join("\n")}` : null,
    [
      facts.loadMs !== null ? `The server sent the page in ${facts.loadMs < 100 ? "under 0.1" : (facts.loadMs / 1000).toFixed(1)} s` : null,
      sig.generator ? `built with ${md(sig.generator)}` : null,
      sig.bookingProvider ? `online booking through ${sig.bookingProvider}` : sig.reachable && sig.signals.some((x) => x.id === "no_online_booking") ? "the homepage asks visitors to call to book" : null,
    ]
      .filter(Boolean)
      .join(", "),
  ].filter(Boolean);
  return { kind: "audit", text: lines.join("\n\n"), url: u.href, finalUrl: page.finalUrl, host, reachable: sig.reachable, score, grade, findings, strengths, facts, image: sig.reachable ? siteImage(page.finalUrl || u.href, host) : null, elapsedMs: Date.now() - started };
}

// ---------- studio ----------

export type StudioResult = {
  kind: AgentReply["kind"];
  text: string;
  slug: string | null;
  link: string | null; // the sender's own link (their visits are not counted)
  pageUrl: string | null; // the clean link that goes in the email
  name: string | null;
  host: string | null;
  status: "capturing" | "ready" | "failed" | null;
  design: "building" | "ready" | null;
  before: string | null; // today's site on a phone, as the Luxor Chrome captured it
  after: string | null; // the redesign's first screen, once the studio has published it
  readings: string[];
  email: { subject: string; body: string } | null;
  // private to the designer who made the pitch, once the redesign exists: the editor and the site download
  edit: string | null;
  download: string | null;
  // once the redesign is ready, for the pitch's own designer: where to send it and a first message for that channel
  contact: string | null;
  contactChannels: { kind: string; value: string; url: string | null }[]; // the same, as data (agents render it themselves)
  outreach: { channel: string; text: string } | null;
  kit?: string | null; // ready: the send kit as Markdown (lib/agent/kit.ts), already escaped
  // the redesign studio's finished steps so far, in its own words ({ stage: "concept", label: "Chose one of 3 directions: …" })
  steps: { stage: string; label: string }[];
  draft: string | null; // the latest rendered draft's phone screen while the studio works
  details: { read: string | null; purpose: string | null; concept: { idea: string; colours: string[]; display: string | null; body: string | null } | null; draft: number | null } | null;
  reused: boolean;
  elapsedMs: number;
};

function studioFields(p: PitchRow, name: string | null, requester: string): Omit<StudioResult, "kind" | "text" | "reused" | "elapsedMs" | "steps" | "draft" | "details"> {
  const base = baseUrl();
  const h = handoffLinks(p, requester);
  return {
    edit: h?.edit ?? null,
    download: h?.download ?? null,
    contact: null,
    contactChannels: [],
    outreach: null,
    slug: p.slug,
    link: senderUrl(p.slug),
    pageUrl: pageUrl(p.slug),
    name,
    host: hostOf(p.site_url) || null,
    status: p.status as StudioResult["status"],
    design: p.couldbe_status,
    before: p.kind === "site" && p.status === "ready" ? `${base}/p/${p.slug}/shot.jpg` : null,
    after: p.couldbe_status === "ready" ? `${base}/p/${p.slug}/could-be/shot.jpg` : null,
    readings: (p.readings ?? []).map((r) => [r.title, r.fact].filter(Boolean).join(": ")),
    email: p.email,
  };
}

const studioNone = (kind: AgentReply["kind"], text: string, started: number): StudioResult => ({
  kind,
  text,
  slug: null,
  link: null,
  pageUrl: null,
  name: null,
  host: null,
  status: null,
  design: null,
  before: null,
  after: null,
  readings: [],
  email: null,
  edit: null,
  download: null,
  contact: null,
  contactChannels: [],
  outreach: null,
  steps: [],
  draft: null,
  details: null,
  reused: false,
  elapsedMs: Date.now() - started,
});

// A domain parking page ("this domain is for sale") has no business behind it, so there is nothing to redesign.
const PARKED = /parked domain|domain is parked|domain parked|buy this domain|domain (?:is )?for sale|afternic|hugedomains|sedo\.com|dan\.com\/buy/;
async function parkedHost(raw: string): Promise<string | null> {
  const u = normalizeUrl(raw);
  if (!u) return null;
  let page = await fetchPage(u.href, { timeoutMs: 4000, maxBytes: 300_000 }).catch(() => null);
  if (!page?.html) return null;
  // parking services answer with an empty page that moves the browser on by script ("/lander"): follow it once
  const hop = page.html.length < 3000 ? page.html.match(/(?:window\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/) : null;
  if (hop) {
    if (/^\/lander\b/.test(hop[1])) return hostOf(page.finalUrl || u.href);
    const next = await fetchPage(new URL(hop[1], page.finalUrl || u.href).href, { timeoutMs: 4000, maxBytes: 300_000 }).catch(() => null);
    if (next?.html) page = next;
  }
  const text = (page.html ?? "").slice(0, 40_000).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").toLowerCase();
  return PARKED.test(text.slice(0, 3000)) ? hostOf(page.finalUrl || u.href) : null;
}

export async function studioStart(senderId: string, what: { url: string } | { target: PitchTarget }, deadline: number): Promise<StudioResult> {
  const started = Date.now();
  try {
    const parked = "url" in what ? await parkedHost(what.url) : null;
    if (parked) return studioNone("clarify", `${md(parked)} is a parked domain that is up for sale, so there is no business behind it to redesign. Send the website of a real business, like azroofbusters.com.`, started);
    const [o, me] = await Promise.all(["url" in what ? startUrlPitch(senderId, what.url, deadline) : startPitch(senderId, what.target, deadline), getSigner(senderId)]);
    if (o.kind === "bad_url") return studioNone("clarify", `"${"url" in what ? what.url : ""}" doesn't look like a public website address I can open. Paste the full address, like https://example.com.`, started);
    if (o.kind === "no_place") return studioNone("error", "Google Maps did not give me that business's details just now. Please say the same thing again in a moment.", started);
    if (o.kind === "bad_site") return studioNone("error", `The website on ${o.name}'s Google listing is not a public web address, so I won't open it. Pick another lead.`, started);
    // the business's published contacts go with the page (from the lead, or read from the site)
    if (!o.reused) after(() => rememberContacts(o.pitch).catch((e) => console.error("contacts failed", (e as Error).message)));
    // the name the business goes by, and the first email from the lead's one story (lib/agent/kit.ts)
    const input = await kitInput(o.pitch).catch(() => null);
    const name = input?.name ?? o.name;
    const mail = input ? emailFor(input, null) : null;
    return {
      kind: o.kind === "done" ? "pitch" : "pitch_pending",
      text: pitchReply({ ...o, name: esc(name) }, Boolean(me.name), mail ? { subject: mail.subject, body: mail.text } : null),
      ...studioFields(o.pitch, name, senderId),
      steps: [],
      draft: null,
      details: null,
      reused: o.reused,
      elapsedMs: Date.now() - started,
    };
  } catch (e) {
    console.error("studio start failed", (e as Error)?.message);
    return studioNone("error", "I couldn't start that proof page just now. Please send the same request again in a moment.", started);
  }
}

// The list's reason for a lead, checked against what the page leads with (the real browser's reading).
// When they differ, the stored lead takes the page's story and the designer gets one sentence about it.
const SAME_READING: Record<string, string[]> = { no_viewport_meta: ["desktop_only", "no_viewport_meta"], site_unreachable: ["broken_link", "server_error", "did_not_open", "site_unreachable"], no_click_to_call: ["phone_not_tappable", "no_click_to_call"] };
async function alignLead(p: PitchRow): Promise<string | null> {
  const reason = p.lead?.reason;
  const top = byStory(p.readings ?? [], (r) => r.weight)[0];
  if (!reason || !top || (SAME_READING[reason.id] ?? [reason.id]).includes(top.id)) return null;
  if (p.search_id) {
    const rows = (await db()`select leads from searches where id = ${p.search_id}`) as { leads: StoredLead[] }[];
    if (rows[0]) {
      const leads = rows[0].leads.map((l) => (l.placeId === p.place_id ? { ...l, reason: { id: top.id as Signal["id"], severity: top.weight, evidence: [top.title, top.fact].filter(Boolean).join(": "), offers: reason.offers } } : l));
      await db()`update searches set leads = ${JSON.stringify(leads)}::jsonb where id = ${p.search_id}`;
    }
  }
  return `The list said "${md(bare(reason.evidence))}", but in a real browser on a phone that didn't hold up, so the page and the messages lead with what the browser did find: ${md(top.title.charAt(0).toLowerCase() + top.title.slice(1))}.`;
}

// Where a proof page is now. Also keeps the work going: a capture or design whose worker died is
// taken over here, as the proof page's own poll does.
export async function studioStatus(senderId: string, slug: string): Promise<StudioResult> {
  const started = Date.now();
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.sender_id !== senderId) return studioNone("clarify", "I don't have that proof page for you.", started);
  if (p.removed_at) return { ...studioNone("status", "The business owner removed this proof page, so it is taken down.", started), slug };
  if (p.status === "capturing") {
    if (Date.now() - new Date(p.created_at).getTime() > 3 * 60_000) await failStale(slug);
    else {
      const claimed = await claimStale(slug).catch(() => null);
      if (claimed) after(() => runCapture(slug, null).catch((e) => console.error("pitch resume failed", slug, (e as Error).message)));
    }
  } else if (p.couldbe_status === "building" && Date.now() - new Date(p.updated_at).getTime() > 8_000) {
    after(() => runDesign(slug).catch((e) => console.error("design resume failed", slug, (e as Error).message)));
  }
  const now = (await getPitch(slug).catch(() => null)) ?? p;
  const name = await pitchName(now);
  const f = studioFields(now, name, senderId);
  const prog = await studioProgress(slug).catch(() => null);
  const steps = (prog?.view.steps ?? []).filter((x) => x.state === "done").map((x) => ({ stage: x.key.replace(/^\d+-/, ""), label: x.label }));
  const draft = prog?.draftUrl ? `${baseUrl()}${prog.draftUrl}` : null;
  const details = prog?.details ?? null;
  // ready: the send kit, a message for every channel the business published, best first (the designer sends it)
  let kit: string | null = null;
  if (now.couldbe_status === "ready" && f.pageUrl) {
    const k = await kitFor(now).catch(() => null);
    const channels = await channelsForPitch(now).catch(() => []);
    if (channels.length) {
      f.contact = describe(channels);
      f.contactChannels = channels;
    }
    if (k) kit = kitText(k);
  }
  // one story: when a real browser did not confirm what the list said, the designer is told, and the
  // stored lead now says what the page says
  const turned = now.couldbe_status === "ready" ? await alignLead(now).catch(() => null) : null;
  const text =
    now.couldbe_status === "ready"
      ? `${turned ? `${turned}\n\n` : ""}**The redesign for ${esc(name)} is ready.** The proof page now shows the site today next to the rebuilt version: [open it](${f.link}).${kit ? `\n\n${kit}` : ""}${f.edit && f.pageUrl ? `\n\n${editNote(f.edit, f.pageUrl)}` : ""}`
      : now.status === "capturing"
        ? `I'm still opening ${f.host ?? "the site"} in the browser. The page fills in by itself: [open it](${f.link}).`
        : `The proof page is live and the redesign is still being built: [open it](${f.link}).`;
  return { kind: "status", text, ...f, kit, steps, draft, details, reused: false, elapsedMs: Date.now() - started };
}
