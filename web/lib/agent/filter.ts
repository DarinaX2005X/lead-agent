// "Only the ones without a website": narrows the sender's latest search to leads whose own findings
// match, keeping their numbers so "pitch 7" still points at the same business. Names and details are
// read through the Places cache; openers come from the search or the same gift-first line.
import "server-only";
import type { Lead, SignalId } from "@/lib/contracts";
import type { StoredSearch } from "@/lib/leads/search";
import { writeOpeners } from "@/lib/leads/openers";
import { placeDetails } from "@/lib/pitch/place";
import type { Filter } from "@/lib/agent/conversation";

const MATCH: Record<Filter, SignalId[]> = {
  no_website: ["no_website"],
  no_online_booking: ["no_online_booking"],
  low_rating: ["low_rating"],
  not_mobile: ["no_viewport_meta"],
  old_site: ["stale_copyright", "flash_or_legacy"],
};

export const FILTER_WORDS: Record<Filter, string> = {
  no_website: "without a website",
  no_online_booking: "without online booking",
  low_rating: "with a low Google rating",
  not_mobile: "whose site is not built for phones",
  old_site: "with an outdated site",
};

export async function filteredLeads(s: StoredSearch, filter: Filter, count = 5): Promise<{ leads: Lead[]; total: number }> {
  const ids = MATCH[filter];
  const hits = s.leads.filter((l) => [l.reason, ...l.others].some((x) => ids.includes(x.id)));
  const picked = hits.slice(0, count);
  const places = await Promise.all(picked.map((l) => placeDetails(l.placeId, 2500).catch(() => null)));
  const leads: Lead[] = [];
  picked.forEach((l, i) => {
    const p = places[i];
    if (!p) return;
    // the matching finding leads, so the reason fits what was asked for
    const all = [l.reason, ...l.others];
    const reason = all.find((x) => ids.includes(x.id)) ?? l.reason;
    const lead: Lead = {
      ...l,
      reason,
      others: all.filter((x) => x !== reason).slice(0, 3),
      name: l.brand ?? p.name,
      address: p.address,
      phone: p.phone,
      website: p.website,
      rating: p.rating,
      reviewCount: p.reviewCount,
      mapsUrl: p.mapsUrl,
      primaryType: p.primaryType,
    };
    if (!lead.opener || reason !== l.reason) lead.opener = writeOpeners([{ ...lead, owner: l.owner }])[0];
    leads.push(lead);
  });
  return { leads, total: hits.length };
}
