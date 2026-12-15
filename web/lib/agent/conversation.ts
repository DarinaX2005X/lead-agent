// The conversation with one sender: what is already established (what they sell, which businesses,
// which city) and what this message adds. A partial message ("i build websites but can't find clients",
// "Phoenix", "yes", "what about Tucson", "only ones without a website") is read together with it, so the
// agent asks only for what is still missing, in one short line, or just runs the search.
import "server-only";
import { db } from "@/lib/db";
import { chatJson } from "@/lib/llm";
import { OFFERS, type Offer } from "@/lib/contracts";
import { defaultOfferText, parseRequest } from "@/lib/leads/parse";
import type { StoredSearch } from "@/lib/leads/search";

export type Known = {
  offer: Offer | null;
  offerText: string | null;
  niche: string | null;
  city: string | null;
  proposedNiche: string | null;
};

export const FILTERS = ["no_website", "no_online_booking", "low_rating", "not_mobile", "old_site"] as const;
export type Filter = (typeof FILTERS)[number];

export type Understood = {
  intent: "search" | "more" | "status" | "help" | "confirm" | "other";
  offer: Offer | null;
  offerText: string | null;
  niche: string | null;
  city: string | null;
  count: number | null;
  filter: Filter | null;
  ask: string | null; // the model's own wording for the one missing piece, checked before use
};

// ---------- state ----------

export async function loadKnown(senderId: string, latest: StoredSearch | null): Promise<Known> {
  const rows = (await db()`
    select offer, offer_text, niche, city, proposed_niche from conversations
    where sender_id = ${senderId} and updated_at > now() - interval '6 hours'`.catch(() => [])) as {
    offer: Offer | null;
    offer_text: string | null;
    niche: string | null;
    city: string | null;
    proposed_niche: string | null;
  }[];
  const r = rows[0];
  if (r) return { offer: r.offer, offerText: r.offer_text, niche: r.niche, city: r.city, proposedNiche: r.proposed_niche };
  if (latest) return { offer: latest.offer, offerText: latest.offer_text, niche: latest.niche, city: latest.city, proposedNiche: null };
  return { offer: null, offerText: null, niche: null, city: null, proposedNiche: null };
}

export async function saveKnown(senderId: string, k: Known): Promise<void> {
  await db()`
    insert into conversations (sender_id, offer, offer_text, niche, city, proposed_niche, updated_at)
    values (${senderId}, ${k.offer}, ${k.offerText}, ${k.niche}, ${k.city}, ${k.proposedNiche}, now())
    on conflict (sender_id) do update set offer = excluded.offer, offer_text = excluded.offer_text, niche = excluded.niche,
      city = excluded.city, proposed_niche = excluded.proposed_niche, updated_at = now()`.catch(() => {});
}

// ---------- reading one message with what is known ----------

const SYSTEM = `You read one chat message sent to Frontage, an agent that finds local businesses whose websites let them down, for freelancers and small agencies who sell web work to them.
You also get what the conversation has already established. Return ONLY a JSON object:
{"intent": "search"|"more"|"status"|"help"|"confirm"|"other", "offer": "website"|"seo"|"booking"|"reviews"|"other"|null, "offerText": string|null, "niche": string|null, "city": string|null, "count": number|null, "filter": "no_website"|"no_online_booking"|"low_rating"|"not_mobile"|"old_site"|null, "ask": string|null}
Rules:
- Fill offer, offerText, niche, city, count and filter ONLY from what THIS message says. Never copy the established values and never guess.
- offer: what the sender sells. Building websites, web design, full-stack or web development for companies, landing pages -> "website". SEO, Google ranking, Google Business profile -> "seo". Booking or scheduling -> "booking". Reviews or reputation -> "reviews". offerText: their own short words for it, e.g. "websites".
- niche: the kind of business, plural, lowercase, e.g. "plumbers", "dentists", "hair salons". city: as written, with state or country if given. A message that is only a place name ("Phoenix", "in Austin TX") is a city.
- filter: "only the ones without a website" -> "no_website"; without online booking -> "no_online_booking"; bad or low ratings -> "low_rating"; not mobile friendly -> "not_mobile"; outdated or old sites -> "old_site".
- intent: "search" when the message is about finding clients or businesses, or gives any of offer, niche, city or filter (also "what about Tucson", "try dentists instead", "I build websites but can't find clients"). "more" for more results from the same search. "status" for how their pitches are doing. "confirm" for agreeing to a suggestion ("yes", "ok", "sure", "go ahead", "start there", "sounds good"). "help" only for a greeting or a question about what the agent can do. Otherwise "other".
- ask: combine this message with what is established. If the city or the kind of business is still unknown, write ONE short natural question for what is missing, at most 28 words, as a capable colleague would say it in chat: no exclamation marks, no lists of examples, no numbers, no claims about any business. If the kind of business is unknown, offer to start with exactly the given "startWith" business, giving its reason in your own words; never suggest a different one. If nothing is missing, null.`;

const VAGUE = /^(?:an?\s+|the\s+)?(?:another|different|other|new|next|nearby|neighbou?ring|some\s+other|same)\b|^(?:somewhere|elsewhere|anywhere|any|city|town|place|area|businesses?|kind|type|niche|industry)\b/i;

const clean = (s: unknown, max: number): string | null => (typeof s === "string" && s.trim() && s.trim().length <= max ? s.trim() : null);

export async function understand(text: string, known: Known, timeoutMs = 3500): Promise<Understood> {
  try {
    // the offer this message itself names decides where to start; else what was established
    const guessOffer = (OFFERS.find((o) => new RegExp(`\\b${o}`, "i").test(text)) as Offer | undefined) ?? known.offer ?? "website";
    const start = startingNiche(guessOffer);
    const raw = await chatJson<Record<string, unknown>>({
      system: SYSTEM,
      user: `Established so far: ${JSON.stringify({ sells: known.offerText ?? known.offer, kindOfBusiness: known.niche, city: known.city })}\nstartWith: ${JSON.stringify({ business: start.niche, reason: start.why })}\nMessage: """${text.slice(0, 800)}"""`,
      maxTokens: 220,
      timeoutMs,
    });
    const intent = ["search", "more", "status", "help", "confirm", "other"].includes(String(raw.intent)) ? (raw.intent as Understood["intent"]) : "other";
    const offer = (OFFERS as readonly string[]).includes(String(raw.offer)) ? (raw.offer as Offer) : null;
    const ask = clean(raw.ask, 220);
    // the model sometimes repeats what is already known as if the message said it; only new values count
    const same = (a: string | null, b: string | null) => Boolean(a && b && a.toLowerCase().replace(/,.*$/, "") === b.toLowerCase().replace(/,.*$/, ""));
    // "another city", "a different kind of business", "somewhere else" name nothing: the follow-up asks which
    const vague = (v: string | null) => (v && VAGUE.test(v) ? null : v);
    // the model sometimes keeps the verb ("find plumbers"): the kind of business is what follows it
    const niche = vague(clean(raw.niche, 50)?.toLowerCase().replace(/^(?:please\s+)?(?:find|search(?:\s+for)?|look(?:ing)?\s+for|get|show(?:\s+me)?|need|want)\s+(?:me\s+)?(?:some\s+)?/, "").trim() || null);
    const city = vague(clean(raw.city, 60));
    const ruleFilter = filterFromText(text);
    return {
      intent: ruleFilter && intent === "other" ? "search" : intent,
      offer,
      // their own short words ("websites", "SEO"); a long phrase reads badly in "could use …"
      offerText: (() => {
        const t = clean(raw.offerText, 30);
        const v = t?.replace(/\bweb sites?\b/i, "websites") ?? null;
        // what they sell, not who they are: "full stack dev" or "web designer" reads badly in "could use …"
        return v && v.split(/\s+/).length <= 3 && !/\b(build|make|do|for)\b/i.test(v) && !/\b(dev|devs|developers?|designers?|engineers?|freelancers?|agency|consultants?|studio|full[\s-]?stack)\b/i.test(v) ? v : null;
      })(),
      niche: niche && !(same(niche, known.niche) && !text.toLowerCase().includes(niche)) ? niche : null,
      city: city && !(same(city, known.city) && !text.toLowerCase().includes(city.toLowerCase().replace(/,.*$/, ""))) ? city : null,
      // a number of leads only when the message has a figure in it ("show me 8")
      count: /\b\d{1,2}\b/.test(text) && Number.isFinite(Number(raw.count)) && Number(raw.count) > 0 ? Math.min(10, Math.round(Number(raw.count))) : null,
      // narrowing only when the words say it: the model reads "plumbers who need one" as "without a website"
      filter: ruleFilter,
      // a question with no figures and no exclamation, or nothing
      ask: ask && ask.includes("?") && !/\d|!/.test(ask) && ask.split(/\s+/).length <= 32 ? ask : null,
    };
  } catch {
    // the model is unavailable: the rule-based reader of lib/leads
    const r = await parseRequest(text);
    const filter = filterFromText(text);
    if (filter) return { intent: "search", offer: null, offerText: null, niche: null, city: null, count: null, filter, ask: null };
    if (r.intent === "search") return { intent: "search", offer: r.offer, offerText: r.offerText, niche: r.niche, city: r.city, count: r.count, filter: null, ask: null };
    if (r.intent === "clarify") return { intent: "search", offer: r.partial.offer ?? null, offerText: r.partial.offerText ?? null, niche: r.partial.niche ?? null, city: r.partial.city ?? null, count: null, filter: null, ask: null };
    if (r.intent === "more" || r.intent === "status" || r.intent === "help") return { intent: r.intent, offer: null, offerText: null, niche: null, city: null, count: null, filter: null, ask: null };
    return { intent: "other", offer: null, offerText: null, niche: null, city: null, count: null, filter: null, ask: null };
  }
}

// Narrowing requests are read by rules as well, so they never depend on the model's mood.
export function filterFromText(text: string): Filter | null {
  const t = text.toLowerCase();
  if (/\b(without|no|don'?t have|do not have|lack(ing)?|missing)\s+(an?\s+)?(web\s?site|site)s?\b/.test(t)) return "no_website";
  if (/\b(without|no|don'?t have|do not have)\s+(an?\s+)?(online\s+)?(booking|scheduling|appointments?)\b/.test(t)) return "no_online_booking";
  if (/\b(low|bad|poor|weak)\s+(google\s+)?(rating|reviews?)\b/.test(t)) return "low_rating";
  if (/\bnot\s+(mobile|phone)[\s-]?(friendly|ready)|\bnot built for phones\b/.test(t)) return "not_mobile";
  if (/\b(old|outdated|dated|ancient)\s+(web\s?)?sites?\b/.test(t)) return "old_site";
  return null;
}

// What to start with when the kind of business is missing: where that offer usually has the most need.
export function startingNiche(offer: Offer | null): { niche: string; why: string } {
  switch (offer) {
    case "seo":
      return { niche: "dentists", why: "dentists compete hard on Google search" };
    case "booking":
      return { niche: "hair salons", why: "salons that still book by phone lose evening bookings" };
    case "reviews":
      return { niche: "restaurants", why: "restaurants live and die by their ratings" };
    default:
      return { niche: "plumbers", why: "trades like plumbers, roofers and HVAC usually have the weakest sites" };
  }
}

// Plain questions for the missing piece when the model's wording is not usable; a few variants so the
// same question is not repeated word for word.
export function askFallback(missing: { city: boolean; niche: boolean }, k: Known, seed: number): string {
  const sells = k.offerText ?? (k.offer ? defaultOfferText(k.offer) : null);
  const start = startingNiche(k.offer);
  const pick = (xs: string[]) => xs[seed % xs.length];
  if (missing.city && missing.niche)
    return pick([
      `Which city are you in? ${cap(start.why)}, so I can start with ${start.niche} there.`,
      `Where are you based? I'd start with ${start.niche}: ${start.why}.`,
      `Which city should I look in? ${cap(start.why)}, so ${start.niche} are a good place to start.`,
    ]);
  if (missing.city)
    return pick([`Which city should I look for ${k.niche} in?`, `Where should I look for ${k.niche}?`, `Which city are your ${k.niche} in?`]);
  return pick([
    `What kind of business should I look at in ${k.city}${sells ? ` for ${sells}` : ""}? ${cap(start.why)}, so I can start with ${start.niche}.`,
    `Which businesses in ${k.city} should I check? I'd start with ${start.niche}: ${start.why}.`,
  ]);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
