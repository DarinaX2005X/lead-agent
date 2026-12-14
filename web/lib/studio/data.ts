// What the studio and the could-be route know about one business: the could-be page's data (live
// Google Places details, never stored) and the spec input (what exists, their own site text).
import "server-only";
import type { CouldBeData } from "@/components/ui/CouldBe";
import { tradeOf } from "@/components/ui/CouldBe";
import type { CouldBeSpecInput } from "@/lib/couldbe/spec";
import { hostOf } from "@/lib/pitch/readings";
import type { PlaceDetails } from "@/lib/pitch/place";
import type { PitchRow } from "@/lib/pitch/store";

export function businessName(p: PitchRow, place: PlaceDetails | null): string {
  return place?.name ?? p.site_title ?? (hostOf(p.site_url) || "Your business");
}

// The same data the proof page gives its could-be phone (app/p/[slug]/page.tsx).
export function couldBeDataFor(p: PitchRow, place: PlaceDetails | null, photo: string | null, preparedBy: string | null): CouldBeData {
  return {
    name: businessName(p, place),
    trade: tradeOf(place?.primaryType),
    tagline: p.makeover?.tagline ?? null,
    open: place?.open ?? null,
    rating: place?.rating ?? null,
    reviewCount: place?.reviewCount ?? null,
    phone: place?.phone ?? null,
    bookingUrl: p.booking_url,
    bookLabel: p.makeover?.cta ?? null,
    mapsUrl: place?.mapsUrl ?? null,
    address: place?.address ?? null,
    services: p.makeover?.services ?? [],
    reviews: place?.reviews ?? [],
    hours: place?.hours ?? [],
    photo: photo && place?.photoCredit ? { src: photo, credit: place.photoCredit } : null,
    preparedBy,
  };
}

export function specInputFor(p: PitchRow, place: PlaceDetails | null): CouldBeSpecInput {
  return {
    name: businessName(p, place),
    primaryType: place?.primaryType ?? null,
    trade: tradeOf(place?.primaryType),
    siteText: p.site_text,
    siteTitle: p.site_title,
    tagline: p.makeover?.tagline ?? null,
    services: p.makeover?.services ?? [],
    cta: p.makeover?.cta ?? null,
    has: {
      phone: Boolean(place?.phone),
      booking: Boolean(p.booking_url),
      maps: Boolean(place?.mapsUrl),
      address: Boolean(place?.address),
      rating: place?.rating != null,
      reviews: place?.reviews.length ?? 0,
      hours: Boolean(place?.hours.length),
      photo: Boolean(place?.photoName),
      open: Boolean(place?.open),
    },
  };
}

// The Google listing as the models see it while they work (in memory only, never stored).
export function listingFacts(place: PlaceDetails | null): string {
  if (!place) return "No Google listing details.";
  const city = place.address?.split(",").slice(-3, -2)[0]?.trim() ?? null;
  return [
    `Google type: ${place.primaryType ?? "unknown"}`,
    city ? `City: ${city}` : null,
    place.rating != null ? `Google rating: ${place.rating} from ${place.reviewCount ?? "some"} reviews` : "No Google rating",
    `Phone listed: ${place.phone ? "yes" : "no"}; hours listed: ${place.hours.length ? "yes" : "no"}; photo: ${place.photoName ? "yes" : "no"}`,
    place.reviews.length ? `What reviewers praise (for tone only, never quote or restate as a claim):\n${place.reviews.slice(0, 3).map((r) => `- ${r.text.slice(0, 200)}`).join("\n")}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}
