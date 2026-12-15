// Google Places API (New) Text Search. Content is shown live with "Google Maps" attribution and not
// stored; only place ids are kept (allowed by the Places terms). Calls are capped per day in code.
import "server-only";
import { env } from "@/lib/env";
import { takeQuota } from "@/lib/db";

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

function toPlace(p: RawPlace): Place {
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
  };
}

export async function searchPlaces(
  query: string,
  senderId: string,
  opts: { pageToken?: string; timeoutMs?: number } = {},
): Promise<{ places: Place[]; nextPageToken: string | null }> {
  if (!env.googleMapsKey) throw new PlacesError("not_configured");
  // the product's owner testing it (OWNER_SENDER_IDS, the agents' pseudonymous ids) is not held to the
  // shared daily cap, only to a larger cap of their own
  const owner = (process.env.OWNER_SENDER_IDS ?? "").split(",").map((x) => x.trim()).includes(senderId);
  const [global, mine] = await Promise.all([
    owner ? Promise.resolve(true) : takeQuota("places:all", env.placesDailyCap),
    takeQuota(`places:${senderId}`, owner ? 150 : env.placesDailyCapPerSender),
  ]);
  if (!global || !mine) throw new PlacesError("quota");
  let res: Response;
  try {
    res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      signal: AbortSignal.timeout(opts.timeoutMs ?? 5000),
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": env.googleMapsKey,
        "x-goog-fieldmask": [...FIELDS, "nextPageToken"].join(","),
      },
      body: JSON.stringify({ textQuery: query, pageSize: 20, languageCode: "en", ...(opts.pageToken ? { pageToken: opts.pageToken } : {}) }),
    });
  } catch (e) {
    throw new PlacesError((e as Error).name === "TimeoutError" ? "timeout" : "upstream");
  }
  if (!res.ok) throw new PlacesError("upstream", `places ${res.status}`);
  const json = (await res.json()) as { places?: RawPlace[]; nextPageToken?: string };
  const places = (json.places ?? []).map(toPlace).filter((p) => p.status !== "CLOSED_PERMANENTLY");
  return { places, nextPageToken: json.nextPageToken ?? null };
}

// Place Details for one id, used when a stored search or pitch needs the live name and site.
export async function getPlace(placeId: string, timeoutMs = 4000): Promise<Place | null> {
  if (!env.googleMapsKey) throw new PlacesError("not_configured");
  const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "x-goog-api-key": env.googleMapsKey,
      "x-goog-fieldmask": FIELDS.map((f) => f.replace("places.", "")).join(","),
    },
  }).catch(() => null);
  if (!res || !res.ok) return null;
  return toPlace((await res.json()) as RawPlace);
}
