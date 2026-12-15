// What happened on designers' proof pages since Frontage last told them: an owner's answer ("I want
// this" / "Not interested", with the contact and comment the owner left) and the first time an owner
// opened a page. Frontage polls this and pushes each event to the designer in ASI:One on its own.
// Answers are taken once (marked told, so the next chat reply does not repeat them); opens are sent
// with their counts and Frontage remembers which pages it already announced.
import "server-only";
import { placeDetails } from "@/lib/pitch/place";
import { hostOf } from "@/lib/pitch/readings";
import { pageUrl, senderUrl } from "@/lib/pitch/run";
import { getPitch, statusRows, takeUntold, type StatusRow } from "@/lib/pitch/store";
import { handoffLinks } from "@/lib/agent/handoff";
import { channelsForPitch } from "@/lib/agent/pitch-contacts";
import { describe } from "@/lib/leads/contacts";

export type NewsEvent =
  | { senderId: string; kind: "answer"; slug: string; name: string; response: "want" | "not_interested"; fromSender: boolean; contact: string | null; comment: string | null; others: number; link: string; pageUrl: string; edit: string | null; download: string | null; reach: string | null; reachChannels: { kind: string; value: string; url: string | null }[] }
  | { senderId: string; kind: "removed"; slug: string; name: string }
  | { senderId: string; kind: "opened"; slug: string; name: string; opens: number; seconds: number; lastOpen: string | null; link: string };

async function nameOf(r: { place_id: string | null; site_url: string; site_title: string | null }): Promise<string> {
  const p = r.place_id ? await placeDetails(r.place_id, 2500).catch(() => null) : null;
  return p?.name ?? (r.site_title?.split(/\s[|\-–—:]\s/)[0]?.trim() || hostOf(r.site_url) || "A business");
}

export async function newsFor(senderIds: string[]): Promise<NewsEvent[]> {
  const out: NewsEvent[] = [];
  await Promise.all(
    senderIds.map(async (senderId) => {
      const [told, rows] = await Promise.all([takeUntold(senderId).catch(() => [] as StatusRow[]), statusRows(senderId, 10).catch(() => [] as StatusRow[])]);
      for (const r of told) {
        const name = await nameOf(r);
        if (r.removed_at) {
          out.push({ senderId, kind: "removed", slug: r.slug, name });
          continue;
        }
        // an owner who wants the site: the designer's editor and the site download for the hand-over
        const full = r.response === "want" ? await getPitch(r.slug).catch(() => null) : null;
        const h = full ? handoffLinks(full, senderId) : null;
        // the business's own published channels, next to the contact the owner left
        const channels = full ? await channelsForPitch(full).catch(() => []) : [];
        out.push({
          senderId,
          kind: "answer",
          slug: r.slug,
          name,
          response: r.response === "want" ? "want" : "not_interested",
          fromSender: r.response_from_sender,
          // private to the designer: never shown anywhere public
          contact: r.response_contact?.trim().slice(0, 300) || null,
          comment: r.response_comment?.trim().slice(0, 600) || null,
          // other visitors' answers are only counted here, never shown
          others: Number((r as { other_answers?: number }).other_answers ?? 0),
          link: senderUrl(r.slug),
          pageUrl: pageUrl(r.slug),
          edit: h?.edit ?? null,
          download: h?.download ?? null,
          reach: channels.length ? describe(channels) : null,
          reachChannels: channels,
        });
      }
      for (const r of rows) {
        // only a fresh open is news; pages opened long ago were seen in "how are my pitches?"
        if (!r.opens || r.removed_at || !r.last_open || Date.now() - new Date(r.last_open).getTime() > 2 * 3600_000) continue;
        out.push({ senderId, kind: "opened", slug: r.slug, name: await nameOf(r), opens: r.opens, seconds: Math.round(r.total_ms / 1000), lastOpen: r.last_open, link: senderUrl(r.slug) });
      }
    }),
  );
  return out;
}
