// Their own website and their Google listing disagree: the site shows a phone number the listing does not
// have, or names a different town. A caller who dials the site's number may reach the wrong office, so the
// owner sees it as a finding in plain words. Pure: the site's text as captured, and the listing's facts.
import { placesIn } from "@/lib/studio/places";

const digits = (s: string) => s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;

function pretty(d: string): string {
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d;
}

export type Mismatch = { title: string; fact: string; meaning: string };

export function listingMismatch(siteText: string | null | undefined, listing: { phone: string | null; city: string | null } | null): Mismatch | null {
  if (!siteText || !listing?.phone) return null;
  const listed = digits(listing.phone);
  if (listed.length !== 10) return null;
  const onSite = [...new Set((siteText.match(PHONE) ?? []).map(digits).filter((d) => d.length === 10))];
  if (!onSite.length || onSite.includes(listed)) return null;
  const city = listing.city?.trim() || null;
  const theirPlaces = placesIn(siteText).filter((p) => !city || p.toLowerCase() !== city.toLowerCase());
  const where = theirPlaces[0] ? `a ${theirPlaces[0]} number, ${pretty(onSite[0])}` : `the number ${pretty(onSite[0])}`;
  return {
    title: "Their website and Google listing disagree",
    fact: `Their website shows ${where}, but their Google listing gives ${pretty(listed)}${city ? ` in ${city}` : ""}.`,
    meaning: "Callers may reach the wrong office, or wonder which number is right.",
  };
}
