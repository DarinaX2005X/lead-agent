// What to call a business and who to greet, from its Google listing and its own home page. Pure.
// A listing called "Plumbers Near Me, Water Heater, and Plumbing Services of Phoenix" or "Plumber in
// Phoenix" names nobody: the name the business uses on its own site wins, and a lead with no real name
// anywhere is not shown at all. A page title stuffed with search words becomes the brand it starts with.
import { listingName, neutralName } from "@/lib/studio/names";

// "1234 W Main St, Phoenix, AZ 85008, USA" -> "Phoenix"
export function cityOf(address: string | null | undefined): string | null {
  const parts = (address ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const mid = parts.slice(1, -1).reverse();
  const city = mid.find((x) => /[A-Za-zА-Яа-я]{3,}/.test(x) && !/^[A-Z]{2}(\s+\d[\d-]*)?$/.test(x) && !/^\d/.test(x));
  return city ? city.replace(/\s+\d[\d-]*$/, "").trim() || null : null;
}

const attr = (html: string, re: RegExp) => {
  const m = html.match(re);
  return m ? decodeEntities(m[1]).replace(/\s+/g, " ").trim() : null;
};

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#8217;|&rsquo;/g, "’")
    .replace(/&#8211;|&ndash;/g, "–")
    .replace(/&#8212;|&mdash;/g, "—")
    .replace(/&nbsp;|&#160;/g, " ");
}

// The name a site gives itself: its og:site_name or application-name, else the head of its title.
export function siteBrand(html: string | null | undefined): string | null {
  if (!html) return null;
  const head = html.slice(0, 60_000);
  const named =
    attr(head, /<meta[^>]+property=["']og:site_name["'][^>]*content=["']([^"']{2,80})["']/i) ??
    attr(head, /<meta[^>]+content=["']([^"']{2,80})["'][^>]*property=["']og:site_name["']/i) ??
    attr(head, /<meta[^>]+name=["']application-name["'][^>]*content=["']([^"']{2,80})["']/i);
  if (named && !/^(home|homepage|welcome|index|untitled|wordpress|wix|squarespace)$/i.test(named)) return named;
  const title = attr(head, /<title[^>]*>([^<]{2,200})<\/title>/i);
  if (!title) return null;
  // "Page Pottery | Hand Thrown Dinnerware" -> "Page Pottery"; "Home - Acme Plumbing" -> "Acme Plumbing"
  const parts = title.split(/\s+[|–—-]\s+|\s*\|\s*/).map((x) => x.trim()).filter(Boolean);
  const pick = parts.find((p) => !/^(home|homepage|welcome|index)$/i.test(p)) ?? null;
  return pick && pick.length <= 40 ? pick : null;
}

// The name to show for a lead, or null when neither the listing nor the business's own site names it.
export function leadName(listing: string, primaryType: string | null | undefined, address: string | null | undefined, html?: string | null): string | null {
  const city = cityOf(address);
  const name = listingName(listing, primaryType, city, siteBrand(html));
  const neutral = neutralName(primaryType, city);
  if (!name.trim() || name === neutral || /^A local business in /.test(name)) return null;
  return name;
}

// The name for a proof page made from a bare address: the brand its title starts with.
export function titleName(title: string | null | undefined, host: string): string {
  if (!title) return host;
  const name = listingName(title.trim(), null, null, null);
  return name && name.length <= 40 ? name : host;
}

const NOT_NAMES = new Set(
  "Our The Your We Us Me My Owner Owners Founder Founders Team Family Plumbing Roofing Dental Services Service Company Contact About Home Call Today Licensed Insured Local Best".split(" "),
);

// The owner's first name when the business's own site says it plainly ("Owner: Mike Ramos", "Mike Ramos,
// owner", "Hi, I'm Dana, the owner"). Only a capitalised first and last name is taken, never a guess.
export function ownerFirstName(html: string | null | undefined): string | null {
  if (!html) return null;
  const text = decodeEntities(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").slice(0, 200_000);
  const N = "([A-Z][a-z]{2,14})(?:\\s[A-Z]\\.)?\\s([A-Z][a-z]{2,20}(?:-[A-Z][a-z]{2,20})?)";
  const patterns = [
    new RegExp(`\\b(?:Owner|Founder|Proprietor|Owner and Operator|Owner/Operator|Founder and Owner)\\s?[:,–—-]\\s?(?:Dr\\.\\s)?${N}\\b`),
    new RegExp(`\\b${N},?\\s(?:is\\s(?:the\\s)?)?(?:owner|founder|proprietor)\\b`),
    new RegExp(`\\b(?:I['’]m|I am|My name is)\\s([A-Z][a-z]{2,14})\\b[^.]{0,60}\\b(?:owner|founder)\\b`),
  ];
  for (const re of patterns) {
    const m = text.match(re);
    const first = m?.[1];
    if (first && !NOT_NAMES.has(first) && !(m?.[2] && NOT_NAMES.has(m[2]))) return first;
  }
  return null;
}
