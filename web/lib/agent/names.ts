// The name a designer reads for a pitch, the same in every message: the name the business goes by (the
// studio's display name, else the listing's name cleaned of search words, else the brand its own page
// title starts with). Places details come from the cache (lib/places-budget.ts), so this costs no call.
import "server-only";
import { placeDetails } from "@/lib/pitch/place";
import { hostOf } from "@/lib/pitch/readings";
import { leadName, titleName } from "@/lib/leads/brand";

export type Named = { place_id: string | null; site_url: string; site_title: string | null; display_name?: string | null };

export async function pitchName(p: Named): Promise<string> {
  if (p.display_name?.trim()) return p.display_name.trim();
  const place = p.place_id ? await placeDetails(p.place_id, 2500).catch(() => null) : null;
  if (place) return leadName(place.name, place.primaryType, place.address) ?? place.name;
  return titleName(p.site_title, hostOf(p.site_url) || "This business");
}

export const pitchNames = (rows: Named[]) => Promise.all(rows.map((r) => pitchName(r).catch(() => hostOf(r.site_url) || "A business")));
