// The designer's profile (table designer_profiles): name, portfolio, starting price, usual timeline, their
// own payment link for deposits and an optional logo. Frontage asks for it once, when the first proof page
// is made, and the designer can change any part in chat ("set my price to $900"). Proof pages show it and
// the Closer agent uses the payment link. Every value is checked here before it is stored: plain text with
// bounded length, prices as whole dollars, addresses only https, with no credentials, no script schemes
// and no local or private hosts.
import "server-only";
import { db } from "@/lib/db";
import { allowedUrl } from "@/lib/safe-fetch";
import { setSigner } from "@/lib/pitch/store";

export type Profile = {
  name: string | null;
  portfolioUrl: string | null;
  priceFromUsd: number | null;
  timeline: string | null;
  paymentUrl: string | null;
  logoUrl: string | null;
  askedAt: string | null;
};

export type ProfilePatch = Partial<Omit<Profile, "askedAt">>;

const EMPTY: Profile = { name: null, portfolioUrl: null, priceFromUsd: null, timeline: null, paymentUrl: null, logoUrl: null, askedAt: null };

// ---------- checks (pure) ----------

export function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ")
    .replace(/[<>`*_[\]{}|#\\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return t ? t.slice(0, max).trim() : null;
}

// An https address a designer can stand behind: parsed, https, no user or password, a public host name.
export function httpsUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  let raw = v.trim().replace(/[).,;]+$/, "");
  if (!raw || raw.length > 300) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || !/\.[a-z]{2,}$/i.test(u.hostname)) return null;
  if (!allowedUrl(u)) return null; // localhost, private and reserved addresses
  const href = u.href;
  return href.length <= 300 && !/[\s"'<>`]/.test(href) ? href : null;
}

export function priceUsd(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseMoney(v) : NaN;
  return Number.isFinite(n) && n >= 1 && n <= 1_000_000 ? Math.round(n) : null;
}

function parseMoney(s: string): number {
  const m = s.replace(/,/g, "").match(/(-\s*)?(\d+(?:\.\d+)?)\s*(k)?/i);
  if (!m || m[1]) return NaN;
  return Number(m[2]) * (m[3] ? 1000 : 1);
}

// Fields from a card or an API body, each checked; a field that fails its check is reported, not stored.
export function checkPatch(o: Record<string, unknown>): { patch: ProfilePatch; rejected: string[] } {
  const patch: ProfilePatch = {};
  const rejected: string[] = [];
  const take = <K extends keyof ProfilePatch>(key: K, raw: unknown, check: (v: unknown) => ProfilePatch[K] | null, label: string) => {
    if (raw === undefined || raw === null || (typeof raw === "string" && !raw.trim())) return;
    const v = check(raw);
    if (v === null || v === undefined) rejected.push(label);
    else patch[key] = v;
  };
  take("name", o.name, (v) => cleanText(v, 80), "name");
  take("portfolioUrl", o.portfolio ?? o.portfolioUrl, httpsUrl, "portfolio link (it must start with https://)");
  take("priceFromUsd", o.price ?? o.priceFromUsd, priceUsd, "starting price (a dollar amount)");
  take("timeline", o.timeline, (v) => cleanText(v, 80), "timeline");
  take("paymentUrl", o.payment ?? o.paymentUrl, httpsUrl, "payment link (it must start with https://)");
  take("logoUrl", o.logo ?? o.logoUrl, httpsUrl, "logo link (it must start with https://)");
  return { patch, rejected };
}

// "set my price to $900", "my timeline is 2-3 weeks", "my portfolio is dana.studio", "payment link https://…",
// "my logo: https://…/logo.png", "remove my logo". Null when the message is not about the profile.
export function parseProfileText(text: string): { patch: Record<string, unknown>; clear: (keyof ProfilePatch)[] } | null {
  const t = text.trim();
  if (t.length > 400) return null;
  const patch: Record<string, unknown> = {};
  const clear: (keyof ProfilePatch)[] = [];
  const url = (s: string) => s.match(/\bhttps?:\/\/[^\s<>"']+|\b[\w-]+(?:\.[\w-]+)+(?:\/[^\s<>"']*)?/i)?.[0];
  const price = t.match(/\b(?:set\s+)?my\s+(?:starting\s+|base\s+)?(?:price|rate|fee)s?\s*(?:is|to|=|:|at|from|starts at)?\s*(?:from\s+)?\$?\s?([\d,.]+\s?k?)\b/i) ?? t.match(/\b(?:sites?|websites?|projects?)\s+(?:start|starting)\s+(?:at|from)\s+\$?\s?([\d,.]+\s?k?)\b/i);
  if (price) patch.price = price[1];
  const timeline = t.match(/\bmy\s+(?:usual\s+|typical\s+)?(?:timeline|turnaround|delivery time)\s*(?:is|to|=|:)?\s*([^.;\n]{2,60})/i);
  if (timeline) patch.timeline = timeline[1];
  // "my portfolio dana.studio", "my website is dana.studio" (a bare "my site x.com" could be a site to redesign)
  const portfolio = t.match(/\bmy\s+portfolio\s*(?:is|:|=|at|link is|link)?\s*(\S+)/i) ?? t.match(/\bmy\s+(?:own\s+)?(?:website|site|work)\s*(?:is|:|=|is at|lives at)\s*(\S+)/i);
  if (portfolio && url(portfolio[1])) patch.portfolio = url(portfolio[1]);
  const pay = t.match(/\b(?:my\s+)?(?:payment|deposit|invoice|stripe|paypal)\s+link\s*(?:is|:|=|to)?\s*(\S+)/i);
  if (pay && url(pay[1])) patch.payment = url(pay[1]);
  const logo = t.match(/\bmy\s+logo\s*(?:is|:|=|at)?\s*(\S+)/i);
  if (logo && url(logo[1])) patch.logo = url(logo[1]);
  for (const [word, key] of [["logo", "logoUrl"], ["payment link", "paymentUrl"], ["portfolio", "portfolioUrl"], ["price", "priceFromUsd"], ["timeline", "timeline"]] as const)
    if (new RegExp(`\\b(remove|delete|clear|drop)\\s+(?:my\\s+)?${word}\\b`, "i").test(t)) clear.push(key);
  return Object.keys(patch).length || clear.length ? { patch, clear } : null;
}

// ---------- storage ----------

export async function getProfile(senderId: string): Promise<Profile> {
  const rows = (await db()`
    select name, portfolio_url, price_from_usd, timeline, payment_url, logo_url, asked_at from designer_profiles where sender = ${senderId}`.catch(() => [])) as Record<string, unknown>[];
  const r = rows[0];
  if (!r) return { ...EMPTY };
  return {
    name: (r.name as string) ?? null,
    portfolioUrl: (r.portfolio_url as string) ?? null,
    priceFromUsd: r.price_from_usd == null ? null : Number(r.price_from_usd),
    timeline: (r.timeline as string) ?? null,
    paymentUrl: (r.payment_url as string) ?? null,
    logoUrl: (r.logo_url as string) ?? null,
    askedAt: r.asked_at ? new Date(r.asked_at as string).toISOString() : null,
  };
}

export async function saveProfile(senderId: string, patch: ProfilePatch, clear: (keyof ProfilePatch)[] = []): Promise<Profile> {
  const has = (k: keyof ProfilePatch) => k in patch;
  const c = (k: keyof ProfilePatch) => clear.includes(k);
  await db()`
    insert into designer_profiles (sender, name, portfolio_url, price_from_usd, timeline, payment_url, logo_url, asked_at)
    values (${senderId}, ${patch.name ?? null}, ${patch.portfolioUrl ?? null}, ${patch.priceFromUsd ?? null}, ${patch.timeline ?? null}, ${patch.paymentUrl ?? null}, ${patch.logoUrl ?? null}, now())
    on conflict (sender) do update set
      name = case when ${has("name")} then excluded.name else designer_profiles.name end,
      portfolio_url = case when ${c("portfolioUrl")} then null when ${has("portfolioUrl")} then excluded.portfolio_url else designer_profiles.portfolio_url end,
      price_from_usd = case when ${c("priceFromUsd")} then null when ${has("priceFromUsd")} then excluded.price_from_usd else designer_profiles.price_from_usd end,
      timeline = case when ${c("timeline")} then null when ${has("timeline")} then excluded.timeline else designer_profiles.timeline end,
      payment_url = case when ${c("paymentUrl")} then null when ${has("paymentUrl")} then excluded.payment_url else designer_profiles.payment_url end,
      logo_url = case when ${c("logoUrl")} then null when ${has("logoUrl")} then excluded.logo_url else designer_profiles.logo_url end,
      asked_at = coalesce(designer_profiles.asked_at, now()),
      updated_at = now()`;
  // the name also signs the proof pages and emails made before the profile existed
  if (patch.name) await setSigner(senderId, patch.name, null).catch(() => {});
  return getProfile(senderId);
}

// Asked once: true the first time (and records it), false afterwards.
export async function askOnce(senderId: string): Promise<boolean> {
  const rows = (await db()`
    insert into designer_profiles (sender, asked_at) values (${senderId}, now())
    on conflict (sender) do update set asked_at = now() where designer_profiles.asked_at is null
    returning sender`.catch(() => [])) as unknown[];
  return rows.length > 0;
}

// ---------- words for chat ----------

export function profileLines(p: Profile): string[] {
  return [
    `Name: ${p.name ?? "not set"}`,
    `Portfolio: ${p.portfolioUrl ?? "not set"}`,
    `Sites from: ${p.priceFromUsd ? `$${p.priceFromUsd.toLocaleString("en-US")}` : "not set"}`,
    `Usual timeline: ${p.timeline ?? "not set"}`,
    `Payment link for deposits: ${p.paymentUrl ?? "not set"}`,
    `Logo: ${p.logoUrl ? "set" : "not set"}`,
  ];
}

export const PROFILE_HINT = `You can change any of it in a sentence, like "set my price to $900", "my timeline is 2 weeks", "my portfolio is https://dana.studio" or "my payment link is https://buy.stripe.com/…".`;
