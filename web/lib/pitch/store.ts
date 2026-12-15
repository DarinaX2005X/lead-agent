// Pitch records, the proof page's events and the freelancer's signature, in Neon Postgres.
// Tables: lib/db/schema.sql. Places content is never written here.
import "server-only";
import { db } from "@/lib/db";
import type { CaptureResult, Offer, PitchStatus, Signal, SiteSignals } from "@/lib/contracts";
import type { Reading } from "@/lib/pitch/readings";
import type { Makeover } from "@/lib/pitch/content";
import { takesThePage, type HeldAnswer } from "@/lib/pitch/reply";

export type CaptureFacts = Omit<Extract<CaptureResult, { ok: true }>, "screenshot" | "html">;

export type PitchRow = {
  slug: string;
  sender_id: string;
  search_id: string | null;
  lead_n: number | null;
  place_id: string | null;
  site_url: string;
  site_title: string | null;
  offer: Offer;
  status: PitchStatus;
  step: number;
  kind: "site" | "no_site";
  capture: CaptureFacts | null;
  signals: SiteSignals | null;
  readings: Reading[] | null;
  lead: { reason: Signal | null; others: Signal[]; opener: string | null; niche: string | null } | null;
  headline: string | null;
  email: { subject: string; body: string } | null;
  makeover: Makeover | null;
  booking_url: string | null;
  site_text: string | null;
  inventory: unknown;
  display_name: string | null; // the name the business really goes by, when its listing name is stuffed
  couldbe: unknown;
  couldbe_source: "model" | "fallback" | null;
  couldbe_status: "building" | "ready";
  couldbe_started_at: string | null;
  error: string | null;
  response: "want" | "not_interested" | null;
  response_at: string | null;
  other_answers?: number; // answers from other browsers, kept apart from the page's answer
  response_from_sender: boolean;
  removed_at: string | null;
  showcase: boolean;
  removal_requested_at: string | null;
  sender_visitor: string | null;
  created_at: string;
  updated_at: string;
};

const sql = () => db();

export async function getPitch(slug: string): Promise<PitchRow | null> {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return null;
  const rows = (await sql()`select * from pitches where slug = ${slug}`) as PitchRow[];
  return rows[0] ?? null;
}

export async function recentPitchFor(senderId: string, placeId: string): Promise<PitchRow | null> {
  const rows = (await sql()`
    select * from pitches where sender_id = ${senderId} and place_id = ${placeId} and removed_at is null
      and created_at > now() - interval '24 hours' and status <> 'failed'
    order by created_at desc limit 1`) as PitchRow[];
  return rows[0] ?? null;
}

export async function recentPitchForUrl(senderId: string, siteUrl: string): Promise<PitchRow | null> {
  const rows = (await sql()`
    select * from pitches where sender_id = ${senderId} and place_id is null and site_url = ${siteUrl} and removed_at is null
      and created_at > now() - interval '24 hours' and status <> 'failed'
    order by created_at desc limit 1`) as PitchRow[];
  return rows[0] ?? null;
}

export async function insertPitch(p: {
  slug: string;
  senderId: string;
  searchId: string | null;
  leadN: number | null;
  placeId: string | null;
  siteUrl: string;
  offer: Offer;
  kind: "site" | "no_site";
  lead: PitchRow["lead"];
}): Promise<void> {
  await sql()`
    insert into pitches (slug, sender_id, search_id, lead_n, place_id, site_url, offer, status, kind, lead)
    values (${p.slug}, ${p.senderId}, ${p.searchId}, ${p.leadN}, ${p.placeId}, ${p.siteUrl}, ${p.offer}, 'capturing', ${p.kind}, ${JSON.stringify(p.lead)}::jsonb)`;
}

export async function setStep(slug: string, step: number): Promise<void> {
  await sql()`update pitches set step = ${step}, updated_at = now() where slug = ${slug} and status = 'capturing'`.catch(() => {});
}

// Saves the finished pitch once: only a pitch still in 'capturing' is completed (a second worker that
// finishes the same pitch later changes nothing). Returns whether this call completed it.
export async function completePitch(
  slug: string,
  r: {
    status: Exclude<PitchStatus, "capturing">;
    capture: CaptureFacts | null;
    signals: SiteSignals | null;
    readings: Reading[];
    headline: string | null;
    email: { subject: string; body: string } | null;
    makeover: Makeover | null;
    siteTitle: string | null;
    bookingUrl: string | null;
    siteText: string | null;
    error: string | null;
    shot: { width: number; height: number; bytes: Buffer } | null;
  },
): Promise<boolean> {
  const rows = (await sql()`
    update pitches set status = ${r.status}, step = 3, capture = ${r.capture ? JSON.stringify(r.capture) : null}::jsonb,
      signals = ${r.signals ? JSON.stringify(r.signals) : null}::jsonb, readings = ${JSON.stringify(r.readings)}::jsonb,
      headline = ${r.headline}, email = ${r.email ? JSON.stringify(r.email) : null}::jsonb,
      makeover = ${r.makeover ? JSON.stringify(r.makeover) : null}::jsonb, site_title = ${r.siteTitle},
      booking_url = ${r.bookingUrl}, site_text = ${r.siteText}, error = ${r.error}, updated_at = now()
    where slug = ${slug} and status = 'capturing'
    returning slug`) as { slug: string }[];
  if (!rows.length) return false;
  if (r.shot) {
    await sql()`
      insert into pitch_shots (slug, mime, width, height, bytes) values (${slug}, 'image/jpeg', ${r.shot.width}, ${r.shot.height}, ${r.shot.bytes})
      on conflict (slug) do nothing`;
  }
  return true;
}

// A pitch whose worker died (its request ended before the capture landed) is taken over by the next
// page poll: the claim moves updated_at, so only one poller wins it.
export async function claimStale(slug: string): Promise<PitchRow | null> {
  const rows = (await sql()`
    update pitches set updated_at = now(), step = 0
    where slug = ${slug} and status = 'capturing' and updated_at < now() - interval '35 seconds' and removed_at is null
    returning *`) as PitchRow[];
  return rows[0] ?? null;
}

export async function failStale(slug: string): Promise<void> {
  await sql()`
    update pitches set status = 'failed', error = 'capture_failed', readings = '[]'::jsonb, updated_at = now()
    where slug = ${slug} and status = 'capturing' and created_at < now() - interval '3 minutes'`.catch(() => {});
}

export async function getShot(slug: string): Promise<{ bytes: Buffer; mime: string } | null> {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return null;
  const rows = (await sql()`
    select s.bytes, s.mime from pitch_shots s join pitches p on p.slug = s.slug
    where s.slug = ${slug} and p.removed_at is null`) as { bytes: Buffer | Uint8Array | string; mime: string }[];
  if (!rows[0]) return null;
  const b = rows[0].bytes;
  // the HTTP driver returns bytea as "\x…" hex text
  const bytes = typeof b === "string" ? Buffer.from(b.replace(/^\\x/, ""), "hex") : Buffer.from(b);
  return { bytes, mime: rows[0].mime };
}

// ---------- the could-be design (lib/couldbe), made after the chat reply ----------

// Takes the design job for one pitch: only a pitch whose capture is finished and whose design is still
// building, and only when no worker holds it (a lease of 100 s, longer than one generation).
export async function claimDesign(slug: string): Promise<PitchRow | null> {
  const rows = (await sql()`
    update pitches set couldbe_started_at = now()
    where slug = ${slug} and status <> 'capturing' and couldbe_status = 'building' and removed_at is null
      and (couldbe_started_at is null or couldbe_started_at < now() - interval '290 seconds')
    returning *`) as PitchRow[];
  return rows[0] ?? null;
}

// The business's own site as the studio read it (lib/site/inventory.ts): its own public content.
export async function saveInventory(slug: string, inventory: unknown): Promise<void> {
  await sql()`update pitches set inventory = ${JSON.stringify(inventory)}::jsonb where slug = ${slug}`;
}

// Today's site at the tablet and desktop widths (the phone capture is in pitch_shots).
export async function saveViews(slug: string, views: Record<string, string | null | undefined>): Promise<void> {
  for (const [w, b64] of Object.entries(views)) {
    if (!b64 || !/^(768|1440)$/.test(w)) continue;
    await sql()`insert into site_views (slug, width, bytes) values (${slug}, ${Number(w)}, ${Buffer.from(b64, "base64")})
      on conflict (slug, width) do update set bytes = excluded.bytes`;
  }
}

export async function getView(slug: string, width: number): Promise<Buffer | null> {
  if (!/^[A-Za-z0-9_-]{10,40}$/.test(slug)) return null;
  const rows = (await sql()`select v.bytes from site_views v join pitches p on p.slug = v.slug where v.slug = ${slug} and v.width = ${width} and p.removed_at is null`) as { bytes: Buffer | Uint8Array | string }[];
  const b = rows[0]?.bytes;
  if (!b) return null;
  return typeof b === "string" ? Buffer.from(b.replace(/^\\x/, ""), "hex") : Buffer.from(b);
}

export async function viewWidths(slug: string): Promise<number[]> {
  const rows = (await sql()`select width from site_views where slug = ${slug}`.catch(() => [])) as { width: number }[];
  return rows.map((r) => r.width);
}

export async function saveDisplayName(slug: string, name: string | null): Promise<void> {
  await sql()`update pitches set display_name = ${name} where slug = ${slug}`;
}

// A design made again (a newer studio): the page goes back to building, its studio record starts over.
// A new design for a page: the published one stays stored (and its pictures with it) until the new one
// has been checked in the browser, so a run that cannot check its drafts gives the old page back.
export async function resetDesign(slug: string): Promise<void> {
  const prev = (await sql()`select state->'final'->>'n' as n from studio_runs where slug = ${slug}`) as { n: string | null }[];
  const prevFinal = prev[0]?.n != null ? Number(prev[0].n) : null;
  await sql()`update pitches set couldbe_status = 'building', couldbe_started_at = null, inventory = null where slug = ${slug}`;
  await sql()`delete from studio_runs where slug = ${slug}`;
  if (prevFinal != null) await sql()`insert into studio_runs (slug, state) values (${slug}, ${JSON.stringify({ steps: [], drafts: [], prevFinal })}::jsonb)`;
}

// A run that could not check any draft: a page that was published before shows that version again.
export async function keepPrevious(slug: string): Promise<boolean> {
  const rows = (await sql()`
    update pitches set couldbe_status = 'ready', couldbe_started_at = null
    where slug = ${slug} and couldbe_status = 'building' and couldbe is not null returning slug`) as unknown[];
  return rows.length > 0;
}

// The studio pauses between requests: it lets go of the lease so the next request can take it at once.
export async function releaseDesign(slug: string): Promise<void> {
  await sql()`update pitches set couldbe_started_at = null where slug = ${slug} and couldbe_status = 'building'`;
}

// A published page replaced by a better measured version of itself (the studio's repair of a live page).
export async function updateDesign(slug: string, spec: unknown): Promise<void> {
  await sql()`update pitches set couldbe = ${JSON.stringify(spec)}::jsonb, updated_at = now() where slug = ${slug} and couldbe_status = 'ready' and removed_at is null`;
}

export async function saveDesign(slug: string, spec: unknown, source: "model" | "fallback"): Promise<void> {
  await sql()`
    update pitches set couldbe = ${JSON.stringify(spec)}::jsonb, couldbe_source = ${source}, couldbe_status = 'ready', updated_at = now()
    where slug = ${slug} and couldbe_status = 'building'`;
}

// ---------- proof page events ----------

export async function recordOpen(slug: string, visitor: string, claimAsSender: boolean): Promise<void> {
  if (claimAsSender) await sql()`update pitches set sender_visitor = ${visitor} where slug = ${slug} and sender_visitor is null`;
  await sql()`insert into proof_events (slug, type, visitor) values (${slug}, 'open', ${visitor})`;
}

export async function recordTime(slug: string, visitor: string, ms: number): Promise<void> {
  await sql()`insert into proof_events (slug, type, value_ms, visitor) values (${slug}, 'time_on_page', ${Math.round(ms)}, ${visitor})`;
}

// One answer per page: a new tap replaces the previous one (the owner can change their mind).
// The owner's answer, with how to reach them and an optional comment. Every browser's own answer is kept
// in owner_answers (one each, updated only by that browser); the page's answer changes only as
// takesThePage allows, so a stranger cannot replace the owner's contact. The designer is told again only
// when an answer is new or really changed. Returns once it is stored, so the page can say so truthfully.
export async function setResponse(slug: string, type: "want" | "not_interested", visitor: string | null, contact: string | null = null, comment: string | null = null): Promise<boolean> {
  const who = visitor ?? "unknown";
  const before = (await sql()`select type, contact, comment from owner_answers where slug = ${slug} and visitor = ${who}`) as { type: string; contact: string | null; comment: string | null }[];
  const changed = !before.length || before[0].type !== type || before[0].contact !== contact || before[0].comment !== comment;
  await sql()`
    insert into owner_answers (slug, visitor, type, contact, comment) values (${slug}, ${who}, ${type}, ${contact}, ${comment})
    on conflict (slug, visitor) do update set type = excluded.type, contact = excluded.contact, comment = excluded.comment, at = now()`;
  const rows = (await sql()`select response, response_visitor, removed_at from pitches where slug = ${slug}`) as { response: "want" | "not_interested" | null; response_visitor: string | null; removed_at: string | null }[];
  const p = rows[0];
  if (!p || p.removed_at) return false;
  const held: HeldAnswer = p.response ? { type: p.response, visitor: p.response_visitor } : null;
  if (takesThePage(held, type, who)) {
    await sql()`
      update pitches set response = ${type}, response_at = now(), response_visitor = ${who},
        response_contact = ${contact}, response_comment = ${comment},
        response_told_at = case when ${changed} then null else response_told_at end,
        response_from_sender = coalesce(sender_visitor = ${visitor}, false), updated_at = now()
      where slug = ${slug} and removed_at is null`;
  } else if (changed) {
    // another browser's answer: kept apart, and the designer hears about it once
    await sql()`update pitches set response_told_at = null where slug = ${slug}`;
  }
  if (changed) await sql()`insert into proof_events (slug, type, visitor) values (${slug}, ${type}, ${visitor})`;
  return true;
}

// The other browsers' answers on one page (the page's own answer is on the pitch), newest first.
export async function otherAnswers(slug: string, limit = 10): Promise<{ type: string; contact: string | null; comment: string | null; at: string }[]> {
  return (await sql()`
    select a.type, a.contact, a.comment, a.at from owner_answers a join pitches p on p.slug = a.slug
    where a.slug = ${slug} and a.visitor is distinct from p.response_visitor
    order by a.at desc limit ${limit}`) as { type: string; contact: string | null; comment: string | null; at: string }[];
}

export async function removePitch(slug: string, visitor: string | null): Promise<"removed" | "requested"> {
  const rows = (await sql()`select showcase from pitches where slug = ${slug}`) as { showcase: boolean }[];
  if (rows[0]?.showcase) {
    await sql()`update pitches set removal_requested_at = coalesce(removal_requested_at, now()) where slug = ${slug}`;
    return "requested";
  }
  await sql()`
    update pitches set removed_at = now(), response_told_at = null, makeover = null, email = null,
      response_from_sender = coalesce(sender_visitor = ${visitor}, false), updated_at = now()
    where slug = ${slug} and removed_at is null and showcase = false`;
  await sql()`delete from pitch_shots where slug = ${slug}`;
  await purgeRemoved().catch(() => {});
  return "removed";
}

// Pages the owner removed more than seven days ago are deleted for good (events and screen go with them).
export async function purgeRemoved(): Promise<void> {
  await sql()`delete from pitches where removed_at < now() - interval '7 days' and showcase = false`;
}

// ---------- the freelancer's view ----------

export type StatusRow = {
  slug: string;
  place_id: string | null;
  site_url: string;
  site_title: string | null;
  status: PitchStatus;
  kind: "site" | "no_site";
  response: "want" | "not_interested" | null;
  response_contact: string | null; // the owner's email or phone, given with "I want this"
  response_comment: string | null; // their optional comment or reason
  response_at: string | null;
  other_answers?: number; // answers from other browsers, kept apart from the page's answer
  response_from_sender: boolean;
  removed_at: string | null;
  created_at: string;
  opens: number;
  own_opens: number;
  total_ms: number;
  last_open: string | null;
};

export async function statusRows(senderId: string, limit = 10): Promise<StatusRow[]> {
  await purgeRemoved().catch(() => {});
  return (await sql()`
    select p.slug, p.place_id, p.site_url, p.site_title, p.status, p.kind, p.response, p.response_contact, p.response_comment, p.response_at, p.response_from_sender, p.removed_at, p.created_at,
      count(e.*) filter (where e.type = 'open' and e.visitor is distinct from p.sender_visitor)::int as opens,
      count(e.*) filter (where e.type = 'open' and e.visitor = p.sender_visitor)::int as own_opens,
      coalesce(sum(e.value_ms) filter (where e.type = 'time_on_page' and e.visitor is distinct from p.sender_visitor), 0)::int as total_ms,
      max(e.at) filter (where e.type = 'open' and e.visitor is distinct from p.sender_visitor) as last_open,
      (select count(*) from owner_answers a where a.slug = p.slug and a.visitor is distinct from p.response_visitor)::int as other_answers
    from pitches p left join proof_events e on e.slug = p.slug
    where p.sender_id = ${senderId}
    group by p.slug
    order by p.created_at desc limit ${limit}`) as StatusRow[];
}

// Owner answers and removals the freelancer has not been told about yet; marks them told.
export async function takeUntold(senderId: string): Promise<StatusRow[]> {
  const rows = (await sql()`
    update pitches set response_told_at = now()
    where sender_id = ${senderId} and response_told_at is null and (response is not null or removed_at is not null)
    returning slug, place_id, site_url, site_title, status, kind, response, response_contact, response_comment, response_at, response_from_sender, removed_at, created_at,
      0 as opens, 0 as own_opens, 0 as total_ms, null as last_open`) as StatusRow[];
  return rows;
}

export async function getSigner(senderId: string): Promise<{ name: string | null; contact: string | null }> {
  const rows = (await sql()`select name, contact from senders where sender_id = ${senderId}`.catch(() => [])) as { name: string | null; contact: string | null }[];
  return rows[0] ?? { name: null, contact: null };
}

export async function setSigner(senderId: string, name: string | null, contact: string | null): Promise<void> {
  await sql()`
    insert into senders (sender_id, name, contact) values (${senderId}, ${name}, ${contact})
    on conflict (sender_id) do update set name = coalesce(excluded.name, senders.name), contact = coalesce(excluded.contact, senders.contact), updated_at = now()`;
}

// "Remind me in a month": the date is kept per page; a later ask moves it and the designer is told again.
export async function setReminder(slug: string, days = 30): Promise<string> {
  const rows = (await sql()`
    insert into owner_reminders (slug, due_at) values (${slug}, now() + make_interval(days => ${days}))
    on conflict (slug) do update set due_at = excluded.due_at, asked_at = now(), told_at = null
    returning due_at`) as { due_at: string }[];
  return new Date(rows[0].due_at).toISOString();
}

// Reminders whose date has come, for one designer's pages: taken once (marked told), for the agent's news.
export async function takeDueReminders(senderId: string): Promise<{ slug: string; askedAt: string; dueAt: string }[]> {
  const rows = (await sql()`
    update owner_reminders r set told_at = now()
    from pitches p
    where p.slug = r.slug and p.sender_id = ${senderId} and p.removed_at is null and r.told_at is null and r.due_at <= now()
    returning r.slug, r.asked_at, r.due_at`) as { slug: string; asked_at: string; due_at: string }[];
  return rows.map((r) => ({ slug: r.slug, askedAt: new Date(r.asked_at).toISOString(), dueAt: new Date(r.due_at).toISOString() }));
}
