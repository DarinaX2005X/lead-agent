import "server-only";
import { createHash } from "node:crypto";
import type { Place } from "@/lib/places";
import { directory } from "./alternative-directory";

export const ALTERNATIVE_SOURCE = "Overture Maps Places (Nov 2026) · CDLA-Permissive-2.0";

// The directory holds candidates, never a lead list. The ordinary site checker must read each business
// through safe-fetch and find both a reason and a contact. Nothing in this module spends a lookup.
const states: Record<string, string> = { az: "arizona", tx: "texas", co: "colorado" };
const byId = new Map<string, Place>();
const byCity = new Map<string, Place[]>();

function indexDirectory() {
  if (byId.size) return;
  for (const row of directory.split("\n")) {
    const [city, region, primaryType, name, website] = row.split("|");
    const state = region.slice(3);
    // A colon keeps these IDs outside the Google ID grammar. Stable across sort/order changes.
    const placeId = "alt:" + createHash("sha256").update(row).digest("hex").slice(0, 20);
    const place: Place = {
      placeId, name, address: city + ", " + state + ", USA", website, primaryType,
      status: null, rating: null, reviewCount: null, mapsUrl: null, phone: null, full: true,
    };
    byId.set(placeId, place);
    const key = city.toLowerCase() + " " + state.toLowerCase();
    const group = byCity.get(key) ?? [];
    group.push(place);
    byCity.set(key, group);
  }
}

export function alternativePlace(placeId: string): Place | null {
  if (!placeId.startsWith("alt:")) return null;
  indexDirectory();
  const p = byId.get(placeId);
  return p ? { ...p } : null;
}

// Exact aliases only. Never silently drop a requested location or specialty just to fill a list.
const synonyms: Record<string, string> = {
  "plumbers|plumbing services|plumbing companies|plumbing contractors": "plumbing",
  "roofers|roofing companies|roofing contractors|roofing services": "roofing",
  "dentists|dentistry|dental offices|dental practices": "dental_clinic general_dentistry cosmetic_dentistry pediatric_dentistry",
  "cosmetic dentists": "cosmetic_dentistry",
  "pediatric dentists": "pediatric_dentistry",
  "hvac|hvac contractors|hvac companies|air conditioning|heating and cooling": "hvac_service",
  "electrical contractors|electrical services": "electrician",
  "car repair|auto repair|car repair shops|auto repair shops|mechanics|garages": "automotive_repair",
  "salons": "beauty_salon hair_salon nail_salon",
  "hairdressers": "hair_salon",
  "barber shops|barbershops": "barber",
  "yoga": "yoga_studio",
  "vets|veterinary clinics": "veterinarian",
  "landscapers|landscaping companies": "landscaping",
  "restaurants": "restaurant mexican_restaurant italian_restaurant sushi_restaurant pizza_restaurant",
  "pizzerias|pizza shops": "pizza_restaurant",
  "coffee shops|cafes": "coffee_shop cafe",
  "law firms|attorneys|lawyers": "attorney_or_law_firm",
  "accounting firms|cpas": "accountant",
  "chiropractors": "chiropractic",
  "photographers": "photography_service",
  "cleaners|cleaning companies": "cleaning_service",
  "physical therapists": "physical_therapy",
  "pet groomers": "pet_groomer",
  "marketing agencies": "marketing_agency",
  "software development companies": "software_development",
};

function singular(s: string): string {
  return s.replace(/ies$/, "y").replace(/([^s])s$/, "$1");
}

const aliases = new Map<string, string[]>();
for (const [keys, types] of Object.entries(synonyms)) {
  for (const key of keys.split("|")) aliases.set(singular(key), types.split(" "));
}

export async function searchAlternative(niche: string, city: string, timeoutMs: number): Promise<Place[]> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || city.length > 100 || niche.length > 100) return [];
  const where = city.toLowerCase().replace(/,/g, " ").trim().replace(/\s+/g, " ").replace(/ (?:usa|us|united states)$/, "");
  const kind = singular(niche.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim().replace(/\s+/g, " ").replace(/^local /, ""));
  const types = aliases.get(kind) ?? [kind.replace(/ /g, "_")];
  indexDirectory();
  for (const [key, group] of byCity) {
    const [town, state] = key.split(" ");
    if (where !== town && where !== key && where !== town + " " + states[state]) continue;
    const matches = group.filter((p) => p.primaryType && types.includes(p.primaryType));
    return matches.slice(0, 20).map((p) => ({ ...p }));
  }
  return [];
}
