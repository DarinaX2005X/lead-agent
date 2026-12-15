// Live Google Places details for one business: what the could-be page shows (name, phone, rating,
// reviews, hours, a photo). Fetched at render or at pitch time and never written to the database,
// as the Places terms require; only the place id is stored. Every page shows "Google Maps" attribution.
import "server-only";
import { cache } from "react";
import { env } from "@/lib/env";
import { takeQuota } from "@/lib/db";

export type PlaceDetails = {
  placeId: string;
  name: string;
  address: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  mapsUrl: string | null;
  primaryType: string | null;
  open: { now: boolean; text: string } | null;
  hours: { day: string; time: string; today?: boolean }[];
  reviews: { author: string; when: string; rating: number; text: string }[];
  photoName: string | null;
  photoCredit: string | null;
  photos: { name: string; credit: string }[]; // up to four listing photos, the first is photoName
};

const FIELDS = [
  "id",
  "displayName",
  "formattedAddress",
  "nationalPhoneNumber",
  "websiteUri",
  "rating",
  "userRatingCount",
  "googleMapsUri",
  "primaryType",
  "businessStatus",
  "regularOpeningHours",
  "currentOpeningHours",
  "utcOffsetMinutes",
  "reviews",
  "photos",
].join(",");

const DETAILS_DAILY_CAP = Number(process.env.PLACES_DETAILS_DAILY_CAP ?? 2000);

type Raw = {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  primaryType?: string;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  currentOpeningHours?: { openNow?: boolean; nextOpenTime?: string; nextCloseTime?: string };
  utcOffsetMinutes?: number;
  reviews?: {
    rating?: number;
    text?: { text?: string };
    relativePublishTimeDescription?: string;
    authorAttribution?: { displayName?: string };
  }[];
  photos?: { name?: string; authorAttributions?: { displayName?: string }[] }[];
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// "7:00 AM" -> "7 am", "7:30 PM" -> "7:30 pm"
function clock(h: number, m: number): string {
  const ap = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m ? `${h12}:${String(m).padStart(2, "0")} ${ap}` : `${h12} ${ap}`;
}

function plainTimes(s: string): string {
  return s
    .replace(/[   ]/g, " ")
    .replace(/(\d{1,2}):(\d{2})\s*([AP])M/gi, (_, h, m, ap) => {
      const hh = Number(h) % 12 + (ap.toUpperCase() === "P" ? 12 : 0);
      return clock(hh, Number(m));
    })
    .replace(/\s*[–-]\s*/g, " to ")
    .trim();
}

// Monday-first descriptions -> grouped rows ("Monday to Friday", "7 am to 6 pm"), today marked.
export function groupHours(desc: string[] | undefined, todayIdx: number | null): PlaceDetails["hours"] {
  if (!desc || desc.length !== 7) return [];
  const days = desc.map((d) => {
    const i = d.indexOf(":");
    return { day: d.slice(0, i).trim(), time: plainTimes(d.slice(i + 1)) };
  });
  const rows: PlaceDetails["hours"] = [];
  let start = 0;
  for (let i = 1; i <= 7; i++) {
    if (i < 7 && days[i].time === days[start].time) continue;
    const label = i - 1 === start ? days[start].day : `${days[start].day} to ${days[i - 1].day}`;
    const today = todayIdx !== null && todayIdx >= start && todayIdx <= i - 1;
    rows.push({ day: label, time: days[start].time, ...(today ? { today: true } : {}) });
    start = i;
  }
  return rows;
}

function localParts(iso: string, offsetMin: number): { day: number; h: number; m: number } {
  const d = new Date(new Date(iso).getTime() + offsetMin * 60_000);
  return { day: d.getUTCDay(), h: d.getUTCHours(), m: d.getUTCMinutes() };
}

function openText(cur: Raw["currentOpeningHours"], offsetMin: number | undefined): PlaceDetails["open"] {
  if (!cur || typeof cur.openNow !== "boolean" || offsetMin === undefined) return null;
  const today = new Date(Date.now() + offsetMin * 60_000).getUTCDay();
  if (cur.openNow) {
    if (!cur.nextCloseTime) return { now: true, text: "Open now" };
    const c = localParts(cur.nextCloseTime, offsetMin);
    return { now: true, text: c.day === today ? `Open today until ${clock(c.h, c.m)}` : "Open now" };
  }
  if (!cur.nextOpenTime) return { now: false, text: "Closed now" };
  const o = localParts(cur.nextOpenTime, offsetMin);
  const when = o.day === today ? clock(o.h, o.m) : o.day === (today + 1) % 7 ? `tomorrow at ${clock(o.h, o.m)}` : `${DAYS[o.day]} at ${clock(o.h, o.m)}`;
  return { now: false, text: `Closed now, opens ${when}` };
}

async function fetchDetails(placeId: string | null, timeoutMs: number): Promise<PlaceDetails | null> {
  if (!placeId || !env.googleMapsKey || !/^[\w-]{10,300}$/.test(placeId)) return null;
  if (!(await takeQuota("places:details", DETAILS_DAILY_CAP))) return null;
  const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=en`, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { "x-goog-api-key": env.googleMapsKey, "x-goog-fieldmask": FIELDS },
    cache: "no-store",
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const p = (await res.json().catch(() => null)) as Raw | null;
  if (!p?.id) return null;
  const off = p.utcOffsetMinutes;
  const todayIdx = off === undefined ? null : (new Date(Date.now() + off * 60_000).getUTCDay() + 6) % 7;
  const photo = p.photos?.find((x) => x.name) ?? null;
  return {
    placeId: p.id,
    name: p.displayName?.text?.trim() || "This business",
    address: p.formattedAddress ?? null,
    phone: p.nationalPhoneNumber ?? null,
    website: p.websiteUri ?? null,
    rating: typeof p.rating === "number" ? p.rating : null,
    reviewCount: typeof p.userRatingCount === "number" ? p.userRatingCount : null,
    mapsUrl: p.googleMapsUri ?? null,
    primaryType: p.primaryType ?? null,
    open: openText(p.currentOpeningHours, off),
    hours: groupHours(p.regularOpeningHours?.weekdayDescriptions, todayIdx),
    reviews: (p.reviews ?? [])
      .filter((r) => r.text?.text && typeof r.rating === "number" && (r.rating ?? 0) >= 4)
      .slice(0, 5)
      .map((r) => ({
        author: r.authorAttribution?.displayName?.trim() || "A Google user",
        when: r.relativePublishTimeDescription ?? "",
        rating: r.rating!,
        text: r.text!.text!.length > 320 ? r.text!.text!.slice(0, 317).replace(/\s+\S*$/, "") + "…" : r.text!.text!,
      })),
    photoName: photo?.name ?? null,
    photoCredit: photo ? `Photo: ${photo.authorAttributions?.[0]?.displayName?.trim() || "a Google user"} on Google Maps` : null,
    photos: (p.photos ?? [])
      .filter((x) => x.name)
      .slice(0, 4)
      .map((x) => ({ name: x.name!, credit: `Photo: ${x.authorAttributions?.[0]?.displayName?.trim() || "a Google user"} on Google Maps` })),
  };
}

// One Places call per request, shared by the page, its metadata and the share image.
export const placeDetails = cache((placeId: string | null, timeoutMs = 3000) => fetchDetails(placeId, timeoutMs));

// The studio opens one pitch's page several times (a render per draft) and reads the same details for
// the design: one Places call per pitch for the run. Kept in this instance's memory only, for the length
// of a run (ten minutes), never written to the database.
const RUN_TTL_MS = 10 * 60_000;
const runCache = new Map<string, { at: number; value: Promise<PlaceDetails | null> }>();
export function placeDetailsForRun(placeId: string | null, timeoutMs = 3000): Promise<PlaceDetails | null> {
  if (!placeId) return Promise.resolve(null);
  const now = Date.now();
  for (const [k, v] of runCache) if (now - v.at > RUN_TTL_MS) runCache.delete(k);
  const hit = runCache.get(placeId);
  if (hit) return hit.value;
  const value = fetchDetails(placeId, timeoutMs);
  runCache.set(placeId, { at: now, value });
  // a failed lookup is not remembered, so the next render can try again
  value.then((v) => { if (!v) runCache.delete(placeId); }, () => runCache.delete(placeId));
  return value;
}

// A short-lived Google photo URL (no API key in it) for the could-be window.
export const photoUrl = cache(async (photoName: string | null): Promise<string | null> => {
  if (!photoName || !env.googleMapsKey || !/^places\/[\w-]+\/photos\/[\w-]+$/.test(photoName)) return null;
  const res = await fetch(`https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=800&skipHttpRedirect=true`, {
    signal: AbortSignal.timeout(2500),
    headers: { "x-goog-api-key": env.googleMapsKey },
    cache: "no-store",
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const j = (await res.json().catch(() => null)) as { photoUri?: string } | null;
  return j?.photoUri && j.photoUri.startsWith("https://") ? j.photoUri : null;
});

// Up to four listing photos with their credits, as short-lived URLs (fetched live, never stored).
export async function photoList(place: PlaceDetails | null, max = 4): Promise<{ src: string; credit: string }[]> {
  if (!place?.photos?.length) return [];
  const urls = await Promise.all(place.photos.slice(0, max).map((p) => photoUrl(p.name).catch(() => null)));
  return place.photos.slice(0, max).flatMap((p, i) => (urls[i] ? [{ src: urls[i]!, credit: p.credit }] : []));
}

// Text Search for one business by name near the city of the last search ("pitch Joe's Plumbing").
export async function findByName(name: string, city: string | null, senderId: string): Promise<{ placeId: string; name: string } | null> {
  if (!env.googleMapsKey) return null;
  const [all, mine] = await Promise.all([takeQuota("places:all", env.placesDailyCap), takeQuota(`places:${senderId}`, env.placesDailyCapPerSender)]);
  if (!all || !mine) return null;
  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    signal: AbortSignal.timeout(3000),
    headers: { "content-type": "application/json", "x-goog-api-key": env.googleMapsKey, "x-goog-fieldmask": "places.id,places.displayName" },
    body: JSON.stringify({ textQuery: city ? `${name} in ${city}` : name, pageSize: 3, languageCode: "en" }),
    cache: "no-store",
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const j = (await res.json().catch(() => null)) as { places?: { id: string; displayName?: { text?: string } }[] } | null;
  const p = j?.places?.[0];
  return p ? { placeId: p.id, name: p.displayName?.text ?? name } : null;
}
