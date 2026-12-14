// One chat turn: parse the message, run the operation, and return Markdown for ASI:One.
// Every path returns a readable reply inside the time budget; failures say what to do next.
import "server-only";
import type { AgentMessage, AgentReply, Lead } from "@/lib/contracts";
import { quickParse, defaultOfferText } from "@/lib/leads/parse";
import { runSearch, moreFromLatest, latestSearch, type SearchOutcome } from "@/lib/leads/search";
import { askFallback, loadKnown, saveKnown, startingNiche, understand, type Filter, type Known } from "@/lib/agent/conversation";
import { FILTER_WORDS, filteredLeads } from "@/lib/agent/filter";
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

// evidence sentences may already end in a full stop; the list adds its own punctuation
const bare = (s: string) => s.trim().replace(/[.;\s]+$/, "");

function leadBlock(l: Lead): string {
  const facts = [
    l.rating !== null ? `${l.rating.toFixed(1)}★ (${l.reviewCount ?? 0})` : null,
    host(l.website) ?? "no website",
    l.phone,
  ].filter(Boolean);
  return [
    `**${l.n}. ${l.name}**: ${facts.join(" · ")}`,
    `**Why:** ${bare(l.reason.evidence)}.${l.others.length ? ` Also: ${l.others.map((o) => { const e = bare(o.evidence); return e.charAt(0).toLowerCase() + e.slice(1); }).join("; ")}.` : ""}`,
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

const HELP = `I find local businesses whose websites are letting them down, each with one reason you can check and a first line for your email. Tell me what you sell and where, like "${EXAMPLE}", and say "pitch 3" on any lead to get a proof page and the email.`;

// The leads of the latest search narrowed to one finding ("only the ones without a website").
async function formatFiltered(senderId: string, filter: Filter): Promise<{ kind: AgentReply["kind"]; text: string }> {
  const s = await latestSearch(senderId);
  if (!s) return { kind: "clarify", text: `Which businesses and which city should I look at first? Then I can narrow them down to the ones ${FILTER_WORDS[filter]}.` };
  const { leads, total } = await filteredLeads(s, filter);
  if (!leads.length)
    return {
      kind: "leads",
      text: `This search found no ${s.niche} in ${s.city} ${FILTER_WORDS[filter]}. A smaller town nearby or another kind of business may have some.`,
    };
  const head = `**${s.niche.charAt(0).toUpperCase() + s.niche.slice(1)} in ${s.city} ${FILTER_WORDS[filter]}** (${leads.length}${total > leads.length ? ` of ${total}` : ""}, with their numbers from the list)`;
  return { kind: "leads", text: [head, ...leads.map(leadBlock), `Say **"pitch #${leads[0].n}"** for a proof page and the email. _Business data: Google Maps._`].join("\n\n") };
}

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

async function more(senderId: string, deadline: number): Promise<[AgentReply["kind"], string]> {
  const o = await moreFromLatest(senderId, 5, deadline);
  if (!o) return ["clarify", `I don't have a recent search for you yet. Tell me what you sell and where, like "${EXAMPLE}".`];
  return ["leads", formatLeads(o, true)];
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
    // Short commands are read by rules, without a model call.
    const quick = quickParse(msg.text);
    if (quick?.intent === "pitch") {
      const r = await pitchFor(msg, { n: quick.leadNumber }, started);
      return reply(r.kind, r.text);
    }
    if (quick?.intent === "status") return reply("status", await statusReply(msg.senderId));
    if (quick?.intent === "more") return reply(...(await more(msg.senderId, deadline)));
    if (quick?.intent === "help") return reply("help", HELP);

    // Everything else is read together with what this conversation already established.
    const latest = await latestSearch(msg.senderId).catch(() => null);
    const known = await loadKnown(msg.senderId, latest);
    const u = await understand(msg.text, known, Math.max(1500, Math.min(3500, deadline - Date.now() - 6000)));
    if (u.intent === "more") return reply(...(await more(msg.senderId, deadline)));
    if (u.intent === "status") return reply("status", await statusReply(msg.senderId));
    if ((u.intent === "help" && !u.offer && !u.niche && !u.city)) return reply("help", HELP);

    const offer = u.offer ?? known.offer;
    const next: Known = {
      offer,
      offerText: u.offerText ?? (u.offer ? defaultOfferText(u.offer) : known.offerText),
      niche: u.niche ?? known.niche,
      city: u.city ?? known.city,
      proposedNiche: known.proposedNiche,
    };
    // "yes" to the suggested start, or a bare city after it, takes the suggested kind of business
    if (!next.niche && next.proposedNiche && (u.intent === "confirm" || u.city)) next.niche = next.proposedNiche;

    // "only the ones without a website" on the search already shown
    if (u.filter && !u.niche && !u.city && latest) {
      const f = await formatFiltered(msg.senderId, u.filter);
      return reply(f.kind, f.text);
    }

    // "another city" / "a different kind of business" without naming it: ask for just that
    if (!u.city && /\b(another|different|other|new)\s+(city|town|place|area)\b/i.test(msg.text))
      return reply("clarify", next.niche ? `Which city should I check ${next.niche} in next?` : "Which city should I look in next?");
    if (!u.niche && /\b(another|different|other)\s+(kind|type|niche|industry|business)/i.test(msg.text))
      return reply("clarify", next.city ? `Which kind of business should I check in ${next.city} next?` : "Which kind of business should I look at next?");

    // nothing new and this exact search already shown ("thanks", "ok", "find me clients" again): say what can come next
    const tookProposal = !known.niche && Boolean(known.proposedNiche) && next.niche === known.proposedNiche;
    // saying again what they sell is not a new request; a different offer re-ranks the same businesses
    const offerIsNew = Boolean(u.offer && u.offer !== known.offer);
    const nothingNew = !offerIsNew && !u.niche && !u.city && !u.filter && !tookProposal;
    const sameAsShown = latest && latest.niche === next.niche && latest.city === next.city;
    if (nothingNew && next.niche && next.city && (u.intent !== "search" || sameAsShown))
      return reply(
        "clarify",
        u.offer
          ? `Got it. Last time I looked at ${next.niche} in ${next.city} for you: say **"more"** for the next ones, name another city or kind of business, or say **"pitch"** with a number from that list.`
          : `Say **"more"** for the next ${next.niche} in ${next.city}, name another city or kind of business, or say **"pitch"** with a number from the list.`,
      );

    const missing = { city: !next.city, niche: !next.niche };
    if (missing.city || missing.niche) {
      next.proposedNiche = missing.niche ? startingNiche(offer).niche : null;
      await saveKnown(msg.senderId, next);
      // the model's wording is used only when it offers the same starting point the agent will take
      const ask = u.ask && (!missing.niche || u.ask.toLowerCase().includes(next.proposedNiche!.toLowerCase())) ? u.ask : null;
      return reply("clarify", ask ?? askFallback(missing, next, Math.floor(Date.now() / 1000)));
    }

    const o = await runSearch({
      senderId: msg.senderId,
      sessionId: msg.sessionId,
      offer: offer ?? "website",
      offerText: next.offerText ?? "websites",
      niche: next.niche!,
      city: next.city!,
      count: u.count ?? 5,
      deadline,
    });
    await saveKnown(msg.senderId, { ...next, offer: offer ?? "website", offerText: next.offerText ?? "websites", proposedNiche: null });
    if (u.filter && o.leads.length) {
      const f = await formatFiltered(msg.senderId, u.filter);
      return reply(f.kind, f.text);
    }
    const assumed = !offer && o.leads.length ? `\n\nI looked for ones that need a better website. If you sell something else, like SEO or online booking, tell me and I'll rank them for that.` : "";
    return reply("leads", formatLeads(o, false) + assumed);
  } catch (e) {
    if (e instanceof PlacesError && e.code === "quota")
      return reply("error", "I've hit today's limit for business lookups. It resets at midnight UTC; please try again then.");
    if (e instanceof PlacesError && e.code === "timeout")
      return reply("error", "Google Maps answered too slowly just now. Please send the same request again.");
    console.error("agent message failed", (e as Error)?.message);
    return reply("error", "Something went wrong on my side while searching. Please send the request again in a moment.");
  }
}
