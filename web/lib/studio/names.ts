// How a business is called, as a person would write it. Pure.
// A listing name stuffed with search words ("Plumbers Near Me, Water Heater, and Plumbing Services of
// Phoenix") is not how a business is called. Its shortest consistent form: the part before the first
// comma, dash or bar. When even that is a search phrase ("Plumbers Near Me"), there is no name to show,
// and the page goes by a plain label of what they do and where ("Plumber in Phoenix"), from their listing.

import { placesIn } from "./places";

// Words people type into a search box, never part of how a business is called
const SEARCH_WORDS = /\bnear\s*me\b|\bnearby\b|\b(best|cheap|cheapest|affordable|discount|#1|no\.?\s?1|number one|top[- ]rated|top \d+|24\/7|24 hours?|same[- ]day|open now)\b/i;
// Words that only say what the trade is; a name made of nothing else (plus places) names no one
const TRADE_WORDS = new Set(
  "a an and the of in for at by & co company services service pros pro experts expert specialists specialist local emergency residential commercial repair repairs installation install replacement contractor contractors near me".split(" "),
);

export function stuffedName(name: string): boolean {
  return name.length > 32 || /,|\s[-–—|]\s/.test(name) || SEARCH_WORDS.test(name);
}

export function shortName(name: string): string {
  const head = name.split(/\s*(?:,|\s[-–—|]\s|\|)\s*/)[0].trim();
  return head.length >= 3 ? head : name;
}

// A search phrase rather than a name: it carries search words, or is made only of words that say the
// trade (taken from the listing's type) and a place ("Plumbing Services of Phoenix"). A trade-only name
// with no place in it ("Roofing Pros") is left alone: businesses do call themselves that.
export function keywordName(name: string, primaryType?: string | null, places: string[] = []): boolean {
  if (SEARCH_WORDS.test(name)) return true;
  const trade = new Set((primaryType ?? "").toLowerCase().split("_").filter(Boolean).flatMap((w) => [w, w + "s", w.replace(/er$/, "ing"), w.replace(/ing$/, "er"), w.replace(/ing$/, "ers")]));
  const where: string[] = [...places, ...placesIn(name)].join(" ").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const words = name.toLowerCase().match(/[a-z0-9&#]+/g) ?? [];
  const placed = words.filter((w) => where.includes(w));
  return placed.length > 0 && words.every((w) => TRADE_WORDS.has(w) || trade.has(w) || where.includes(w));
}

// What they do and where, from the listing's type and town: "Roofing contractor in Mesa".
export function neutralName(primaryType: string | null | undefined, city: string | null | undefined): string | null {
  const what = (primaryType ?? "").replace(/_/g, " ").trim();
  if (!what || /^(point of interest|establishment|store|service)$/.test(what)) return city ? `A local business in ${city}` : null;
  const label = what.charAt(0).toUpperCase() + what.slice(1);
  return city ? `${label} in ${city}` : label;
}

// The name to show for a listing: the listing name when it is one, its head when it is stuffed, and the
// plain label when neither is a name. A name the model read from their signs comes first when it is one.
export function listingName(listing: string, primaryType: string | null | undefined, city: string | null | undefined, read?: string | null): string {
  const places = [city ?? ""];
  if (!stuffedName(listing) && !keywordName(listing, primaryType, places)) return listing;
  if (read && read.length >= 3 && read.length <= 32 && !stuffedName(read) && !keywordName(read, primaryType, places)) return read;
  const head = shortName(listing);
  if (head.length <= 32 && !stuffedName(head) && !keywordName(head, primaryType, places)) return head;
  return neutralName(primaryType, city) ?? head;
}
