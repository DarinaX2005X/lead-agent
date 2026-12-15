// Google Places API (New) Text Search, inside the free monthly usage (lib/places-budget.ts): results are
// cached by query and by place id, every call takes from the shared budget, and a search falls back from
// the full listing (Enterprise SKU) to the basic one (Pro SKU) when the day's full calls are spent.
// Pages show the data with "Google Maps" attribution.
import "server-only";
import { env } from "@/lib/env";
import { takeQuota } from "@/lib/db";
import { cached, cacheMany, DAY_MS, rememberMany, takeBudget } from "@/lib/places-budget";

export type Place = {
  placeId: string;
  name: string;
  address: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  mapsUrl: string | null;
  primaryType: string | null;
  status: string | null;
  full?: boolean; // website, phone and rating were asked for (false: a basic listing, those are unknown)
};

const FIELDS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.websiteUri",
  "places.rating",
  "places.userRatingCount",
  "places.nationalPhoneNumber",
  "places.businessStatus",
  "places.googleMapsUri",
  "places.primaryType",
];
// The Pro SKU: who and where, no website, phone or rating.
const PRO_FIELDS = ["places.id", "places.displayName", "places.formattedAddress", "places.businessStatus", "places.googleMapsUri", "places.primaryType"];

export class PlacesError extends Error {
  constructor(public code: "not_configured" | "quota" | "upstream" | "timeout", message?: string) {
    super(message ?? code);
  }
}

type RawPlace = {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
  nationalPhoneNumber?: string;
  businessStatus?: string;
  googleMapsUri?: string;
  primaryType?: string;
};

function toPlace(p: RawPlace, full = true): Place {
  return {
    placeId: p.id,
    name: p.displayName?.text ?? "Unnamed business",
    address: p.formattedAddress ?? null,
    phone: p.nationalPhoneNumber ?? null,
    website: p.websiteUri ?? null,
    rating: p.rating ?? null,
    reviewCount: p.userRatingCount ?? null,
    mapsUrl: p.googleMapsUri ?? null,
    primaryType: p.primaryType ?? null,
    status: p.businessStatus ?? null,
    full,
  };
}

// Search results are kept by query and page, each business by its id: a repeated search costs nothing.
const SEARCH_TTL_MS = 30 * DAY_MS;
export const PLACE_TTL_MS = 30 * DAY_MS;

type Found = { places: Place[]; nextPageToken: string | null };

// One page of a Text Search. The full listing (website, phone, rating) is the Enterprise SKU, whose free
// calls are few; when today's share of them is spent, the same search runs at the Pro SKU, which gives
// the names, addresses and kinds of business but no website, phone or rating (Place.full = false: the
// lead search then looks for each business's site by its name). Cached pages are used first, either kind.
export async function searchPlaces(
  query: string,
  senderId: string,
  opts: { pageToken?: string; page?: number; timeoutMs?: number; spendFull?: boolean } = {},
): Promise<Found & { tier: "full" | "basic"; fromCache: boolean }> {
  if (!env.googleMapsKey) throw new PlacesError("not_configured");
  const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 200);
  const page = opts.page ?? 1;
  const key = (tier: "e" | "p") => `ts:${tier}:${q}#${page}`;
  const full = await cached<Found>(key("e"), SEARCH_TTL_MS);
  if (full) return { ...full, tier: "full", fromCache: true };
  // a later page needs Google's token for this run; a cached first page has an old one, so it is asked fresh
  if (await takeQuota(`places:${senderId}`, env.placesDailyCapPerSender)) {
    // the few full calls go to the main query of a search; its extra phrasings take the basic listing
    if (opts.spendFull !== false && (await takeBudget("text_enterprise", senderId))) return { ...(await ask(query, FIELDS, opts, key("e"), true)), tier: "full", fromCache: false };
    const basic = await cached<Found>(key("p"), SEARCH_TTL_MS);
    if (basic) return { ...basic, tier: "basic", fromCache: true };
    if (await takeBudget("text_pro", senderId)) return { ...(await ask(query, PRO_FIELDS, opts, key("p"), false)), tier: "basic", fromCache: false };
  } else {
    const basic = await cached<Found>(key("p"), SEARCH_TTL_MS);
    if (basic) return { ...basic, tier: "basic", fromCache: true };
  }
  throw new PlacesError("quota");
}

async function ask(query: string, fields: string[], opts: { pageToken?: string; timeoutMs?: number }, cacheKey: string, full: boolean): Promise<Found> {
  let res: Response;
  try {
    res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 5000),
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": env.googleMapsKey!,
        "x-goog-fieldmask": [...fields, "nextPageToken"].join(","),
      },
      body: JSON.stringify({ textQuery: query, pageSize: 20, languageCode: "en", ...(opts.pageToken ? { pageToken: opts.pageToken } : {}) }),
      cache: "no-store",
    });
  } catch (e) {
    throw new PlacesError((e as Error).name === "TimeoutError" ? "timeout" : "upstream");
  }
  if (!res.ok) throw new PlacesError("upstream", `places ${res.status}`);
  const json = (await res.json()) as { places?: RawPlace[]; nextPageToken?: string };
  const places = (json.places ?? []).map((p) => toPlace(p, full)).filter((p) => p.status !== "CLOSED_PERMANENTLY");
  const found = { places, nextPageToken: json.nextPageToken ?? null };
  await rememberMany([[cacheKey, found], ...places.map((p): [string, unknown] => [`${full ? "p" : "pp"}:${p.placeId}`, p])]);
  return found;
}

// A business seen in a search, by id, without a call: the full listing if one was cached, else the basic one.
export async function knownPlace(placeId: string): Promise<Place | null> {
  const m = await cacheMany<Place>([`p:${placeId}`, `pp:${placeId}`], PLACE_TTL_MS);
  return m.get(`p:${placeId}`) ?? m.get(`pp:${placeId}`) ?? null;
}
