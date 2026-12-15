// What happened on designers' proof pages since Frontage last told them, and what to do about it now.
// Frontage polls this and pushes each event to the designer in ASI:One on its own:
//   answer    an owner tapped "I want this" or "Not interested" (taken once, marked told)
//   removed   an owner took the page down
//   opened    the first open of a page (Frontage announces each page once)
//   hot       a page opened twice or more in a day: a good moment to call (Frontage tells once a day)
//   followup  day 3 and day 7 after the page was sent (or made) with no answer: a draft with a new angle
//   remind    the owner asked to be reminded about the redesign, and the day has come (taken once)
// Frontage never contacts a business: every draft is for the designer to send.
import "server-only";
import { pageUrl, senderUrl } from "@/lib/pitch/run";
import { getPitch, takeDueReminders, takeUntold, type StatusRow } from "@/lib/pitch/store";
import { handoffLinks } from "@/lib/agent/handoff";
import { channelsForPitch } from "@/lib/agent/pitch-contacts";
import { describe } from "@/lib/leads/contacts";
import { pitchName } from "@/lib/agent/names";
import { pipelineRows, type PipelineRow } from "@/lib/agent/pipeline-store";
import { callScriptFor, followUpFor, followUpText, kitInput } from "@/lib/agent/kit";

type Channels = { kind: string; value: string; url: string | null }[];

export type NewsEvent =
  | { senderId: string; kind: "answer"; slug: string; name: string; response: "want" | "not_interested"; fromSender: boolean; contact: string | null; comment: string | null; others: number; link: string; pageUrl: string; edit: string | null; download: string | null; reach: string | null; reachChannels: Channels }
  | { senderId: string; kind: "removed"; slug: string; name: string }
  | { senderId: string; kind: "opened"; slug: string; name: string; opens: number; seconds: number; lastOpen: string | null; link: string }
  | { senderId: string; kind: "hot"; slug: string; name: string; opensToday: number; day: string; link: string; phone: string | null; script: string | null }
  | { senderId: string; kind: "followup"; slug: string; name: string; day: 3 | 7; link: string; draft: string | null }
  | { senderId: string; kind: "remind"; slug: string; name: string; link: string; draft: string | null; channel: string | null };

const age = (iso: string | null) => (iso ? (Date.now() - new Date(iso).getTime()) / 86_400_000 : 0);

export async function newsFor(senderIds: string[]): Promise<NewsEvent[]> {
  const out: NewsEvent[] = [];
  await Promise.all(
    senderIds.map(async (senderId) => {
      const [told, rows, due] = await Promise.all([
        takeUntold(senderId).catch(() => [] as StatusRow[]),
        pipelineRows(senderId, 20).catch(() => [] as PipelineRow[]),
        takeDueReminders(senderId).catch(() => [] as { slug: string }[]),
      ]);
      for (const r of told) {
        const name = await pitchName(r);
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
      for (const d of due) {
        const p = await getPitch(d.slug).catch(() => null);
        if (!p || p.removed_at) continue;
        const input = await kitInput(p);
        const f = followUpFor(input, "remind");
        out.push({ senderId, kind: "remind", slug: p.slug, name: input.name, link: senderUrl(p.slug), draft: f ? followUpText(f) : null, channel: f?.channel ?? null });
      }
      for (const r of rows) {
        if (r.removed_at || r.response || r.won_at) continue;
        const name = await pitchName(r);
        // only a fresh open is news; pages opened long ago were seen in "how are my pitches?"
        if (r.opens && r.last_open && Date.now() - new Date(r.last_open).getTime() < 2 * 3600_000) {
          out.push({ senderId, kind: "opened", slug: r.slug, name, opens: r.opens, seconds: 0, lastOpen: r.last_open, link: senderUrl(r.slug) });
          if (r.opens_today >= 2) {
            const p = await getPitch(r.slug).catch(() => null);
            const input = p ? await kitInput(p) : null;
            const phone = input?.channels.find((c) => c.kind === "phone")?.value ?? null;
            out.push({ senderId, kind: "hot", slug: r.slug, name, opensToday: r.opens_today, day: new Date().toISOString().slice(0, 10), link: senderUrl(r.slug), phone, script: input && phone ? callScriptFor(input) : null });
          }
        }
        // day 3 and day 7 after it was sent (or made, if the designer never said), while nobody answered
        const since = age(r.sent_at ?? r.created_at);
        const day = since >= 7 && since < 9 ? 7 : since >= 3 && since < 5 ? 3 : null;
        if (day && r.couldbe_status === "ready") {
          const p = await getPitch(r.slug).catch(() => null);
          const f = p ? followUpFor(await kitInput(p), day) : null;
          out.push({ senderId, kind: "followup", slug: r.slug, name, day, link: senderUrl(r.slug), draft: f ? followUpText(f) : null });
        }
      }
    }),
  );
  return out;
}
