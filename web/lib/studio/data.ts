// What the studio, the proof page and the could-be routes know about one business: its Google listing
// (live Places details, never stored), its own website as the studio read it (the inventory, stored on
// the pitch), and the slots a generated page is filled with (listing facts + their own content, with
// their images served through our photo route).
import "server-only";
import type { CouldBeData } from "@/components/ui/CouldBe";
import { tradeOf } from "@/components/ui/CouldBe";
import type { CouldBeSpecInput } from "@/lib/couldbe/spec";
import type { SlotData } from "@/lib/couldbe/html";
import { slotsOf } from "@/lib/couldbe/slots";
import { hostOf } from "@/lib/pitch/readings";
import { photoList, type PlaceDetails } from "@/lib/pitch/place";
import type { PitchRow } from "@/lib/pitch/store";
import { inventorySlots, parseInventory } from "@/lib/site/inventory";
import { keywordName, listingName } from "./names";

export function businessName(p: PitchRow, place: PlaceDetails | null): string {
  const inv = parseInventory(p.inventory);
  // a not-found or firewall page's title is never their name
  const title = p.site_title && !/page not found|not found|\b40[34]\b|access denied|just a moment|security (verification|check)/i.test(p.site_title) ? p.site_title.split(/\s[|\-–—:]\s/)[0]?.trim() : null;
  // a stored name that is a search phrase ("Plumbers Near Me") is not shown; nor a listing name that is
  const city = cityOf(place);
  const shown = p.display_name && !keywordName(p.display_name, place?.primaryType, [city ?? ""]) ? p.display_name : null;
  const listed = place ? listingName(place.name, place.primaryType, city) : null;
  return shown ?? listed ?? inv?.name ?? title ?? (hostOf(p.site_url) || "Your business");
}

export const imageRoute = (base: string, slug: string) => (id: string) => `${base}/p/${slug}/img/${id}`;

// The could-be data and every slot of a generated page, for one pitch.
export async function pageDataFor(p: PitchRow, place: PlaceDetails | null, preparedBy: string | null, base: string): Promise<CouldBeData> {
  const photos = await photoList(place, 4).catch(() => []);
  const data = couldBeDataFor(p, place, photos, preparedBy);
  const inv = parseInventory(p.inventory);
  const slots: SlotData = { ...slotsOf(data), ...inventorySlots(inv, imageRoute(base, p.slug)) };
  // a site that shows its own phone number and has no listing: the call link is theirs
  const tel = inv?.contact.tel[0];
  if (!slots.phone && tel && tel.replace(/\D/g, "").length >= 7) {
    slots.phone = tel;
    slots.tel = `tel:${tel.replace(/[^\d+]/g, "")}`;
  }
  return { ...data, slots };
}

export function couldBeDataFor(p: PitchRow, place: PlaceDetails | null, photos: { src: string; credit: string }[], preparedBy: string | null): CouldBeData {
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
    photo: photos[0] ?? null,
    photos,
    preparedBy,
  };
}

// The input of the safe page drawn by CouldBe's own renderer when no page could be built.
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

export function cityOf(place: PlaceDetails | null): string | null {
  return place?.address?.split(",").slice(-3, -2)[0]?.trim() ?? null;
}
