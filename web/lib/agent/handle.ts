// One chat turn: parse the message, run the operation, and return Markdown for ASI:One.
// Every path returns a readable reply inside the time budget; failures say what to do next.
import "server-only";
import type { AgentMessage, AgentReply, Lead } from "@/lib/contracts";
import { parseRequest, defaultOfferText } from "@/lib/leads/parse";
import { runSearch, moreFromLatest, latestSearch, type SearchOutcome } from "@/lib/leads/search";
import { PlacesError } from "@/lib/places";

const BUDGET_MS = 11_000; // hosted agent + Fetch delivery add ~4-6 s; ASI:One must see the answer under 20 s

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

export async function handleMessage(msg: AgentMessage): Promise<AgentReply> {
  const started = Date.now();
  const deadline = started + BUDGET_MS;
  const reply = (kind: AgentReply["kind"], text: string): AgentReply => ({ kind, text, elapsedMs: Date.now() - started });
  try {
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
        const s = await latestSearch(msg.senderId);
        if (!s) return reply("clarify", `Search first, then pick a number. Try: "${EXAMPLE}".`);
        const lead = s.leads.find((l) => l.n === req.leadNumber);
        if (!lead) return reply("clarify", `Your last search has leads #1 to #${s.leads.length}. Which one should I pitch?`);
        // v2 (next release): Luxor real-browser capture + public proof page + email. See PLAN "Pitch flow".
        return reply(
          "pitch_pending",
          `Pitch pages for #${lead.n} are switching on in the next release: I'll open the site on a phone in a real browser, measure it and give you a proof page plus the email. For now, here is the reason to lead with: **${lead.reason.evidence}.**\n\nFirst line: "${lead.opener}"`,
        );
      }
      case "status":
        return reply("status", "You have no pitches yet. Run a search, then say \"pitch #1\" to make one.");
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
