// Where each of a designer's pitches stands: made, sent (the designer says so), opened by the owner,
// answered, wants it, won (the designer says so). Table pitch_pipeline holds what only the designer
// knows; opens and answers come from the proof page's own records.
import "server-only";
import { db } from "@/lib/db";
import type { StoredLead } from "@/lib/leads/search";

export type Stage = "not_sent" | "sent" | "opened" | "replied" | "wants_it" | "won" | "removed";

export type PipelineRow = {
  slug: string;
  place_id: string | null;
  site_url: string;
  site_title: string | null;
  display_name: string | null;
  kind: "site" | "no_site";
  status: string;
  couldbe_status: string | null;
  readings: { id: string; title: string; fact: string; meaning: string; weight: number }[] | null;
  response: "want" | "not_interested" | null;
  response_at: string | null;
  response_contact: string | null;
  removed_at: string | null;
  created_at: string;
  sent_at: string | null;
  sent_channel: string | null;
  won_at: string | null;
  opens: number;
  opens_today: number;
  last_open: string | null;
  search_id: string | null;
  lead_n: number | null;
};

export function stageOf(r: Pick<PipelineRow, "removed_at" | "won_at" | "response" | "opens" | "sent_at">): Stage {
  if (r.removed_at) return "removed";
  if (r.won_at) return "won";
  if (r.response === "want") return "wants_it";
  if (r.response) return "replied";
  if (r.opens > 0) return "opened";
  if (r.sent_at) return "sent";
  return "not_sent";
}

export const STAGE_LABEL: Record<Stage, string> = {
  not_sent: "Not sent yet",
  sent: "Sent",
  opened: "Opened",
  replied: "Replied",
  wants_it: "Wants it",
  won: "Won",
  removed: "Taken down",
};

export async function pipelineRows(senderId: string, limit = 30): Promise<PipelineRow[]> {
  return (await db()`
    select p.slug, p.place_id, p.site_url, p.site_title, p.display_name, p.kind, p.status, p.couldbe_status, p.readings, p.response, p.response_at,
      p.response_contact, p.removed_at, p.created_at, p.search_id, p.lead_n,
      s.sent_at, s.sent_channel, s.won_at,
      count(e.*) filter (where e.type = 'open' and e.visitor is distinct from p.sender_visitor)::int as opens,
      count(e.*) filter (where e.type = 'open' and e.visitor is distinct from p.sender_visitor and e.at > now() - interval '24 hours')::int as opens_today,
      max(e.at) filter (where e.type = 'open' and e.visitor is distinct from p.sender_visitor) as last_open
    from pitches p
    left join pitch_pipeline s on s.slug = p.slug
    left join proof_events e on e.slug = p.slug
    where p.sender_id = ${senderId}
    group by p.slug, s.slug
    order by p.created_at desc limit ${limit}`) as PipelineRow[];
}

export async function pipelineRow(senderId: string, slug: string): Promise<PipelineRow | null> {
  const rows = (await pipelineRows(senderId, 60)).filter((r) => r.slug === slug);
  return rows[0] ?? null;
}

// The designer's own word: "I sent it" (with the channel) and "won". Only for their own pages.
export async function markSent(senderId: string, slug: string, channel: string | null): Promise<boolean> {
  const rows = (await db()`
    insert into pitch_pipeline (slug, sent_at, sent_channel)
    select slug, now(), ${channel} from pitches where slug = ${slug} and sender_id = ${senderId}
    on conflict (slug) do update set sent_at = coalesce(pitch_pipeline.sent_at, now()), sent_channel = coalesce(excluded.sent_channel, pitch_pipeline.sent_channel), updated_at = now()
    returning slug`) as unknown[];
  return rows.length > 0;
}

export async function markWon(senderId: string, slug: string): Promise<boolean> {
  const rows = (await db()`
    insert into pitch_pipeline (slug, won_at)
    select slug, now() from pitches where slug = ${slug} and sender_id = ${senderId}
    on conflict (slug) do update set won_at = coalesce(pitch_pipeline.won_at, now()), updated_at = now()
    returning slug`) as unknown[];
  return rows.length > 0;
}

export async function latestSearchById(id: string): Promise<{ id: string; niche: string; city: string; leads: StoredLead[] } | null> {
  const rows = (await db()`select id, niche, city, leads from searches where id = ${id}`) as { id: string; niche: string; city: string; leads: StoredLead[] }[];
  return rows[0] ?? null;
}

export async function recentSearches(senderId: string, days = 30): Promise<{ id: string; niche: string; city: string; leads: StoredLead[]; created_at: string }[]> {
  return (await db()`
    select id, niche, city, leads, created_at from searches
    where sender_id = ${senderId} and created_at > now() - make_interval(days => ${days})
    order by created_at desc limit 40`) as { id: string; niche: string; city: string; leads: StoredLead[]; created_at: string }[];
}
