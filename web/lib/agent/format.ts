// How leads read in chat (Markdown) and as data for the agents' cards. Shared by the single-agent
// reply (/api/agent/message) and the scout agent's job route (/api/agent/scout).
import "server-only";
import { ALTERNATIVE_SOURCE } from "@/lib/leads/alternative";
import type { Lead } from "@/lib/contracts";
import type { SearchOutcome } from "@/lib/leads/search";
import { baseUrl } from "@/lib/pitch/run";
import { channelLabel, describe, hasDirect, withPhone, type Contacts } from "@/lib/leads/contacts";

// The lead's channels, best first: what its site published, then its listing's phone (read live).
export const channelsOfLead = (l: Pick<Lead, "contacts" | "phone">) => withPhone(l.contacts as Contacts | undefined, l.phone);

export const EXAMPLE = "I sell websites, find plumbers in Phoenix who need one";

export function host(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

// Words that came from someone else (a business name, a site's text, a niche or city a person typed) as
// plain text in Markdown: every formatting character escaped, line breaks flattened.
export const md = (s: string | null | undefined) => (s ?? "").replace(/[\r\n\u2028\u2029]+/g, " ").replace(/([\\`*_{}[\]()#+!<>|~])/g, "\\$1");

// evidence sentences may already end in a full stop; the list adds its own punctuation
export const bare = (s: string) => s.trim().replace(/[.;\s]+$/, "");
const lower1 = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function leadBlock(l: Lead): string {
  const facts = [l.rating !== null ? `${l.rating.toFixed(1)}★ (${l.reviewCount ?? 0})` : null, host(l.website) ?? "no website"].filter(Boolean);
  return [
    `**${l.n}. ${md(l.name)}**: ${md(facts.join(" · "))}`,
    `**Reach them:** ${describe(channelsOfLead(l))}`,
    `**Why:** ${md(bare(l.reason.evidence))}.${l.others.length ? ` Also: ${md(l.others.map((o) => lower1(bare(o.evidence))).join("; "))}.` : ""}`,
    `**After your proof page is ready:** "${md(l.opener)}"`,
  ].join("\n");
}

export const businessSource = (leads: Pick<Lead, "placeId">[]) =>
  leads.some(l => l.placeId.startsWith("alt:")) ? ALTERNATIVE_SOURCE : "Google Maps";

export function formatLeads(raw: SearchOutcome, isMore: boolean, pitchWord = "pitch"): string {
  const o = { ...raw, niche: md(raw.niche), city: md(raw.city), offerText: md(raw.offerText) };
  if (!o.leads.length) {
    if (o.directory) return "I checked " + o.totalFound + " websites for " + o.niche + " in " + o.city + " from " + ALTERNATIVE_SOURCE + ". None had both a clear issue I could verify and a public contact. Try another category or compare websites you already know.";
    return isMore
      ? `That was everything with a clear reason from this search. Try another city or a nearby niche, for example "${o.niche} in a neighbouring city".`
      : `I checked ${o.totalFound} businesses (${o.niche} in ${o.city}${(o.queries ?? 1) > 1 ? `, ${o.queries} Google Maps searches` : ""}) and found no business with both a verified reason to reach out and a public contact. Try another kind of business or a smaller town, where fewer businesses have invested in their site.`;
  }
  const head = isMore
    ? `**More ${o.niche} in ${o.city}** (${o.shownFrom}–${o.shownFrom + o.leads.length - 1} of ${o.totalQualified})`
    : `**${o.leads.length} ${o.niche} in ${o.city} that could use ${o.offerText}**\nI checked ${o.totalFound} businesses${(o.queries ?? 1) > 1 ? ` from ${o.queries} Google Maps searches` : ""} and their websites; ${o.totalQualified} show something you can honestly offer to fix and have a way to reach them${o.droppedNoContact ? ` (${o.droppedNoContact} more were left out because they publish no phone, email, form or social account)` : ""}. The ones you can write to come first:`;
  const tail = [
    `Say **"${pitchWord} #${o.leads[0].n}"** and I'll open their site on a phone in a real browser, measure it, and write the email with a proof page.`,
    hasMore(o) ? `Say **"more"** for the next ones.` : null,
    `_Business data: ${businessSource(o.leads)}._`,
  ].filter(Boolean);
  return [head, ...o.leads.map(leadBlock), tail.join(" ")].join("\n\n");
}

export const hasMore = (o: SearchOutcome) => o.totalQualified > o.shownFrom + o.leads.length - 1;

// A phone-sized picture of a website for cards: a public screenshot service behind our own address,
// so the provider can change without touching the agents. No website: a plain tile with the name.
export function siteImage(site: string | null, name: string, why?: "down"): string {
  const q = site ? `u=${encodeURIComponent(site)}` : `name=${encodeURIComponent(name.slice(0, 60))}${why ? `&why=${why}` : ""}`;
  return `${baseUrl()}/api/agent/lead-shot?${q}`;
}

// What a card needs about one lead. Names and details come live from Google and are never stored.
export type LeadOut = {
  n: number;
  placeId: string;
  name: string;
  website: string | null;
  host: string | null;
  phone: string | null;
  rating: number | null;
  reviews: number | null;
  mapsUrl: string | null;
  reasonId: string;
  reason: string;
  others: string[];
  opener: string;
  image: string;
  contact: string; // the best channel first, then the others ("Email: joe@acme.com · then Instagram DM: @acme")
  contactBest: string | null; // "Email: joe@acme.com", "Contact form", "Instagram DM: @acme", "Phone: …"
  contactDirect: boolean; // an email, form, social account or WhatsApp, not only a phone
};

export function leadOut(l: Lead): LeadOut {
  return {
    n: l.n,
    placeId: l.placeId,
    name: l.name,
    website: l.website,
    host: host(l.website),
    phone: l.phone,
    rating: l.rating,
    reviews: l.reviewCount,
    mapsUrl: l.mapsUrl,
    reasonId: l.reason.id,
    reason: bare(l.reason.evidence),
    others: l.others.map((o) => bare(o.evidence)),
    opener: l.opener,
    // a site that did not load would only give an empty or error screenshot: the name tile instead
    image: l.reason.id === "site_unreachable" ? siteImage(null, l.name, "down") : siteImage(l.website, l.name),
    contact: describe(channelsOfLead(l)).replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"),
    contactBest: channelsOfLead(l)[0] ? channelLabel(channelsOfLead(l)[0]) : null,
    contactDirect: hasDirect(channelsOfLead(l)),
  };
}
