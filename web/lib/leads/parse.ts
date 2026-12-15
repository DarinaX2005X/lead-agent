// Turns a chat message into a ParsedRequest. Short commands are matched by rules (no model call);
// free-form lead requests go to ASI:One for extraction, with a rule-based fallback if it fails.
import "server-only";
import { OFFERS, type Offer, type ParsedRequest } from "@/lib/contracts";
import { chatJson } from "@/lib/llm";

const SYSTEM = `You read one chat message sent to a lead-finding agent used by freelancers and small agencies that sell services to local businesses.
Return ONLY a JSON object with these keys:
- "intent": "search" (find businesses), "more" (show more results from the previous search), "pitch" (make a pitch for a numbered lead), "status" (how are my pitches / did anyone open them), "help" (what can you do, hi, hello), or "unclear".
- "offer": what the user sells, one of "website" (web design, new site, redesign, landing page), "seo" (SEO, Google ranking, local search, Google Business profile), "booking" (online booking, scheduling, appointments), "reviews" (reputation, getting more reviews), "other"; null if not said.
- "offerText": the user's own short words for what they sell, e.g. "websites", "SEO", "online booking"; null if not said.
- "niche": the kind of business, plural, lowercase, e.g. "plumbers", "dentists", "hair salons"; null if not said.
- "city": city with state or country if given, e.g. "Phoenix, AZ"; null if not said.
- "count": number of businesses asked for, or null.
- "leadNumber": for intent "pitch", the lead number, else null.
Do not guess a city or niche that is not in the message.`;

type Raw = {
  intent?: string;
  offer?: string | null;
  offerText?: string | null;
  niche?: string | null;
  city?: string | null;
  count?: number | null;
  leadNumber?: number | null;
};

const OFFER_WORDS: [Offer, RegExp][] = [
  ["seo", /\bseo\b|search engine|rank(ing)? on google|google (business|maps) (profile|listing)|local search/i],
  ["booking", /book(ing)?s?\b|schedul|appointment/i],
  ["reviews", /reviews?|reputation/i],
  ["website", /web ?sites?|web design|redesign|landing page|sites?\b/i],
];

export function quickParse(text: string): ParsedRequest | null {
  const t = text.trim().toLowerCase();
  const pitch =
    t.match(/\b(pitch|proof page)\b[^0-9#]{0,30}(?:#|number |no\.? ?|lead )\s*(\d{1,2})\b/) ??
    t.match(/\b(pitch)\s+(\d{1,2})\s*$/) ??
    t.match(/^#\s*(\d{1,2})$/);
  if (pitch) return { intent: "pitch", leadNumber: Number(pitch[pitch.length - 1]) };
  if (/^(more|show more|next|more (leads|results|please)|give me more)\b/.test(t)) return { intent: "more" };
  if (/how are my pitches|my pitches|pitch status|did (they|anyone) (open|see|read)/.test(t)) return { intent: "status" };
  if (/^(hi|hello|hey|help|start|what can you do|who are you)\W*$/.test(t)) return { intent: "help" };
  return null;
}

function offerFrom(raw: string | null | undefined, text: string): Offer | null {
  if (raw && (OFFERS as readonly string[]).includes(raw)) return raw as Offer;
  for (const [offer, re] of OFFER_WORDS) if (re.test(text)) return offer;
  return null;
}

export async function parseRequest(text: string): Promise<ParsedRequest> {
  const quick = quickParse(text);
  if (quick) return quick;
  let raw: Raw | null = null;
  try {
    raw = await chatJson<Raw>({ system: SYSTEM, user: text.slice(0, 800), maxTokens: 160, timeoutMs: 5000 });
  } catch {
    raw = fallbackParse(text);
  }
  const intent = raw?.intent;
  if (intent === "more") return { intent: "more" };
  if (intent === "status") return { intent: "status" };
  if (intent === "help") return { intent: "help" };
  if (intent === "pitch" && raw?.leadNumber) return { intent: "pitch", leadNumber: Number(raw.leadNumber) };
  const offer = offerFrom(raw?.offer, text);
  const niche = raw?.niche?.trim().replace(/^(?:find|search(?:\s+for)?|look(?:ing)?\s+for|show(?:\s+me)?)\s+/i, "") || null;
  // "Austin with no website", "Phoenix that need a new website": the city is the place, not what follows it
  const city = raw?.city?.trim().replace(/\s+(?:with|without|that|who|whose|which|needing|in need)\b.*$/i, "").trim() || null;
  if (!niche || !city) {
    const missing = [...(niche ? [] : (["niche"] as const)), ...(city ? [] : (["city"] as const))];
    return { intent: "clarify", missing: [...missing], partial: { ...(offer ? { offer } : {}), ...(niche ? { niche } : {}), ...(city ? { city } : {}) } };
  }
  const count = Math.min(Math.max(Number(raw?.count) || 5, 1), 10);
  return {
    intent: "search",
    offer: offer ?? "website",
    offerText: raw?.offerText?.trim() || (offer ? defaultOfferText(offer) : "websites"),
    niche,
    city,
    count,
  };
}

export function defaultOfferText(offer: Offer): string {
  return { website: "websites", seo: "SEO", booking: "online booking", reviews: "review management", other: "your service" }[offer];
}

// Used only when the model is unavailable: "<niche> in <city>" patterns.
function fallbackParse(text: string): Raw {
  const m = text.match(/(?:find|show|get|list)?\s*(?:me\s+)?(?:some\s+)?([a-z][a-z\s&'-]{2,40}?)\s+(?:in|near|around)\s+([A-Z][\w\s.,'-]{1,40})/i);
  return { intent: m ? "search" : "unclear", niche: m?.[1]?.trim() ?? null, city: m?.[2]?.replace(/\s+(who|that|which)\b.*$/i, "").trim() ?? null };
}
