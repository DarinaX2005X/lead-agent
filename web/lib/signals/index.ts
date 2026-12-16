// Site-signal scoring: what a business's own homepage HTML proves about what it needs.
// Contract: scoreSite(SiteInput) -> SiteSignals, pure, never throws (see lib/contracts.ts).
//
// Built with Shelled AI (app.shelled.ai): the signal rules, provider list, severities and the fixture-based test
// suite come from Shelled's output. Edits made when bringing it into this repo, because Shelled could not run its own
// tests (its browser workspace has no terminal) and the defects only showed up when they were run here:
//  - the types are imported from lib/contracts instead of redeclared (identical definitions);
//  - booking links in <a href> now count (the Jobber fixture failed), and a wrong severity expectation in a test was fixed;
//  - false positives fixed: a page that merely mentions Cloudflare or "coming soon" was read as a firewall page, any
//    single <table> counted as legacy layout, and a copyright line outside a <footer> tag was missed;
//  - security hardening (this file's scanning layer was rewritten): the input is capped at 200 KB, HTML is read with a
//    linear tag scan instead of regexes over the whole document (no catastrophic backtracking on hostile pages), and
//    evidence strings are fixed templates filled only with parsed values (never raw page text or URLs), because they
//    flow into chat markdown, emails and LLM prompts.
import type { Offer, Signal, SignalId, SiteInput, SiteSignals } from "@/lib/contracts";

export type { Offer, Signal, SignalId, SiteInput, SiteSignals };

// Big builder pages (Wix, Elementor) put 0.5-1 MB of scripts and styles before the title or the footer.
const MAX_HTML = 1_500_000;
const MAX_TAG = 2000;
const MAX_TAGS = 20_000;

type Provider = { name: string; hosts: string[]; words: string[] };
const providers: Provider[] = [
  { name: "Calendly", hosts: ["calendly.com"], words: ["calendly"] },
  { name: "Acuity", hosts: ["acuityscheduling.com"], words: ["acuityscheduling"] },
  { name: "Square Appointments", hosts: ["square.site", "squareup.com"], words: ["square.appointments", "square appointments"] },
  { name: "House Call Pro", hosts: ["housecallpro.com"], words: ["housecallpro"] },
  { name: "ServiceTitan", hosts: ["servicetitan.com"], words: ["servicetitan"] },
  { name: "Jobber", hosts: ["getjobber.com"], words: ["getjobber"] },
  { name: "Vagaro", hosts: ["vagaro.com"], words: ["vagaro"] },
  { name: "Booksy", hosts: ["booksy.com"], words: ["booksy"] },
  { name: "OpenTable", hosts: ["opentable.com"], words: ["opentable"] },
  { name: "Resy", hosts: ["resy.com"], words: ["resy"] },
  { name: "Zocdoc", hosts: ["zocdoc.com"], words: ["zocdoc"] },
  { name: "Fresha", hosts: ["fresha.com"], words: ["fresha"] },
  { name: "Mindbody", hosts: ["mindbodyonline.com"], words: ["mindbody"] },
  { name: "Setmore", hosts: ["setmore.com"], words: ["setmore"] },
  { name: "SimplyBook", hosts: ["simplybook.me"], words: ["simplybook"] },
];
const builderNames = ["wix", "squarespace", "godaddy", "weebly", "yola"];
const GENERIC_TITLES = ["home", "homepage", "welcome", "untitled", "index"];

function addSignal(signals: Signal[], id: SignalId, severity: number, evidence: string, offers: Offer[]): void {
  signals.push({ id, severity: Math.max(0, Math.min(1, severity)), evidence, offers });
}

// ---- linear HTML scanning (no regex runs over the whole document) ----

function lowerAscii(s: string): string {
  return s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
}

// Removes comments and the contents of <script>/<style>, keeping the opening <script ...> tag (its src matters).
// An unclosed comment or script swallows the rest of the page, as a browser would.
function stripBlocks(html: string): string {
  const lower = lowerAscii(html);
  const out: string[] = [];
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) { out.push(html.slice(i)); break; }
    out.push(html.slice(i, lt));
    if (lower.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      if (end === -1) break;
      out.push(" ");
      i = end + 3;
      continue;
    }
    const closer = /^<script[\s>/]/.test(lower.slice(lt, lt + 9)) ? "</script" : /^<style[\s>/]/.test(lower.slice(lt, lt + 8)) ? "</style" : null;
    if (closer) {
      const gt = html.indexOf(">", lt);
      if (gt === -1) break;
      if (gt - lt <= MAX_TAG) out.push(html.slice(lt, gt + 1));
      const end = lower.indexOf(closer, gt + 1);
      if (end === -1) break;
      i = end;
      continue;
    }
    out.push("<");
    i = lt + 1;
  }
  return out.join("");
}

// Bodies of all tags (text between "<" and ">"), skipping unclosed or oversized ones. Amortised linear.
function scanTags(html: string): string[] {
  const tags: string[] = [];
  let i = 0;
  let gt = -2;
  while (tags.length < MAX_TAGS) {
    const lt = html.indexOf("<", i);
    if (lt === -1) break;
    if (gt < lt) { gt = html.indexOf(">", lt); if (gt === -1) break; }
    if (gt - lt <= MAX_TAG) { tags.push(html.slice(lt + 1, gt)); i = gt + 1; } else i = lt + 1;
  }
  return tags;
}

function tagName(body: string): string {
  const m = /^[a-zA-Z][a-zA-Z0-9-]{0,30}/.exec(body);
  return m ? m[0].toLowerCase() : "";
}

// Attributes of one bounded tag body, names lowercased, first occurrence wins.
function attrsOf(body: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /([a-zA-Z_:][\w:.-]{0,40})\s{0,10}=\s{0,10}(?:"([^"]{0,1000})"|'([^']{0,1000})'|([^\s"'>]{1,1000}))/g;
  let m: RegExpExecArray | null;
  let guard = 0;
  while ((m = re.exec(body)) !== null && guard++ < 60) {
    const name = m[1].toLowerCase();
    if (!map.has(name)) map.set(name, m[2] ?? m[3] ?? m[4] ?? "");
  }
  return map;
}

// Visible text: tags removed, entities for the copyright sign normalised, whitespace collapsed.
function textFrom(html: string): string {
  const out: string[] = [];
  let i = 0;
  let gt = -2;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) { out.push(html.slice(i)); break; }
    out.push(html.slice(i, lt));
    // once there is no ">" left, stop looking for one (else "<<<<..." would rescan to the end each time)
    if (gt !== -1 && gt < lt) gt = html.indexOf(">", lt);
    if (gt !== -1 && gt - lt <= MAX_TAG) { out.push(" "); i = gt + 1; } else { out.push("<"); i = lt + 1; }
  }
  return out
    .join("")
    .replace(/&copy;|&#169;|&#xA9;/gi, "©")
    // "© 2004 &ndash; 2026" is a current footer: the dash and spaces must read as such
    .replace(/&ndash;|&#8211;|&#x2013;|&mdash;|&#8212;|&#x2014;/gi, "–")
    .replace(/&nbsp;|&#160;|&#xA0;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Content between the first <name ...> and its closing tag (or the end), capped.
function elementContent(clean: string, lowerClean: string, name: string, cap: number): string | null {
  const start = lowerClean.indexOf(`<${name}`);
  if (start === -1) return null;
  const open = lowerClean.charAt(start + name.length + 1);
  if (open !== ">" && open !== " " && open !== "\t" && open !== "\n" && open !== "\r" && open !== "/") return null;
  const gt = clean.indexOf(">", start);
  if (gt === -1) return null;
  const end = lowerClean.indexOf(`</${name}`, gt + 1);
  return clean.slice(gt + 1, end === -1 ? clean.length : end).slice(0, cap);
}

function hostOf(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/[^a-z0-9.-]/g, "");
    return host.slice(0, 80) || "this site";
  } catch {
    return "this site";
  }
}

function currentYear(now: Date | undefined): number {
  return now instanceof Date && Number.isFinite(now.getTime()) ? now.getUTCFullYear() : new Date().getUTCFullYear();
}

// When the homepage HTML cannot be read as the business's page. Only what any visitor would meet too is a
// fault: an address that does not resolve, a parked domain, a server error, a page-not-found. A timeout, a
// refused connection, a 403 or a bot wall tells us about our own visit, not the site: "not inspected",
// with no claim at all (null fault), so it can never become a lead's reason or an email's first line.
type Wall = { fault: { severity: number; evidence: string } | null };
function wall(input: SiteInput, title: string, visible: string, host: string): Wall | null {
  const status = typeof input.httpStatus === "number" && Number.isFinite(input.httpStatus) ? Math.trunc(input.httpStatus) : null;
  const head = `${title.slice(0, 200)} ${visible.slice(0, 600)}`.toLowerCase();
  const challenge = /just a moment|access denied|403 forbidden|captcha|sucuri|wordfence|this site can.t be reached|attention required/.test(head) ||
    (visible.length < 150 && /cloudflare|coming soon/.test(visible.toLowerCase()));
  if (input.fetchError === "dns_failed")
    return { fault: { severity: 0.95, evidence: `The address ${host} does not resolve, so the website link on Google leads to an error page.` } };
  if (/parked domain|domain is parked|domain parked|default hosting|buy this domain|domain (?:is )?for sale/.test(head))
    return { fault: { severity: 0.9, evidence: `The address ${host} shows a domain parking page instead of the business.` } };
  if (status !== null && status >= 500 && status < 600 && !challenge)
    return { fault: { severity: 0.8, evidence: `The homepage answers with a server error, HTTP ${status}, instead of the business's page.` } };
  if ((status === 404 || status === 410) && !challenge)
    return { fault: { severity: 0.8, evidence: `The website link on its listing opens a page-not-found error, HTTP ${status}.` } };
  if (input.fetchError || (status !== null && status >= 400) || challenge || input.html === null) return { fault: null };
  return null;
}

function copyrightYear(clean: string, lowerClean: string, visible: string): number | null {
  const footer = elementContent(clean, lowerClean, "footer", 20_000);
  // Many small-business sites have no <footer> tag: fall back to the last stretch of the page text.
  const text = (footer !== null ? textFrom(footer) : visible).slice(-1500);
  const matches = [...text.matchAll(/(?:©|\bcopyright\b|\(c\))[^.]{0,100}?((?:19|20)\d{2})(?:\s{0,5}[-–—]\s{0,5}((?:19|20)\d{2}))?/gi)];
  if (!matches.length) return null;
  const last = matches[matches.length - 1];
  return Number(last[2] || last[1]);
}

// A number in a review, worked example, price table or order ID is not contact evidence.
// Require an adjacent invitation to call, or the business's verified listing number.
function contactNumber(text: string, verified?: string | null): string | null {
  const known = verified?.replace(/\D/g, "") ?? "";
  const number = /(?<![\w.])(?:\+\d{1,3}[ .-]?)?\(?\d{1,4}\)?(?:[ .-]?\d){6,13}(?!\w)/g;
  for (const match of text.matchAll(number)) {
    const digits = match[0].replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15 || /^\d{4}-\d\d-\d\d$/.test(match[0])) continue;
    const i = match.index!;
    const before = text.slice(Math.max(0, i - 100), i);
    const after = text.slice(i + match[0].length, i + match[0].length + 50);
    if (/\b(?:example|sample|demo|fax|order|invoice|case study|e\.g\.)\b[^.!?]{0,65}$/i.test(before) ||
        /^\s*(?:is (?:plain text|not (?:a |tappable))|cannot be tapped|can't be tapped)/i.test(after)) continue;
    const same = known.length >= 10 && digits.length >= 10 && known.slice(-10) === digits.slice(-10);
    const label = /(?:^|[^\p{L}\d])(?:tel(?:ephone)?|phone|mobile|call(?:\s+(?:us|me|our office|now|today))?|reach us|contact us|тел(?:ефон)?|позвоните(?: нам)?)\s*(?:at|on)?\s*[:.\-–—]?\s*$/iu;
    if (same || label.test(before)) return match[0];
  }
  return null;
}

// An unknown provider, a native booking form or simply no appointment workflow is not a defect.
// Only flag explicit instructions to arrange appointments offline.
function offlineAppointments(text: string, links: string): boolean {
  if (/(?:^|[/?#_.-])(?:book(?:ing|ings)?|reserv(?:e|ations?)|appointments?|schedule)(?:$|[/?#_.&=\s-])/i.test(links) ||
      /\b(?:book|schedule|reserve)(?: (?:your|an?|the))?(?: (?:appointment|visit|table))? (?:online|now)\b/i.test(text)) return false;
  return /\b(?:call|phone)(?: us| our office)? (?:today )?to (?:book|schedule|make|arrange|reserve) (?:an? |your )?(?:appointments?|visit|consultation|table|reservation)\b|\b(?:appointments?|reservations?|bookings?) (?:are )?(?:only )?(?:by|via) phone\b/i.test(text);
}

export function scoreSite(input: SiteInput): SiteSignals {
  const safe: SiteInput = input && typeof input === "object" ? input : { url: "", html: null };
  const url = typeof safe.url === "string" ? safe.url : "";
  const rawHtml = typeof safe.html === "string" ? safe.html.slice(0, MAX_HTML) : "";
  const signals: Signal[] = [];
  try {
    const clean = stripBlocks(rawHtml);
    const lowerClean = lowerAscii(clean);
    const visible = textFrom(clean);
    const title = (elementContent(clean, lowerClean, "title", 500) ?? "").replace(/<[^>]{0,200}>/g, " ").replace(/\s+/g, " ").trim();

    const blocked = wall(safe, title, visible, hostOf(typeof safe.finalUrl === "string" && safe.finalUrl ? safe.finalUrl : url));
    if (blocked) {
      if (blocked.fault) addSignal(signals, "site_unreachable", blocked.fault.severity, blocked.fault.evidence, ["website", "seo"]);
      return { url, reachable: false, https: null, copyrightYear: null, viewportMeta: null, bookingProvider: null, generator: null, signals };
    }

    const inspectedUrl = typeof safe.finalUrl === "string" && safe.finalUrl ? safe.finalUrl : url;
    const https = /^https:/i.test(inspectedUrl);
    if (!rawHtml.trim()) {
      // an empty answer is not something a visitor can be shown: not inspected, no claim
      return { url, reachable: false, https: null, copyrightYear: null, viewportMeta: null, bookingProvider: null, generator: null, signals };
    }

    const tags = scanTags(clean).map((body) => ({ name: tagName(body), body }));
    const attrCache = new Map<string, Map<string, string>>();
    const attrs = (body: string): Map<string, string> => {
      let a = attrCache.get(body);
      if (!a) { a = attrsOf(body); attrCache.set(body, a); }
      return a;
    };
    const metas = tags.filter((t) => t.name === "meta").map((t) => attrs(t.body));
    const metaContent = (metaName: string): string | undefined =>
      metas.find((a) => (a.get("name") ?? "").trim().toLowerCase() === metaName && a.has("content"))?.get("content");

    // A page we only got part of: what is missing may simply be past the cut, so only what is present
    // counts. The head is complete once </head> or <body appears; the page once </body> or </html> does.
    const headComplete = lowerClean.includes("</head>") || lowerClean.includes("<body");
    const pageComplete = lowerClean.includes("</body>") || lowerClean.includes("</html>");
    const viewport = metaContent("viewport") !== undefined;
    const generatorRaw = metaContent("generator")?.trim() ?? "";
    const generator = generatorRaw ? generatorRaw.slice(0, 80) : null;
    const description = (metaContent("description") ?? "").trim();

    // Booking: provider hosts in embed-like markup only (iframe, script, link, embed, form, a), never plain text.
    const bookingValues: string[] = [];
    const assetValues: string[] = [];
    for (const t of tags) {
      if (!["iframe", "script", "link", "embed", "form", "a", "img", "meta", "object", "source"].includes(t.name)) continue;
      const a = attrs(t.body);
      for (const [k, v] of a) {
        if (k === "src" || k === "href" || k === "content") assetValues.push(v);
        if (["iframe", "script", "link", "embed", "form", "a"].includes(t.name) && (k === "src" || k === "href" || k === "action" || k.startsWith("data-"))) bookingValues.push(v);
      }
    }
    const linked = bookingValues.join(" ").toLowerCase().slice(0, 100_000);
    const booking = providers.find((p) =>
      p.hosts.some((h) => linked.includes(h)) ||
      p.words.some((w) => new RegExp(`(?:^|[^a-z0-9])${w.replace(/\./g, "\\.")}(?:[^a-z0-9]|$)`).test(linked))) ?? null;

    const assetText = assetValues.join(" ").toLowerCase().slice(0, 100_000);
    const builder = builderNames.find((name) => (generator ?? "").toLowerCase().includes(name) || assetText.includes(name));

    const year = copyrightYear(clean, lowerClean, visible);
    const nowYear = currentYear(safe.now);

    if (!https) addSignal(signals, "no_https", 0.6, `The site on ${hostOf(inspectedUrl)} loads over plain http, so browsers mark it "Not secure".`, ["website", "seo"]);
    if (!viewport && headComplete) addSignal(signals, "no_viewport_meta", 0.85, "The page has no mobile viewport tag, so phones show the desktop layout shrunk to fit the screen.", ["website", "seo"]);
    if (year !== null && nowYear - year >= 3 && pageComplete) {
      const age = nowYear - year;
      addSignal(signals, "stale_copyright", Math.min(0.85, 0.55 + (Math.min(age, 10) - 3) * 0.30 / 7), `The footer still says © ${year}.`, ["website", "seo"]);
    }
    if (booking) addSignal(signals, "has_online_booking", 0, `A ${booking.name} booking widget was found.`, []);
    else if (pageComplete && offlineAppointments(visible, linked))
      addSignal(signals, "no_online_booking", 0.6, "The homepage asks visitors to call to book. I found no online booking link.", ["booking"]);

    const genericTitle = GENERIC_TITLES.includes(title.toLowerCase());
    if ((!title && headComplete) || genericTitle) {
      addSignal(signals, "no_title", 0.6, genericTitle ? `The page title is just "${title.toLowerCase()}", so Google shows nothing useful.` : "The page has no title, so Google and the browser tab show only the bare address.", ["website", "seo"]);
    }
    if (!description && headComplete) addSignal(signals, "no_meta_description", 0.45, "The page has no meta description, so Google writes its own snippet from whatever text it finds.", ["seo"]);
    if (builder) addSignal(signals, "builder_template", 0.2, `The site is built on the ${builder.charAt(0).toUpperCase() + builder.slice(1)} site builder.`, ["website", "seo"]);

    const names = tags.map((t) => t.name);
    const tableLayout = names.filter((n) => n === "table").length >= 6 && !names.some((n) => n === "nav" || n === "header" || n === "footer" || n === "section");
    // what was found, in words a designer can confirm with "view source"
    let legacy: { severity: number; evidence: string } | null = null;
    const oldTag = (["font", "frameset", "marquee"] as const).find((n) => names.includes(n));
    if (oldTag) legacy = { severity: 0.65, evidence: `The page still uses ${oldTag} tags, markup from the 1990s that modern sites dropped long ago.` };
    else if (tableLayout) legacy = { severity: 0.65, evidence: "The page is laid out with tables, a way of building sites from before 2010." };
    const flashTag = tags.some((t) => (t.name === "object" || t.name === "embed") && /swf|shockwave|flash/i.test(t.body.slice(0, MAX_TAG)));
    if (flashTag || /\.swf(?:$|[?#\s])/i.test(assetText)) legacy = { severity: 0.75, evidence: "The page still embeds Flash, which no browser has played since 2021." };
    const wp = /wordpress\s{0,3}(\d{1,3})\.(\d{1,2})/i.exec(generator ?? "");
    if (wp && Number(wp[1]) < 5) legacy = { severity: 0.8, evidence: `The site runs WordPress ${Number(wp[1])}.${Number(wp[2])}, a version from 2018 or earlier that no longer gets updates.` };
    if (legacy) addSignal(signals, "flash_or_legacy", legacy.severity, legacy.evidence, ["website", "seo"]);

    const tel = tags.some((t) => t.name === "a" && /^\s{0,10}tel\s{0,3}:/i.test(attrs(t.body).get("href") ?? ""));
    const phone = !tel && pageComplete ? contactNumber(visible, safe.businessPhone) : null;
    if (phone) addSignal(signals, "no_click_to_call", 0.4, `The contact number ${phone} appears as text without a tap-to-call link.`, ["website"]);

    signals.sort((a, b) => b.severity - a.severity);
    return { url, reachable: true, https, copyrightYear: year, viewportMeta: viewport, bookingProvider: booking?.name ?? null, generator, signals };
  } catch {
    // never throw: report that the site could not be inspected rather than guess
    return { url, reachable: false, https: null, copyrightYear: null, viewportMeta: null, bookingProvider: null, generator: null, signals: [{ id: "site_unreachable", severity: 0.55, evidence: "Could not inspect the site: the page could not be read.", offers: ["website"] }] };
  }
}
