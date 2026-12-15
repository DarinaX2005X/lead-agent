// The business's published contacts kept with its proof page (table pitch_contacts), so the designer's
// "where to send it", the outreach draft, the editor hand-off and the "I want this" notification all use
// the same channels. Taken from the lead search when the pitch came from a lead, otherwise read from the
// site itself. The listing's phone is never stored: it is added live from Google when shown.
import "server-only";
import { db } from "@/lib/db";
import { finishContacts, gatherContacts, withPhone, type Channel, type Contacts } from "@/lib/leads/contacts";
import { latestSearch } from "@/lib/leads/search";
import { placeDetails } from "@/lib/pitch/place";
import { fetchPage } from "@/lib/safe-fetch";

export async function pitchContacts(slug: string): Promise<Contacts | null> {
  const rows = (await db()`select contacts from pitch_contacts where slug = ${slug}`.catch(() => [])) as { contacts: Contacts }[];
  return rows[0]?.contacts ?? null;
}

async function store(slug: string, c: Contacts): Promise<void> {
  await db()`
    insert into pitch_contacts (slug, contacts) values (${slug}, ${JSON.stringify(c)}::jsonb)
    on conflict (slug) do update set contacts = excluded.contacts, updated_at = now()`.catch((e) => console.error("pitch contacts not stored", (e as Error).message));
}

// Called once when a proof page is made (in the background): the lead's contacts, or the site's.
export async function rememberContacts(p: { slug: string; sender_id: string; place_id: string | null; site_url: string }): Promise<void> {
  if (await pitchContacts(p.slug)) return;
  if (p.place_id) {
    const s = await latestSearch(p.sender_id).catch(() => null);
    const lead = s?.leads.find((l) => l.placeId === p.place_id);
    if (lead?.contacts) return store(p.slug, await finishContacts(lead.contacts as Contacts, 5000));
  }
  const site = p.site_url && /^https?:/.test(p.site_url) ? await fetchPage(p.site_url, { timeoutMs: 6000, maxBytes: 1_500_000 }).catch(() => null) : null;
  const listing = p.place_id ? (await placeDetails(p.place_id, 3000).catch(() => null))?.website ?? null : null;
  const c = await gatherContacts(site?.html ? { url: site.finalUrl || p.site_url, html: site.html } : null, listing, 5000);
  await store(p.slug, c);
}

// Every channel for a proof page, best first, with the listing's phone read live.
export async function channelsForPitch(p: { slug: string; place_id: string | null }): Promise<Channel[]> {
  const [c, place] = await Promise.all([pitchContacts(p.slug), p.place_id ? placeDetails(p.place_id, 2500).catch(() => null) : Promise.resolve(null)]);
  return withPhone(c, place?.phone ?? null);
}
