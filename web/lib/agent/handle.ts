// One chat turn: parse the message, run the operation, and return Markdown for ASI:One.
// Every path returns a readable reply inside the time budget; failures say what to do next.
import "server-only";
import type { AgentMessage, AgentReply, Lead } from "@/lib/contracts";
import { parseRequest, defaultOfferText } from "@/lib/leads/parse";
import { runSearch, moreFromLatest, latestSearch, type SearchOutcome } from "@/lib/leads/search";
import { PlacesError } from "@/lib/places";
import { findByName } from "@/lib/pitch/place";
import { startPitch, type PitchTarget } from "@/lib/pitch/run";
import { getSigner, setSigner } from "@/lib/pitch/store";
import { newsLines, parsePitchRef, parseSigner, pitchReply, statusReply, type PitchRef } from "@/lib/pitch/chat";

const BUDGET_MS = 11_000; // hosted agent + Fetch delivery add ~4-6 s; ASI:One must see the answer under 20 s
// A pitch reply waits for the browser at most this long, then goes out with the link (the page fills in).
const PITCH_WAIT_MS = 9_000;

const EXAMPLE = "I sell websites, find plumbers in Phoenix who need one";

function host(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function leadBlock(l: Lead): string {
  const facts = [
    l.rating !== null ? `${l.rating.toFixed(1)}★ (${l.reviewCount ?? 0})` : null,
    host(l.website) ?? "no website",
    l.phone,
  ].filter(Boolean);
  return [
    `**${l.n}. ${l.name}**: ${facts.join(" · ")}`,
    `**Why:** ${l.reason.evidence}.${l.others.length ? ` Also: ${l.others.map((o) => o.evidence.charAt(0).toLowerCase() + o.evidence.slice(1)).join("; ")}.` : ""}`,
    `**First line:** "${l.opener}"`,
  ].join("\n");
}

function formatLeads(o: SearchOutcome, isMore: boolean): string {
  if (!o.leads.length) {
    return isMore
      ? `That was everything with a clear reason from this search. Try another city or a nearby niche, for example "${o.niche} in a neighbouring city".`
      : `I checked ${o.totalFound} ${o.niche} in ${o.city} and none of them shows a clear need for ${o.offerText}: their sites are current and work on phones. Try another niche or a smaller town, where fewer businesses have invested in their site.`;
  }
  const head = isMore
    ? `**More ${o.niche} in ${o.city}** (${o.shownFrom}–${o.shownFrom + o.leads.length - 1} of ${o.totalQualified})`
    : `**${o.leads.length} ${o.niche} in ${o.city} that could use ${o.offerText}**\nI checked ${o.totalFound} businesses and their websites; ${o.totalQualified} show a concrete reason. Strongest first:`;
  const tail = [
    `Say **"pitch #${o.leads[0].n}"** and I'll open their site on a phone in a real browser, measure it, and write the email with a proof page.`,
    o.totalQualified > o.shownFrom + o.leads.length - 1 ? `Say **"more"** for the next ones.` : null,
    `_Business data: Google Maps._`,
  ].filter(Boolean);
  return [head, ...o.leads.map(leadBlock), tail.join(" ")].join("\n\n");
}

const HELP = `I find local businesses that need what you sell, each with one checkable reason and a first line for your email.

Tell me what you sell, the kind of business and the city, for example:
- "${EXAMPLE}"
- "I do SEO, find dentists in Austin, TX"
- "Find hair salons in Denver without online booking"

Then say "pitch #3" and I'll check that business's site on a phone in a real browser and prepare the pitch.`;

// "pitch 3" / "pitch Joe's Plumbing": the lead from the sender's latest search (or found by name),
// then the pitch itself (lib/pitch/run.ts), answered inside the chat budget.
async function pitchFor(msg: AgentMessage, ref: PitchRef, started: number): Promise<{ kind: AgentReply["kind"]; text: string }> {
  const s = await latestSearch(msg.senderId);
  let target: PitchTarget;
  if ("n" in ref) {
    if (!s) return { kind: "clarify", text: `Search first, then pick a number. Try: "${EXAMPLE}".` };
    const lead = s.leads.find((l) => l.n === ref.n);
    if (!lead)
      return {
        kind: "clarify",
        text: s.leads.length
          ? `Your last search (${s.niche} in ${s.city}) has leads #1 to #${s.leads.length}. Which one should I pitch?`
          : `Your last search (${s.niche} in ${s.city}) found no leads to pitch. Try another niche or city.`,
      };
    target = { placeId: lead.placeId, leadN: lead.n, searchId: s.id, offer: s.offer, niche: s.niche, reason: lead.reason, others: lead.others, opener: lead.opener || null };
  } else {
    const found = await findByName(ref.name, s?.city ?? null, msg.senderId);
    if (!found)
      return { kind: "clarify", text: `I couldn't find "${ref.name}" on Google Maps${s ? ` near ${s.city}` : ""}. Say its number from the list, like "pitch 3", or its full name and city.` };
    const lead = s?.leads.find((l) => l.placeId === found.placeId);
    target = {
      placeId: found.placeId,
      leadN: lead?.n ?? null,
      searchId: lead ? s!.id : null,
      offer: s?.offer ?? "website",
      niche: s?.niche ?? null,
      reason: lead?.reason ?? null,
      others: lead?.others ?? [],
      opener: lead?.opener || null,
    };
  }
  const [o, signer] = await Promise.all([startPitch(msg.senderId, target, started + PITCH_WAIT_MS), getSigner(msg.senderId)]);
  if (o.kind === "no_place") return { kind: "error", text: "Google Maps did not give me that business's details just now. Please say the same thing again in a moment." };
  if (o.kind === "bad_site")
    return { kind: "error", text: `The website on ${o.name}'s Google listing is not a public web address, so I won't open it. Pick another lead.` };
  return { kind: o.kind === "done" ? "pitch" : "pitch_pending", text: pitchReply(o, Boolean(signer.name)) };
}

export async function handleMessage(msg: AgentMessage): Promise<AgentReply> {
  const started = Date.now();
  // Owner answers that arrived since this sender's last message are told at the top of this reply.
  const news = newsLines(msg.senderId).catch(() => null);
  const answer = await handleTurn(msg, started);
  const top = await news;
  return top ? { ...answer, text: `${top}\n\n${answer.text}`, elapsedMs: Date.now() - started } : answer;
}

async function handleTurn(msg: AgentMessage, started: number): Promise<AgentReply> {
  const deadline = started + BUDGET_MS;
  const reply = (kind: AgentReply["kind"], text: string): AgentReply => ({ kind, text, elapsedMs: Date.now() - started });
  try {
    const signer = parseSigner(msg.text);
    if (signer) await setSigner(msg.senderId, signer.name, signer.contact);
    // "I'm Dana, find plumbers in Phoenix": the name is kept and the request still runs
    if (signer && !/\b(find|search|look(?:ing)? for|show me|pitch)\b/i.test(msg.text)) {
      const now = await getSigner(msg.senderId);
      return reply(
        "help",
        `Thanks${now.name ? `, ${now.name.split(" ")[0]}` : ""}. Your proof pages now say they were prepared by ${now.name ?? "you"}${now.contact ? `, with ${now.contact} for the owner to write to` : ""}, and new emails are signed with it.${now.contact ? "" : ` Add an email too if you like ("my email is …").`}`,
      );
    }
    const ref = parsePitchRef(msg.text);
    if (ref) {
      const r = await pitchFor(msg, ref, started);
      return reply(r.kind, r.text);
    }
    const req = await parseRequest(msg.text);
    switch (req.intent) {
      case "help":
        return reply("help", HELP);
      case "clarify": {
        const { niche, city, offer } = req.partial;
        if (!niche && !city)
          return reply("clarify", `Which businesses and where? For example: "${EXAMPLE}".`);
        if (!city)
          return reply("clarify", `Which city should I look in for ${niche}? For example: "${niche} in Phoenix, AZ".`);
        return reply("clarify", `What kind of business should I look for in ${city}${offer ? ` for ${defaultOfferText(offer)}` : ""}? For example: "plumbers in ${city}".`);
      }
      case "search": {
        const o = await runSearch({ senderId: msg.senderId, sessionId: msg.sessionId, offer: req.offer, offerText: req.offerText, niche: req.niche, city: req.city, count: req.count, deadline });
        return reply("leads", formatLeads(o, false));
      }
      case "more": {
        const o = await moreFromLatest(msg.senderId, 5, deadline);
        if (!o) return reply("clarify", `I don't have a recent search for you yet. Try: "${EXAMPLE}".`);
        return reply("leads", formatLeads(o, true));
      }
      case "pitch": {
        const r = await pitchFor(msg, { n: req.leadNumber }, started);
        return reply(r.kind, r.text);
      }
      case "status":
        return reply("status", await statusReply(msg.senderId));
    }
  } catch (e) {
    if (e instanceof PlacesError && e.code === "quota")
      return reply("error", "I've hit today's limit for business lookups. It resets at midnight UTC; please try again then.");
    if (e instanceof PlacesError && e.code === "timeout")
      return reply("error", "Google Maps answered too slowly just now. Please send the same request again.");
    console.error("agent message failed", (e as Error)?.message);
    return reply("error", "Something went wrong on my side while searching. Please send the request again in a moment.");
  }
}
