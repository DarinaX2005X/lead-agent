// One chat turn: understand the message with what the conversation already established, then either
// run the work here (handleMessage, the single-agent path behind /api/agent/message) or say which
// specialist agent should do it (planMessage, used by the Frontage orchestrator on Agentverse, which
// then hires the scout, auditor or studio agent over Fetch agent messages).
// Every path returns a readable reply inside the time budget; failures say what to do next.
import "server-only";
import type { AgentMessage, AgentReply, Offer } from "@/lib/contracts";
import { quickParse, defaultOfferText } from "@/lib/leads/parse";
import { searchAlternative } from "@/lib/leads/alternative";
import { latestSearch, runDirectorySearch } from "@/lib/leads/search";
import { askFallback, loadKnown, saveKnown, startingNiche, understand, type Filter, type Known } from "@/lib/agent/conversation";
import { PlacesError } from "@/lib/places";
import { findByName } from "@/lib/pitch/place";
import { type PitchTarget } from "@/lib/pitch/run";
import { getSigner, setSigner } from "@/lib/pitch/store";
import { newsLines, parsePitchRef, parseSigner, parseSiteRef, type PitchRef } from "@/lib/pitch/chat";
import { checkPatch, getProfile, parseProfileText, profileLines, PROFILE_HINT, saveProfile } from "@/lib/agent/profile";
import { exportUrl, findPitch, pipelineFor } from "@/lib/agent/pipeline";
import { markSent, markWon } from "@/lib/agent/pipeline-store";
import { esc, kitFor, kitText } from "@/lib/agent/kit";
import { getPitch } from "@/lib/pitch/store";
import { EXAMPLE, formatLeads, md } from "@/lib/agent/format";
import { compareSites, comparisonSites, COMPARE_HINT } from "./compare";
import { auditSite, QUOTA_TEXT, scoutJob, studioStart, type ScoutJob } from "@/lib/agent/jobs";
import { needsPlan, planSearch, type SearchPlan } from "@/lib/leads/plan";
import { findMemory, usable, whenSaid } from "@/lib/leads/memory";
import { budgetLeft } from "@/lib/places-budget";

const BUDGET_MS = 11_000; // hosted agent + Fetch delivery add ~4-6 s; ASI:One must see the answer under 20 s
// A pitch reply waits for the browser at most this long, then goes out with the link (the page fills in).
const PITCH_WAIT_MS = 9_000;

export const PRICE_LINE = "Lead search, site scores and pitch tracking are free, and so are your first 3 proof pages. After that, 10 more proof pages are $19 in FET, and they never expire.";

const HELP = `I find local businesses whose websites are letting them down, each with one reason you can check, and make each owner a proof page with a free redesign and the message to send. Tell me what you sell and where, like "${EXAMPLE}", and say "pitch 3" on any lead to get its proof page. You can also paste any website, like "redesign azroofbusters.com". ${COMPARE_HINT} For a fresh directory check, try "open data: plumbers in Phoenix". ${PRICE_LINE}`;

// The designer's own pipeline as a reply with its card.
async function pipelineReply(senderId: string, started: number): Promise<AgentReply> {
  const p = await pipelineFor(senderId);
  return { kind: "status", text: p.text, ...(p.card ? { card: { kind: "custom", payload: p.card } } : {}), elapsedMs: Date.now() - started };
}

// Profile, kit, "I sent it", "won", export: the designer's own words about their own work, read by rules.
async function designerTurn(msg: AgentMessage, started: number): Promise<AgentReply | null> {
  const reply = (kind: AgentReply["kind"], text: string): AgentReply => ({ kind, text, elapsedMs: Date.now() - started });
  const t = msg.text.trim();
  if (/^(show|what'?s|what is|see)?\s*(my\s+)?(designer\s+)?profile\??$/i.test(t)) {
    const p = await getProfile(msg.senderId);
    return reply("help", `**Your profile** (proof pages show it to the owner)\n\n${profileLines(p).map((l) => `- ${esc(l)}`).join("\n")}\n\n${PROFILE_HINT}`);
  }
  const prof = parseProfileText(t);
  if (prof) {
    const { patch, rejected } = checkPatch(prof.patch);
    const p = await saveProfile(msg.senderId, patch, prof.clear);
    const changed = Object.keys(patch).length + prof.clear.length > 0;
    return reply(
      "help",
      `${changed ? "Saved. Your proof pages now show:" : "Nothing changed. Your profile:"}\n\n${profileLines(p).map((l) => `- ${esc(l)}`).join("\n")}${rejected.length ? `\n\nI left out the ${rejected.join(", ")}: it didn't look right.` : ""}`,
    );
  }
  if (/\b(export|download|csv|spreadsheet)\b.*\b(leads?|pitches|pipeline|list|everything)\b|\b(leads?|pitches)\b.*\b(as\s+)?(a\s+)?(csv|spreadsheet)\b/i.test(t))
    return reply("status", `Here are your leads, contacts, proof page links and where each one stands, as a CSV file for a spreadsheet or your CRM: [download the CSV](${exportUrl(msg.senderId)}). The link works for 24 hours and only for you.`);
  const kit = t.match(/^(?:(?:send|show|give me)\s+(?:the\s+)?(?:send\s+)?kit|(all\s+)?messages?|outreach|how (?:do|should) i (?:send|reach))\s+(?:for|to)\s+(.{2,80}?)[?.!]*$/i);
  if (kit) {
    const f = await findPitch(msg.senderId, kit[2].trim());
    if (!f) return reply("clarify", `I couldn't find a proof page for "${esc(kit[2].trim().slice(0, 60))}". Say **how are my pitches?** to see their names.`);
    const p = await getPitch(f.slug);
    if (!p) return null;
    return reply("status", `**How to send ${esc(f.name)} their page**\n\n${kitText(await kitFor(p), Boolean(kit[1]) || /all/i.test(t))}`);
  }
  // "I sent it to Ocean Plumbing", "emailed Bliss Dental", "called #2", "mark Ocean Plumbing as won", "won #2"
  const sent = t.match(/^(?:i\s+)?(?:just\s+)?(sent|emailed|messaged|called|dm'?d)\s+(?:it\s+to\s+|the\s+page\s+to\s+|to\s+)?(.{2,80}?)[?.!]*$/i);
  const marked = t.match(/^mark\s+(.{2,80}?)\s+(?:as\s+)?(sent|won)[?.!]*$/i) ?? t.match(/^(?:we\s+|i\s+)?won\s+(.{2,80}?)()[?.!]*$/i);
  const ref = (sent?.[2] ?? marked?.[1] ?? "").trim();
  if (ref) {
    const f = await findPitch(msg.senderId, ref);
    if (!f) return reply("clarify", `I couldn't find a proof page for "${esc(ref.slice(0, 60))}". Say **how are my pitches?** to see their names and numbers.`);
    const isWon = Boolean(marked && (marked[2] === "" || /won/i.test(marked[2])));
    if (isWon && (await markWon(msg.senderId, f.slug))) return reply("status", `Congratulations on ${esc(f.name)}. It's marked as won in your pipeline.`);
    if (!isWon && (await markSent(msg.senderId, f.slug, sent && /call/i.test(sent[1]) ? "phone" : null)))
      return reply("status", `Noted: you sent ${esc(f.name)} their page. I'll tell you when they open it, and suggest a follow-up with a new angle on day 3 and day 7 if they haven't answered.`);
  }
  return null;
}

// ---------- what a turn can ask for ----------

// The work a turn needs, in terms the specialist agents understand.
export type Job =
  | { to: "scout"; job: ScoutJob; say: string }
  | { to: "studio"; job: { op: "pitch"; target: PitchTarget; name: string | null } | { op: "site"; url: string }; say: string }
  | { to: "auditor"; job: { url: string }; say: string };

export type Dispatch = { kind: "dispatch"; dispatch: Job; elapsedMs: number; news?: string };
export type TurnResult = AgentReply | Dispatch;

// What "do the work" means: here (single agent) or hand it on (orchestrator).
type Exec = (job: Job, msg: AgentMessage, started: number) => Promise<TurnResult>;

const runHere: Exec = async (j, msg, started) => {
  if (j.to === "scout") {
    const r = await scoutJob(msg.senderId, j.job, started + BUDGET_MS, msg.sessionId);
    return { kind: r.kind, text: r.text, elapsedMs: Date.now() - started };
  }
  if (j.to === "studio") {
    const r = await studioStart(msg.senderId, j.job.op === "site" ? { url: j.job.url } : { target: j.job.target }, started + PITCH_WAIT_MS);
    return { kind: r.kind, text: r.text, elapsedMs: Date.now() - started };
  }
  const r = await auditSite(j.job.url);
  return { kind: r.kind === "audit" ? "status" : r.kind, text: r.text, elapsedMs: Date.now() - started };
};

const handOn: Exec = async (j, _msg, started) => ({ kind: "dispatch", dispatch: j, elapsedMs: Date.now() - started });

// ---------- entry points ----------

export async function handleMessage(msg: AgentMessage): Promise<AgentReply> {
  return (await withNews(msg, (started) => handleTurn(msg, started, runHere))) as AgentReply;
}

// A structured choice from an interactive card, already parsed by the orchestrator.
export type Selection = { action: "search"; offer?: string | null; offerText?: string | null; niche?: string | null; city?: string | null };

export async function planMessage(msg: AgentMessage, selection?: Selection | null): Promise<TurnResult> {
  if (selection?.action === "search") return withNews(msg, (started) => planSearchForm(msg, selection, started));
  return withNews(msg, (started) => handleTurn(msg, started, handOn));
}

// Owner answers that arrived since this sender's last message are told at the top of this reply
// (for a hand-on, the orchestrator puts them above the specialist's result).
async function withNews(msg: AgentMessage, turn: (started: number) => Promise<TurnResult>): Promise<TurnResult> {
  const started = Date.now();
  const news = newsLines(msg.senderId).catch(() => null);
  const answer = await turn(started);
  const top = await news;
  if (!top) return answer;
  if (answer.kind === "dispatch") return { ...answer, news: top };
  return { ...answer, text: `${top}\n\n${answer.text}`, elapsedMs: Date.now() - started };
}

// ---------- the intake form ----------

const OFFER_WORDS: Record<string, Offer> = { website: "website", websites: "website", seo: "seo", booking: "booking", reviews: "reviews", other: "other" };

async function planSearchForm(msg: AgentMessage, sel: Selection, started: number): Promise<TurnResult> {
  const reply = (kind: AgentReply["kind"], text: string): AgentReply => ({ kind, text, elapsedMs: Date.now() - started });
  const latest = await latestSearch(msg.senderId).catch(() => null);
  const known = await loadKnown(msg.senderId, latest);
  const offer = (sel.offer && OFFER_WORDS[sel.offer.toLowerCase()]) || known.offer || "website";
  const niche = sel.niche?.trim().toLowerCase().slice(0, 200) || known.niche;
  const city = sel.city?.trim().slice(0, 200) || known.city;
  const offerText = sel.offerText?.trim().slice(0, 30) || (offer === known.offer ? known.offerText : null) || defaultOfferText(offer);
  const next: Known = { offer, offerText, niche: niche ?? null, city: city ?? null, proposedNiche: null };
  if (!niche || !city) {
    next.proposedNiche = niche ? null : startingNiche(offer).niche;
    await saveKnown(msg.senderId, next);
    return { ...reply("clarify", askFallback({ city: !city, niche: !niche }, next, Math.floor(Date.now() / 1000))), card: { kind: "intake", offer, niche: niche ?? next.proposedNiche, city: city ?? null } };
  }
  if (needsPlan(niche, city)) {
    const p = await plannedJob({ offer, offerText, niche, city });
    await saveKnown(msg.senderId, { ...next, niche: p.plan.label, city: listWords(p.plan.cities.map((c) => c.replace(/,.*$/, "").trim())) });
    return handOn(p.job, msg, started);
  }
  await saveKnown(msg.senderId, next);
  return handOn(await upfront(searchJob({ offer, offerText, niche, city, count: 5, filter: null, assumedOffer: false })), msg, started);
}

function searchJob(a: { offer: Offer | null; offerText: string | null; niche: string; city: string; count: number; filter: Filter | null; assumedOffer: boolean }): Job {
  return {
    to: "scout",
    job: { op: "search", offer: a.offer ?? "website", offerText: a.offerText ?? defaultOfferText(a.offer ?? "website"), niche: a.niche, city: a.city, count: a.count, filter: a.filter, assumedOffer: a.assumedOffer },
    say: `It is looking for ${md(a.niche)} in ${md(a.city)}: the Google Maps listings first, then each business's own website. That takes about ten seconds.`,
  };
}

// Said before the search runs, not after: a search kept from earlier comes at once, and on a day whose
// lookups are spent the designer knows what they will get (the closest earlier search) before they wait.
async function upfront(j: Job): Promise<Job> {
  if (j.to !== "scout" || j.job.op !== "search") return j;
  const q = j.job;
  const kept = await findMemory(q.niche, q.city, q.offer).catch(() => null);
  if (kept && usable(kept) >= 3) return { ...j, say: `It ran this search ${whenSaid(kept.searched_at)}, so the list comes straight from that, with no new lookup.` };
  const left = await budgetLeft().catch(() => null);
  if (!left) return j;
  if (left.text_enterprise.today === 0 && q.offer !== "reviews" && (await searchAlternative(q.niche, q.city, 1000)).length)
    return { ...j, say: "Detailed Maps searches are used up today. Scout is checking websites from Overture Maps for this search." };
  if (left.text_enterprise.today + left.text_pro.today === 0)
    return { ...j, say: `Today's Google Maps lookups are used up (Frontage stays inside Google's free allowance), so it will show the closest search it ran earlier instead. Scoring a website or making its proof page needs no lookup, so you can still paste any address.` };
  if (left.text_enterprise.today === 0)
    return { ...j, say: `${j.say} Today's detailed Google lookups are used up, so it reads the basic listings and finds each business's own site by its name, which can turn up fewer businesses than usual.` };
  return j;
}

const listWords = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// Several cities or kinds, "any", "prefer X": the request becomes a plan of searches (lib/leads/plan.ts).
async function plannedJob(a: { offer: Offer; offerText: string; niche: string; city: string }): Promise<{ job: Job; plan: SearchPlan }> {
  const plan = await planSearch(a, 4500);
  const cities = listWords(plan.cities.map((c) => c.replace(/,.*$/, "").trim()));
  const kinds = listWords(plan.kinds.slice(0, plan.broadened ? 2 : 4).map((k) => k.label));
  return {
    plan,
    job: {
      to: "scout",
      job: { op: "plan", offer: a.offer, offerText: a.offerText, niche: a.niche, city: a.city, plan, count: 6 },
      say: `It is searching ${md(cities)} for ${md(kinds)}${plan.broadened ? ` first, then other businesses that often need ${md(a.offerText)}` : ""}, opening every business's own website as it goes. That takes up to a minute, and it keeps widening the search until there is a proper list.`,
    },
  };
}

// ---------- the turn ----------

// "pitch 3" / "pitch Joe's Plumbing": the lead from the sender's latest search, or found by name.
async function resolveTarget(msg: AgentMessage, ref: PitchRef): Promise<{ target: PitchTarget; name: string | null } | { clarify: string }> {
  const s = await latestSearch(msg.senderId);
  if ("n" in ref) {
    if (!s) return { clarify: `Search first, then pick a number. Try: "${EXAMPLE}".` };
    const lead = s.leads.find((l) => l.n === ref.n);
    if (!lead)
      return {
        clarify: s.leads.length
          ? `Your last search (${md(s.niche)} in ${md(s.city)}) has leads #1 to #${s.leads.length}. Which one should I pitch?`
          : `Your last search (${md(s.niche)} in ${md(s.city)}) found no leads to pitch. Try another niche or city.`,
      };
    return { target: { placeId: lead.placeId, leadN: lead.n, searchId: s.id, offer: s.offer, niche: s.niche, reason: lead.reason, others: lead.others, opener: lead.opener || null }, name: null };
  }
  const local = s?.leads.find(l => l.placeId.startsWith("alt:") && l.brand?.toLowerCase() === ref.name.toLowerCase());
  const found = local ? { placeId: local.placeId, name: local.brand! } : await findByName(ref.name, s?.city ?? null, msg.senderId);
  if (!found) return { clarify: `I couldn't find "${md(ref.name)}" on Google Maps${s ? ` near ${md(s.city)}` : ""}. Say its number from the list, like "pitch 3", or its full name and city.` };
  const lead = s?.leads.find((l) => l.placeId === found.placeId);
  return {
    target: {
      placeId: found.placeId,
      leadN: lead?.n ?? null,
      searchId: lead ? s!.id : null,
      offer: s?.offer ?? "website",
      niche: s?.niche ?? null,
      reason: lead?.reason ?? null,
      others: lead?.others ?? [],
      opener: lead?.opener || null,
    },
    name: found.name,
  };
}

const pitchSay = (name: string | null) =>
  `It is opening ${name ? `${md(name)}'s site` : "the site"} on a phone in a real Chrome browser and measuring it. The proof page link comes in a few seconds and fills in by itself; the redesign takes a few minutes, and its steps will show up here as they happen.`;

async function handleTurn(msg: AgentMessage, started: number, exec: Exec): Promise<TurnResult> {
  const deadline = started + BUDGET_MS;
  const reply = (kind: AgentReply["kind"], text: string, card?: AgentReply["card"]): AgentReply => ({ kind, text, ...(card ? { card } : {}), elapsedMs: Date.now() - started });
  // the intake form an orchestrator can show with a question, filled with what is already known
  const intake = (k?: Partial<Known>) => ({ kind: "intake", offer: k?.offer ?? null, niche: k?.niche ?? null, city: k?.city ?? null });
  try {
    if (/^open data\b/i.test(msg.text.trim())) {
      const parts = msg.text.trim().match(/^open data:?\s+([\p{L} &'-]{2,48})\s+in\s+([\p{L} ,.'-]{2,64})$/iu);
      const example = 'Try "open data: plumbers in Phoenix". This checks websites from Overture Maps without spending a Google lookup.';
      if (!parts) return reply("clarify", example);
      const result = await runDirectorySearch({ senderId: msg.senderId, sessionId: msg.sessionId, offer: "website",
        offerText: "a better website", niche: parts[1].trim(), city: parts[2].trim(), count: 5, deadline: started + 9000 });
      if (!result) return reply("clarify", "This category and city aren't in my open directory. " + example + " " + COMPARE_HINT);
      return reply("leads", formatLeads(result, false));
    }
    const sites = comparisonSites(msg.text);
    if (sites) {
      if (!sites.length) return reply("clarify", "Give me two to five different public domains. " + COMPARE_HINT);
      return reply("status", await compareSites(sites, url => auditSite(url, 5000)));
    }
    const mine = await designerTurn(msg, started);
    if (mine) return mine;
    const signer = parseSigner(msg.text);
    if (signer) await setSigner(msg.senderId, signer.name, signer.contact);
    if (signer?.name) await saveProfile(msg.senderId, checkPatch({ name: signer.name }).patch).catch(() => null);
    // "I'm Dana, find plumbers in Phoenix": the name is kept and the request still runs
    if (signer && !/\b(find|search|look(?:ing)? for|show me|pitch)\b/i.test(msg.text)) {
      const now = await getSigner(msg.senderId);
      return reply(
        "help",
        `Thanks${now.name ? `, ${now.name.split(" ")[0]}` : ""}. Your proof pages now say they were prepared by ${now.name ?? "you"}${now.contact ? `, with ${now.contact} for the owner to write to` : ""}, and new emails are signed with it.${now.contact ? "" : ` Add an email too if you like ("my email is …").`}`,
      );
    }
    // a website named in the message: its score, or its proof page with a redesign
    const site = parseSiteRef(msg.text);
    if (site) {
      const wantsRedesign = /\b(redesign|re-design|rebuild|pitch|proof|mock|could)\b/i.test(msg.text.replace(site, ""));
      // a bare address or "check it" gets the score first, with the redesign one tap away
      if (!wantsRedesign)
        return exec({ to: "auditor", job: { url: site }, say: `It is checking ${site} the way a visitor's browser loads it.` }, msg, started);
      return exec({ to: "studio", job: { op: "site", url: site }, say: pitchSay(null) }, msg, started);
    }
    const ref = parsePitchRef(msg.text);
    const quick = quickParse(msg.text);
    const pitchRef: PitchRef | null = ref ?? (quick?.intent === "pitch" ? { n: quick.leadNumber } : null);
    if (pitchRef) {
      const t = await resolveTarget(msg, pitchRef);
      if ("clarify" in t) return reply("clarify", t.clarify);
      return exec({ to: "studio", job: { op: "pitch", target: t.target, name: t.name }, say: pitchSay(t.name) }, msg, started);
    }
    // Short commands are read by rules, without a model call.
    if (quick?.intent === "status") return pipelineReply(msg.senderId, started);
    if (quick?.intent === "more") return moreTurn(msg, started, exec);
    if (quick?.intent === "help") return reply("help", HELP, intake());

    // Everything else is read together with what this conversation already established.
    const latest = await latestSearch(msg.senderId).catch(() => null);
    const known = await loadKnown(msg.senderId, latest);
    const u = await understand(msg.text, known, Math.max(1500, Math.min(3500, deadline - Date.now() - 6000)));
    if (u.intent === "more") return moreTurn(msg, started, exec);
    if (u.intent === "status") return pipelineReply(msg.senderId, started);
    // the general introduction only for a bare greeting or "what can you do"; someone who says who they
    // are or what they want ("I'm a full stack dev, how can you help?") gets an answer to that
    const bareHelp = /^(hi|hello|hey|yo|help|start|menu|what can you do|what do you do|who are you|how does (this|it) work)[\s?!.]*$/i.test(msg.text.trim());
    if (u.intent === "help" && !u.offer && !u.niche && !u.city && bareHelp) return reply("help", HELP, intake(known));

    const offer = u.offer ?? known.offer ?? sellerOffer(msg.text);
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
    if (u.filter && !u.niche && !u.city && latest)
      return exec({ to: "scout", job: { op: "filter", filter: u.filter }, say: `It is narrowing your ${md(latest.niche)} in ${md(latest.city)} down.` }, msg, started);

    // "another city" / "a different kind of business" without naming it: ask for just that
    if (!u.city && /\b(another|different|other|new)\s+(city|town|place|area)\b/i.test(msg.text))
      return reply("clarify", next.niche ? `Which city should I check ${md(next.niche)} in next?` : "Which city should I look in next?");
    if (!u.niche && /\b(another|different|other)\s+(kind|type|niche|industry|business)/i.test(msg.text))
      return reply("clarify", next.city ? `Which kind of business should I check in ${md(next.city)} next?` : "Which kind of business should I look at next?");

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
          ? `Got it. Last time I looked at ${md(next.niche)} in ${md(next.city)} for you: say **"more"** for the next ones, name another city or kind of business, or say **"pitch"** with a number from that list.`
          : `Say **"more"** for the next ${md(next.niche)} in ${md(next.city)}, name another city or kind of business, or say **"pitch"** with a number from the list.`,
        intake(next),
      );

    const missing = { city: !next.city, niche: !next.niche };
    if (missing.city || missing.niche) {
      next.proposedNiche = missing.niche ? startingNiche(offer).niche : null;
      await saveKnown(msg.senderId, next);
      // the model's wording is used only when it offers the same starting point the agent will take
      const ask = u.ask && (!missing.niche || u.ask.toLowerCase().includes(next.proposedNiche!.toLowerCase())) ? u.ask : null;
      return reply("clarify", ask ?? askFallback(missing, next, Math.floor(Date.now() / 1000)), intake({ ...next, niche: next.niche ?? next.proposedNiche }));
    }

    if (needsPlan(next.niche!, next.city!) && !u.filter) {
      const p = await plannedJob({ offer: offer ?? "website", offerText: next.offerText ?? defaultOfferText(offer ?? "website"), niche: next.niche!, city: next.city! });
      await saveKnown(msg.senderId, { ...next, offer: offer ?? "website", offerText: next.offerText ?? "websites", niche: p.plan.label, city: listWords(p.plan.cities.map((c) => c.replace(/,.*$/, "").trim())), proposedNiche: null });
      return exec(p.job, msg, started);
    }
    await saveKnown(msg.senderId, { ...next, offer: offer ?? "website", offerText: next.offerText ?? "websites", proposedNiche: null });
    return exec(await upfront(searchJob({ offer, offerText: next.offerText, niche: next.niche!, city: next.city!, count: u.count ?? 5, filter: u.filter, assumedOffer: !offer })), msg, started);
  } catch (e) {
    if (e instanceof PlacesError && e.code === "quota")
      return reply("error", QUOTA_TEXT);
    if (e instanceof PlacesError && e.code === "timeout")
      return reply("error", "Google Maps answered too slowly just now. Please send the same request again.");
    console.error("agent message failed", (e as Error)?.message);
    return reply("error", "Something went wrong on my side while searching. Please send the request again in a moment.");
  }
}

// What someone who describes themselves probably sells ("full stack dev", "web designer", "SEO consultant").
function sellerOffer(text: string): Offer | null {
  const t = text.toLowerCase();
  if (/\bseo\b|search engine|google rank/.test(t)) return "seo";
  if (/\b(booking|scheduling)\b/.test(t)) return "booking";
  if (/\breviews?\b|reputation/.test(t)) return "reviews";
  if (/\b(full[\s-]?stack|front[\s-]?end|web|website|wordpress|webflow|shopify|designer|developer|dev|freelanc|agency|studio)\b/.test(t)) return "website";
  return null;
}

async function moreTurn(msg: AgentMessage, started: number, exec: Exec): Promise<TurnResult> {
  const s = await latestSearch(msg.senderId).catch(() => null);
  if (!s) return { kind: "clarify", text: `I don't have a recent search for you yet. Tell me what you sell and where, like "${EXAMPLE}".`, elapsedMs: Date.now() - started };
  return exec({ to: "scout", job: { op: "more" }, say: `It is getting the next ${md(s.niche)} in ${md(s.city)}.` }, msg, started);
}
