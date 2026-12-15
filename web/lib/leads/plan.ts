// What to search for, read from however a person filled the form or wrote the request: several cities
// ("Astana, Almaty"), several kinds of business, "any, prefer tech, ai, modern startups" (the preferred
// kinds first, then a broader set), synonyms and translations. The model turns it into a plan of Google
// Maps queries in priority order; without the model, a plain split of the same text.
import "server-only";
import { chatJson } from "@/lib/llm";
import type { Offer } from "@/lib/contracts";

export type SearchPlan = {
  cities: string[]; // "Astana, Kazakhstan"
  kinds: { label: string; queries: string[] }[]; // in priority order; queries are Maps search phrases
  label: string; // what the person asked for, in a few words, for the reply ("tech companies and AI startups")
  broadened: boolean; // "any" was asked: the later kinds widen the search
};

const SYSTEM = `You turn a freelancer's request into a Google Maps search plan. The freelancer sells something to businesses (given as "sells"). They said which businesses and where, in their own words: maybe several cities, several kinds, "any", or "any, prefer X".
Return ONLY JSON: {"cities": [string], "kinds": [{"label": string, "queries": [string]}], "label": string, "broadened": boolean}
Rules:
- cities: every city or town mentioned, each with its country when you know it ("Almaty, Kazakhstan"). At most 4.
- kinds: in priority order. Preferred kinds first. If they said "any" or gave no kind, add after the preferred ones 3 or 4 kinds of business that commonly need what they sell and are plentiful on Maps (for websites: e.g. dental clinics, beauty salons, restaurants, law firms, real estate agencies, auto services). At most 6 kinds.
- queries: 2 or 3 short Maps search phrases per kind, plural, in English, that a person would type into Google Maps to find such businesses (e.g. for "tech companies": "IT companies", "software development companies", "tech startups"; for "AI": "artificial intelligence companies", "AI startups"). No city in the query.
- label: what they asked for in at most 6 words, plural, e.g. "tech companies and AI startups".
- broadened: true when you added kinds beyond what they named.`;

const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");

export function splitPlaces(text: string): string[] {
  return text
    .split(/\s*(?:,|;|\/|\band\b|\bor\b|&|\+)\s*/i)
    .map((x) => x.trim())
    .filter((x) => x.length >= 2)
    .slice(0, 4);
}

// Without the model: cities split on commas and "and"; kinds the same, with "any"/"prefer" words dropped.
export function fallbackPlan(niche: string, city: string): SearchPlan {
  const cities = splitPlaces(city);
  const named = splitPlaces(niche.replace(/\b(any|anything|whatever|prefer(?:ably|red)?|ideally|especially|e\.g\.)\b/gi, ","));
  const kinds = named.length ? named.map((n) => ({ label: n, queries: [n] })) : [{ label: "local businesses", queries: ["small businesses"] }];
  return { cities: cities.length ? cities : [city.trim()], kinds, label: named.join(" and ") || "local businesses", broadened: false };
}

export async function planSearch(a: { offer: Offer; offerText: string; niche: string; city: string }, timeoutMs = 4000): Promise<SearchPlan> {
  try {
    const raw = await chatJson<Record<string, unknown>>({
      system: SYSTEM,
      user: JSON.stringify({ sells: a.offerText || a.offer, businesses: a.niche.slice(0, 200), where: a.city.slice(0, 200) }),
      maxTokens: 500,
      timeoutMs,
    });
    const cities = (Array.isArray(raw.cities) ? raw.cities : []).map((c) => clean(c, 60)).filter(Boolean).slice(0, 4);
    const kinds = (Array.isArray(raw.kinds) ? raw.kinds : [])
      .map((k) => {
        const o = (k ?? {}) as Record<string, unknown>;
        const queries = (Array.isArray(o.queries) ? o.queries : []).map((q) => clean(q, 60).toLowerCase()).filter(Boolean).slice(0, 3);
        const label = clean(o.label, 50).toLowerCase();
        return { label: label || queries[0] || "", queries: queries.length ? queries : label ? [label] : [] };
      })
      .filter((k) => k.label && k.queries.length)
      .slice(0, 6);
    if (!cities.length || !kinds.length) throw new Error("empty plan");
    return { cities, kinds, label: clean(raw.label, 60).toLowerCase() || kinds.map((k) => k.label).slice(0, 2).join(" and "), broadened: raw.broadened === true };
  } catch {
    return fallbackPlan(a.niche, a.city);
  }
}

// One request in plain words is enough for a single query; anything with lists, "any" or preferences
// goes through the plan.
export function needsPlan(niche: string, city: string): boolean {
  // "Mesa, AZ" or "Austin, TX, USA" is one city with its state, not a list of cities
  const one = city.replace(/(,\s*([A-Z]{2}|USA|US|United States)\.?)+\s*$/, "");
  return /[,;/&+]|\b(and|or|any|anything|prefer|preferably|ideally|especially|startups?)\b/i.test(`${niche} ${one}`);
}
