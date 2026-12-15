// Where a designer can reach a business: only what the business itself published. Its phone comes live
// from its Google listing (never stored); from its own website (the home page, then its contact page)
// come a business email, a contact form, and its Instagram, Facebook, LinkedIn and WhatsApp. Emails are
// never guessed, and nothing is taken from third-party sites.
// Pure parts (contactsFromPage, rankChannels, describe) have no I/O and are unit-tested.
import { fetchPage, type PageFetch } from "@/lib/safe-fetch";

export type ChannelKind = "email" | "form" | "whatsapp" | "instagram" | "facebook" | "linkedin" | "phone";
export type Channel = { kind: ChannelKind; value: string; url: string | null };
// Stored with a lead and a pitch: what the site published (the phone is added live, see withPhone)
export type Contacts = { channels: Channel[]; checked: string[] };

const ORDER: ChannelKind[] = ["email", "form", "whatsapp", "instagram", "facebook", "linkedin", "phone"];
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

function socialOf(u: URL): Channel | null {
  const host = u.hostname.toLowerCase().replace(/^(www|m|web|business)\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  const first = parts[0] ?? "";
  if (/^(wa\.me|api\.whatsapp\.com|whatsapp\.com)$/.test(host) || u.protocol === "whatsapp:") {
    const phone = (host === "wa.me" ? first : u.searchParams.get("phone") ?? "").replace(/[^\d+]/g, "");
    return phone.length >= 7 ? { kind: "whatsapp", value: phone.startsWith("+") ? phone : `+${phone}`, url: `https://wa.me/${phone.replace(/^\+/, "")}` } : null;
  }
  if (host === "instagram.com" && first && !VENDOR_SOCIAL.test(first)) return { kind: "instagram", value: `@${first}`, url: `https://instagram.com/${first}` };
  if ((host === "facebook.com" || host === "fb.com") && first && !VENDOR_SOCIAL.test(first) && !first.includes(".php"))
    return { kind: "facebook", value: first, url: `https://facebook.com/${first}` };
  if (host === "linkedin.com" && first === "company" && parts[1]) return { kind: "linkedin", value: parts[1], url: `https://linkedin.com/company/${parts[1]}` };
  return null;
}

// The site's own channels from one page, plus the link to its contact page if it has one.
export function contactsFromPage(html: string, pageUrl: string): { channels: Channel[]; contactPage: string | null } {
  const out: Channel[] = [];
  const add = (c: Channel | null) => {
    if (c && !out.some((x) => x.kind === c.kind && x.value.toLowerCase() === c.value.toLowerCase())) out.push(c);
  };
  const body = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
  const siteHost = hostOf(pageUrl);
  let contactPage: string | null = null;
  let aboutPage: string | null = null;

  for (const m of body.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
    const href = m[1];
    const label = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
    if (/^mailto:/i.test(href)) {
      const email = decode(href.replace(/^mailto:/i, "").split("?")[0]).trim().toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(email) && !VENDOR_MAIL.test(email)) add({ kind: "email", value: email, url: `mailto:${email}` });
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
    if (!VENDOR_MAIL.test(email) && !/\.(png|jpe?g|gif|webp|svg)$/.test(email)) add({ kind: "email", value: email, url: `mailto:${email}` });
  }
  // a contact form: a form with a message box or both an email and a phone or name field, or a known form service
  const forms = [...body.matchAll(/<form\b[\s\S]*?<\/form>/gi)].map((f) => f[0]);
  const isContactForm = (f: string) =>
    !/role\s*=\s*["']search|type\s*=\s*["']search/i.test(f) &&
    (/<textarea/i.test(f) || (/type\s*=\s*["']email|name\s*=\s*["'][^"']*e-?mail/i.test(f) && /type\s*=\s*["']tel|name\s*=\s*["'][^"']*(phone|name|message)/i.test(f)));
  if (forms.some(isContactForm) || /wpcf7|wpforms|gform_wrapper|hbspt\.forms|jotform|typeform\.com|formspree\.io|wufoo|ninja-forms|elementor-form|fluentform/i.test(html))
    add({ kind: "form", value: "Contact form", url: pageUrl.split("#")[0] });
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
    if (home.contactPage && !channels.some((c) => c.kind === "email" || c.kind === "form") && timeoutMs >= 800) {
      const p = await fetcher(home.contactPage, timeoutMs).catch(() => null);
      if (p?.html && !p.error && (p.status ?? 200) < 400) {
        checked.push(home.contactPage);
        channels = merge(channels, contactsFromPage(p.html, p.finalUrl || home.contactPage).channels);
      }
    }
  }
  return { channels: fewPerKind(rankChannels(channels)), checked };
}

// The phone from the listing, read live and never stored, added as the weakest channel.
export function withPhone(c: Contacts | null | undefined, phone: string | null): Channel[] {
  const cs = [...(c?.channels ?? [])];
  if (phone && !cs.some((x) => x.kind === "phone")) cs.push({ kind: "phone", value: phone, url: `tel:${phone.replace(/[^\d+]/g, "")}` });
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
};

// "Email: joe@acme.com" / "Contact form" / "Instagram DM: @acme"
export function channelLabel(c: Channel): string {
  return c.kind === "form" ? LABEL.form : `${LABEL[c.kind]}: ${c.value}`;
}

// One line for chat: the best channel first, the others after it, links kept.
export function describe(cs: Channel[]): string {
  if (!cs.length) return "no public contact found";
  const md = (c: Channel) => (c.url && c.kind !== "phone" && c.kind !== "email" ? `[${channelLabel(c)}](${c.url})` : channelLabel(c));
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
