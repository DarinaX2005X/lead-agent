// Content for the could-be page and the email, from the business's OWN site (never invented):
// the site's visible text -> asi1-mini -> tagline, services and a call to action, each checked against
// the source text before it is kept. The email is a fixed template filled with measured facts.
import "server-only";
import type { Offer } from "@/lib/contracts";
import { chatJson } from "@/lib/llm";
import type { Reading } from "@/lib/pitch/readings";

export type Makeover = { tagline: string | null; services: string[]; cta: string | null };

const ENTITIES: Record<string, string> = { amp: "&", nbsp: " ", quot: '"', apos: "'", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", ndash: "–", mdash: "—", copy: "©", reg: "®", trade: "™", hellip: "…", lt: "<", gt: ">" };

export function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

// The words a visitor can read on the homepage, in reading order, one block per line.
export function siteText(html: string, max = 5000): string {
  const desc = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{10,300})/i)?.[1] ?? "";
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  const body = html
    .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<\/?(p|div|li|h[1-6]|br|tr|section|article|header|footer|nav|a|button|span|td)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const raw of [decode(title), decode(desc), ...decode(body).split("\n")]) {
    const l = raw.replace(/\s+/g, " ").trim();
    if (l.length < 3 || l.length > 400 || seen.has(l.toLowerCase())) continue;
    seen.add(l.toLowerCase());
    lines.push(l);
  }
  return lines.join("\n").slice(0, max);
}

const STOP = new Set("with your from that this have will they their them than then into over also just more most very such only what when where which while about after before every other some these those does done each here there were been being"
  .split(" "));
const words = (s: string) => (s.toLowerCase().match(/[a-zÀ-ɏ]{4,}/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.slice(0, 5));

function grounded(candidate: string, sourceStems: Set<string>, need: number): boolean {
  const w = words(candidate);
  if (!w.length) return false;
  return w.filter((x) => sourceStems.has(x)).length / w.length >= need;
}

const SYSTEM = `You turn a local business's own homepage text into the content of a clean mobile page for that business.
Use ONLY what the homepage text says. Return ONLY JSON: {"tagline": string|null, "services": string[], "cta": string|null}
- tagline: one line of at most 80 characters saying what the business does and where, in the site's own words. Never add facts that are not in the text: no years, awards, "family-owned", "best", "trusted", prices or guarantees unless the text says them. null if the text does not say what they do.
- services: 3 to 8 services or products the text actually names, each 1 to 5 words, sentence case. [] if none are named. Never list generic items the text does not mention.
- cta: the label of the main button, 2 to 4 words, for how this business takes customers, e.g. "Book a visit", "Request an estimate", "Order online", "Book a table", "Book an appointment". Say "free" only if the text offers something free. null if unsure.`;

export async function extractMakeover(html: string | null, timeoutMs: number): Promise<Makeover | null> {
  if (!html) return null;
  const text = siteText(html);
  if (text.length < 80) return null;
  const stems = new Set(words(text));
  const fallbackTagline = (() => {
    const d = decode(html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{20,160})["']/i)?.[1] ?? "").trim();
    return d && d.length <= 110 ? d : null;
  })();
  try {
    const out = await chatJson<{ tagline?: unknown; services?: unknown; cta?: unknown }>({
      system: SYSTEM,
      user: `Homepage text:\n"""\n${text}\n"""`,
      maxTokens: 260,
      timeoutMs,
    });
    const tagline = typeof out.tagline === "string" && out.tagline.length <= 100 && grounded(out.tagline, stems, 0.6) ? out.tagline.trim() : fallbackTagline;
    const services = Array.isArray(out.services)
      ? [...new Set(out.services.filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter((s) => s.length >= 3 && s.length <= 48 && grounded(s, stems, 0.5)))].slice(0, 8)
      : [];
    let cta = typeof out.cta === "string" && out.cta.length <= 32 && out.cta.split(/\s+/).length <= 5 ? out.cta.trim() : null;
    if (cta && /\bfree\b/i.test(cta) && !/\bfree\b/i.test(text)) cta = cta.replace(/\s*\bfree\b/i, "");
    return { tagline, services, cta };
  } catch {
    return fallbackTagline ? { tagline: fallbackTagline, services: [], cta: null } : null;
  }
}

const BOOKING_HOSTS = /calendly\.com|acuityscheduling\.com|squareup\.com\/appointments|square\.site|housecallpro\.com|servicetitan\.com|getjobber\.com|booksy\.com|vagaro\.com|fresha\.com|mindbodyonline\.com|setmore\.com|simplybook\.me|zocdoc\.com|opentable\.com|resy\.com|schedulicity\.com|toasttab\.com/i;

// A booking link on the business's own homepage: a known booking service, or a link labelled "Book…".
export function findBookingUrl(html: string | null, pageUrl: string): string | null {
  if (!html) return null;
  const links = [...html.matchAll(/<a\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)];
  const pick =
    links.find((m) => BOOKING_HOSTS.test(m[1])) ??
    links.find((m) => /\b(book|schedule|appointment|reserve|reservation)\w*/i.test(m[2].replace(/<[^>]+>/g, " ")));
  if (!pick) return null;
  try {
    const u = new URL(decode(pick[1]), pageUrl);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

export type Signer = { name: string | null; contact: string | null };

export function writeEmail(args: {
  businessName: string;
  host: string | null;
  link: string;
  opener: string | null;
  readings: Reading[];
  kind: "site" | "no_site" | "unseen";
  offer: Offer;
  hasServices: boolean;
  listing?: boolean; // a Google listing stands behind the business
  signer: Signer;
}): { subject: string; body: string } {
  const { businessName: name, link, readings, signer } = args;
  const top = readings[0];
  const filled =
    args.kind === "site" ? (args.listing === false ? "your own words and photos" : "your own words and photos, and your Google reviews") : args.hasServices ? "your own services, hours and Google reviews" : "your own details and reviews from Google";
  const lines: string[] = [`Hi ${name.replace(/^the\s+/i, "")} team,`, ""];
  if (args.kind === "no_site") {
    if (args.opener) lines.push(args.opener, "");
    lines.push(`I couldn't find a website for ${name}, so I made a preview of one from your Google listing: your hours, your reviews and a button to call you. Here it is on a phone:`, link, "");
  } else if (args.kind === "unseen") {
    if (args.opener) lines.push(args.opener, "");
    lines.push(`I put together a preview of a new mobile site for ${name}, filled with ${filled}:`, link, "");
  } else {
    lines.push(
      args.opener ??
        (top
          ? `I looked at ${args.host ?? "your site"} on a phone and noticed one thing: ${top.title.charAt(0).toLowerCase() + top.title.slice(1)}.`
          : `I looked at ${args.host ?? "your site"} on a phone and sketched how it could look rebuilt.`),
      "",
    );
    lines.push(`I opened your site in Chrome on a phone and put it next to the same business rebuilt with ${filled}. You can see both side by side here:`, link, "");
    if (top?.fact) lines.push(`What stood out: ${top.fact} ${top.meaning}`, "");
  }
  lines.push(`If you like it, tap “I want this” on the page or just reply to this email, and I'll tell you what it would take.`, "", "Best,");
  if (signer.name) lines.push(signer.name);
  if (signer.contact) lines.push(signer.contact);
  const subject = args.kind === "no_site" ? `A website for ${name}` : args.kind === "unseen" ? `A new mobile site for ${name}` : `${name}: your site on a phone`;
  return { subject, body: lines.join("\n").trim() };
}
