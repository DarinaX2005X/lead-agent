// Where a designer can reach a business: only what the business itself published. Its Google phone comes live
// from its Google listing (never stored); from its own website (the home page, then its contact page)
// come a published tel: link, a business email, a contact form, and its Instagram, Facebook, LinkedIn and WhatsApp. Emails are
// never guessed, and nothing is taken from third-party sites.
// Pure parts (contactsFromPage, rankChannels, describe) have no I/O and are unit-tested.
import { fetchPage, type PageFetch } from "@/lib/safe-fetch";

// listing: only the business's Google Maps listing (its phone is shown there), for a search kept from earlier
export type ChannelKind = "email" | "form" | "whatsapp" | "instagram" | "facebook" | "linkedin" | "phone" | "listing";
export type Channel = { kind: ChannelKind; value: string; url: string | null };
// Stored with a lead and a pitch: what the site published (a listing phone is added live, see withPhone)
// later: the site's contact page, not read yet (the list went out first); finishContacts reads it.
export type Contacts = { channels: Channel[]; checked: string[]; later?: string | null };

const ORDER: ChannelKind[] = ["email", "form", "whatsapp", "instagram", "facebook", "linkedin", "phone", "listing"];
export const DIRECT: ReadonlySet<ChannelKind> = new Set(["email", "form", "whatsapp", "instagram", "facebook", "linkedin"]);

// addresses that belong to the site's builder, a plugin or an example, not to the business
const VENDOR_MAIL = /(@|\.)(example\.(com|org)|sentry\.io|wixpress\.com|wix\.com|godaddy\.com|squarespace\.com|wordpress\.(com|org)|domain\.com|email\.com|yourdomain\.|yoursite\.|sentry-next\.wixpress\.com)$/i;
const VENDOR_SOCIAL = /^(wix|wordpress|squarespace|godaddy|elementor|shopify|themeforest|envato|weebly|hubspot|wpengine|yoast|facebook|instagram|linkedin|meta|sharer|tr|plugins|dialog|share|intent|explore|p|reel|reels|stories|watch|groups|events|login|home\.php|profile\.php|pages)$/i;

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&#64;|&#x40;/gi, "@")
    .replace(/&#46;|&#x2e;/gi, ".")
    .replace(/%40/g, "@");

function abs(href: string, base: string): URL | null {
  try {
    return new URL(decode(href.trim()), base);
  } catch {
    return null;
  }
}

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

// Only these characters are a handle; anything else (brackets, quotes, script) is not taken at all.
const HANDLE = /^[A-Za-z0-9._-]{1,64}$/;
export const EMAIL = /^[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})*\.[a-z]{2,24}$/;
const handle = (s: string | undefined) => {
  let h = s ?? "";
  try {
    h = decodeURIComponent(h);
  } catch {
    return null;
  }
  return HANDLE.test(h) && !/^\.+$/.test(h) ? h : null;
};
// A link we build ourselves from a checked value, never one copied from the page.
const safeUrl = (u: URL) => (/^https?:$/.test(u.protocol) ? `${u.origin}${u.pathname.replace(/[^A-Za-z0-9._~\/-]/g, (c) => encodeURIComponent(c))}` : null);

function socialOf(u: URL): Channel | null {
  const host = u.hostname.toLowerCase().replace(/^(www|m|web|business)\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  const first = handle(parts[0]) ?? "";
  if (/^(wa\.me|api\.whatsapp\.com|whatsapp\.com)$/.test(host) || u.protocol === "whatsapp:") {
    const digits = (host === "wa.me" ? (parts[0] ?? "") : (u.searchParams.get("phone") ?? "")).replace(/[^\d]/g, "");
    return digits.length >= 7 && digits.length <= 15 ? { kind: "whatsapp", value: `+${digits}`, url: `https://wa.me/${digits}` } : null;
  }
  if (host === "instagram.com" && first && !VENDOR_SOCIAL.test(first)) return { kind: "instagram", value: `@${first}`, url: `https://instagram.com/${first}` };
  const fbId = parts[2] && /^\d{5,20}$/.test(parts[2]) ? parts[2] : null;
  if ((host === "facebook.com" || host === "fb.com") && first === "people" && handle(parts[1]) && fbId)
    return { kind: "facebook", value: handle(parts[1])!, url: `https://facebook.com/people/${handle(parts[1])}/${fbId}` };
  if ((host === "facebook.com" || host === "fb.com") && first && first !== "people" && !VENDOR_SOCIAL.test(first) && !first.includes(".php"))
    return { kind: "facebook", value: first, url: `https://facebook.com/${first}` };
  const company = handle(parts[1]);
  if (host === "linkedin.com" && first === "company" && company) return { kind: "linkedin", value: company, url: `https://linkedin.com/company/${company}` };
  return null;
}

// The site's own channels from one page, plus the link to its contact page if it has one.
export function contactsFromPage(html: string, pageUrl: string): { channels: Channel[]; contactPage: string | null } {
  const out: Channel[] = [];
  const add = (c: Channel | null) => {
    if (c && !out.some((x) => x.kind === c.kind && x.value.toLowerCase() === c.value.toLowerCase())) out.push(c);
  };
  const body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
  // Use the published dial target, never an invoice number or digits extracted from prose.
  for (const m of body.matchAll(/<a\b[^>]*?\shref\s*=\s*["']tel:([^"']{1,48})["']/gi)) {
    const value = decode(m[1]).trim();
    if (!/^\+?[\d(). -]+$/.test(value)) continue;
    const digits = value.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15 || /^(\d)\1+$/.test(digits)) continue;
    add({ kind: "phone", value, url: "tel:" + (value.startsWith("+") ? "+" : "") + digits });
  }
  const siteHost = hostOf(pageUrl);
  let contactPage: string | null = null;
  let aboutPage: string | null = null;

  for (const m of body.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const href = m[1];
    const label = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
    if (/^mailto:/i.test(href)) {
      const email = decode(href.replace(/^mailto:/i, "").split("?")[0]).trim().toLowerCase();
      if (EMAIL.test(email) && !VENDOR_MAIL.test(email)) add({ kind: "email", value: email, url: `mailto:${email}` });
      continue;
    }
    const u = abs(href, pageUrl);
    if (!u) continue;
    if (/^https?:$|^whatsapp:$/.test(u.protocol)) add(socialOf(u));
    if (hostOf(u.href) === siteHost) {
      const where = `${u.pathname} ${label}`.toLowerCase();
      if (!contactPage && /contact|kontakt|контакт|связ|байланыс|get-in-touch|reach-us/.test(where)) contactPage = u.href.split("#")[0];
      else if (!aboutPage && /about|о-нас|о нас|о компании|biz-turaly/.test(where)) aboutPage = u.href.split("#")[0];
    }
  }
  // an address written out in the page's text (published by the business, not guessed)
  const text = body.replace(/<[^>]+>/g, " ");
  for (const m of decode(text).matchAll(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi)) {
    const email = m[0].toLowerCase();
    if (EMAIL.test(email) && !VENDOR_MAIL.test(email) && !/\.(png|jpe?g|gif|webp|svg)$/.test(email)) add({ kind: "email", value: email, url: `mailto:${email}` });
  }
  // a contact form: a form with a message box or both an email and a phone or name field, or a known form service
  const forms = [...body.matchAll(/<form\b[\s\S]*?<\/form>/gi)].map((f) => f[0]);
  const isContactForm = (f: string) =>
    !/role\s*=\s*["']search|type\s*=\s*["']search/i.test(f) &&
    (/<textarea/i.test(f) || (/type\s*=\s*["']email|name\s*=\s*["'][^"']*e-?mail/i.test(f) && /type\s*=\s*["']tel|name\s*=\s*["'][^"']*(phone|name|message)/i.test(f)));
  if (forms.some(isContactForm) || /wpcf7|wpforms|gform_wrapper|hbspt\.forms|jotform|typeform\.com|formspree\.io|wufoo|ninja-forms|elementor-form|fluentform/i.test(html))
    add({ kind: "form", value: "Contact form", url: abs(pageUrl, pageUrl) ? safeUrl(new URL(pageUrl)) : null });
  return { channels: fewPerKind(rankChannels(out)), contactPage: contactPage ?? aboutPage };
}

export function rankChannels(cs: Channel[]): Channel[] {
  const rank = (c: Channel) => ORDER.indexOf(c.kind);
  // a business email on the site's own domain before a generic mailbox
  return [...cs].sort((a, b) => rank(a) - rank(b));
}

// a site with six WhatsApp buttons (one per branch or manager) needs only the first; two emails at most
const fewPerKind = (cs: Channel[]) => cs.filter((c, i) => cs.slice(0, i).filter((x) => x.kind === c.kind).length < (c.kind === "email" ? 2 : 1)).slice(0, 6);

const merge = (a: Channel[], b: Channel[]) => rankChannels([...a, ...b.filter((c) => !a.some((x) => x.kind === c.kind && x.value.toLowerCase() === c.value.toLowerCase()))]);

// A listing whose "website" is the business's own social profile or WhatsApp is itself a channel.
export function channelFromListing(website: string | null): Channel | null {
  if (!website) return null;
  try {
    return socialOf(new URL(website));
  } catch {
    return null;
  }
}

// The home page already fetched; then, when it has no email or form, the contact page it links to.
export async function gatherContacts(
  site: { url: string; html: string | null } | null,
  listing: string | null,
  timeoutMs: number,
  fetcher: (url: string, timeoutMs: number) => Promise<PageFetch> = (u, t) => fetchPage(u, { timeoutMs: t, maxBytes: 1_500_000 }),
): Promise<Contacts> {
  const checked: string[] = [];
  let channels: Channel[] = [];
  const fromListing = channelFromListing(listing);
  if (fromListing) channels.push(fromListing);
  if (site?.html) {
    checked.push(site.url);
    const home = contactsFromPage(site.html, site.url);
    channels = merge(channels, home.channels);
    if (home.contactPage && !channels.some((c) => c.kind === "email" || c.kind === "form")) {
      // no time for a second page now: it is read after the answer has gone out
      if (timeoutMs < 800) return { channels: fewPerKind(rankChannels(channels)), checked, later: home.contactPage };
      const p = await fetcher(home.contactPage, timeoutMs).catch(() => null);
      if (p?.html && !p.error && (p.status ?? 200) < 400) {
        checked.push(home.contactPage);
        channels = merge(channels, contactsFromPage(p.html, p.finalUrl || home.contactPage).channels);
      }
    }
  }
  return { channels: fewPerKind(rankChannels(channels)), checked };
}

// The contact page that was left for later: read it and add what it publishes.
export async function finishContacts(
  c: Contacts,
  timeoutMs: number,
  fetcher: (url: string, timeoutMs: number) => Promise<PageFetch> = (u, t) => fetchPage(u, { timeoutMs: t, maxBytes: 1_500_000 }),
): Promise<Contacts> {
  if (!c.later) return c;
  const p = await fetcher(c.later, timeoutMs).catch(() => null);
  if (!p?.html || p.error || (p.status ?? 200) >= 400) return { channels: c.channels, checked: c.checked };
  return { channels: fewPerKind(merge(c.channels, contactsFromPage(p.html, p.finalUrl || c.later).channels)), checked: [...c.checked, c.later] };
}

// The phone from the listing, read live and never stored, added as the weakest channel.
export function withPhone(c: Contacts | null | undefined, phone: string | null): Channel[] {
  const cs = [...(c?.channels ?? [])];
  const clean = (phone ?? "").replace(/[^\d+\- ]/g, " ").replace(/\s+/g, " ").trim();
  if (/\d{5,}/.test(clean.replace(/\D/g, "")) && !cs.some((x) => x.kind === "phone")) cs.push({ kind: "phone", value: clean, url: `tel:${clean.replace(/[^\d+]/g, "")}` });
  return rankChannels(cs);
}

export const hasDirect = (cs: Channel[]) => cs.some((c) => DIRECT.has(c.kind));

const LABEL: Record<ChannelKind, string> = {
  email: "Email",
  form: "Contact form",
  whatsapp: "WhatsApp",
  instagram: "Instagram DM",
  facebook: "Facebook message",
  linkedin: "LinkedIn",
  phone: "Phone",
  listing: "Phone on their Google Maps listing",
};

// "Email: joe@acme.com" / "Contact form" / "Instagram DM: @acme"
export function channelLabel(c: Channel): string {
  return c.kind === "form" || c.kind === "listing" ? LABEL[c.kind] : `${LABEL[c.kind]}: ${c.value}`;
}

// Markdown can't be smuggled in through a value: every metacharacter is escaped.
const esc = (s: string) => s.replace(/([\\`*_{}\[\]()#+!<>|~])/g, "\\$1").replace(/[\r\n]+/g, " ");
const linkOk = (u: string | null) => Boolean(u && /^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._~\/%-]*$/.test(u));

// One line for chat: the best channel first, the others after it, links kept.
export function describe(cs: Channel[]): string {
  if (!cs.length) return "no public contact found";
  const md = (c: Channel) => (c.kind !== "phone" && c.kind !== "email" && linkOk(c.url) ? `[${esc(channelLabel(c))}](${c.url})` : esc(channelLabel(c)));
  const [best, ...rest] = cs;
  const weak = !hasDirect(cs) ? " (phone only: no email, form or social account found, so it is ranked lower)" : "";
  return `${md(best)}${rest.length ? ` · then ${rest.map(md).join(" · ")}` : ""}${weak}`;
}

// A short first message for the best channel, with the public proof page; the designer sends it.
export function outreachFor(c: Channel | null, a: { name: string; pageUrl: string; finding: string | null; signer: string | null; email: { subject: string; body: string } | null }): { channel: string; text: string } | null {
  if (!c) return null;
  if (c.kind === "email" && a.email) return { channel: `Email to ${c.value}`, text: `Subject: ${a.email.subject}\n\n${a.email.body}` };
  const finding = a.finding ? ` ${a.finding.replace(/\s+$/, "").replace(/([^.!?])$/, "$1.")}` : "";
  const sign = a.signer ? `\n\n${a.signer}` : "";
  const text =
    c.kind === "form" || c.kind === "email"
      ? `Hi ${a.name} team, I'm a web designer and I made a quick mock-up of how your website could look and work on a phone. You can see it next to your current site here: ${a.pageUrl}.${finding} If you like it, I'd be glad to talk about setting it up for you.${sign}`
      : `Hi! I'm a web designer and made a quick mock-up of how ${a.name}'s website could look on a phone: ${a.pageUrl}.${finding} Happy to set it up for you if you like it.${sign}`;
  return { channel: channelLabel(c), text };
}
