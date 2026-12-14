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

const MAX_HTML = 200_000;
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
const FETCH_ERRORS = ["timeout", "unreachable", "dns_failed", "http_error", "not_html", "blocked"];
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
    if (gt < lt) gt = html.indexOf(">", lt);
    if (gt !== -1 && gt - lt <= MAX_TAG) { out.push(" "); i = gt + 1; } else { out.push("<"); i = lt + 1; }
  }
  return out.join("").replace(/&copy;|&#169;|&#xA9;/gi, "©").replace(/\s+/g, " ").trim();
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

function isBlocked(input: SiteInput, title: string, visible: string): boolean {
  if (input.fetchError || (typeof input.httpStatus === "number" && input.httpStatus >= 400)) return true;
  const head = `${title.slice(0, 200)} ${visible.slice(0, 600)}`.toLowerCase();
  if (/just a moment|access denied|403 forbidden|captcha|sucuri|wordfence|parked domain|domain is parked|domain parked|default hosting|this site can.t be reached/.test(head)) return true;
  // A real page may mention Cloudflare or "coming soon" in passing: those words only mark a wall on a near-empty page.
  return visible.length < 150 && /cloudflare|coming soon/.test(visible.toLowerCase());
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

    if (safe.html === null || isBlocked(safe, title, visible)) {
      const severity = safe.fetchError === "dns_failed" ? 0.95 : safe.fetchError === "timeout" ? 0.7 : 0.55;
      const reason = safe.fetchError && FETCH_ERRORS.includes(safe.fetchError)
        ? safe.fetchError.replace(/_/g, " ")
        : typeof safe.httpStatus === "number" && safe.httpStatus >= 400 && safe.httpStatus < 600
          ? `HTTP ${Math.trunc(safe.httpStatus)}`
          : "the page is blocked or unavailable";
      addSignal(signals, "site_unreachable", severity, `Could not inspect the site: ${reason}.`, ["website"]);
      return { url, reachable: false, https: null, copyrightYear: null, viewportMeta: null, bookingProvider: null, generator: null, signals };
    }

    const inspectedUrl = typeof safe.finalUrl === "string" && safe.finalUrl ? safe.finalUrl : url;
    const https = /^https:/i.test(inspectedUrl);
    if (!rawHtml.trim()) {
      addSignal(signals, "no_website", 0.9, "The response contained no website HTML.", ["website", "seo"]);
      return { url, reachable: true, https, copyrightYear: null, viewportMeta: false, bookingProvider: null, generator: null, signals };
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
    if (!viewport) addSignal(signals, "no_viewport_meta", 0.85, "No responsive viewport meta tag was found.", ["website", "seo"]);
    if (year !== null && nowYear - year >= 3) {
      const age = nowYear - year;
      addSignal(signals, "stale_copyright", Math.min(0.85, 0.55 + (Math.min(age, 10) - 3) * 0.30 / 7), `The footer still says © ${year}.`, ["website", "seo"]);
    }
    if (booking) addSignal(signals, "has_online_booking", 0, `A ${booking.name} booking widget was found.`, []);
    else addSignal(signals, "no_online_booking", 0.6, "No supported online booking widget was found in an embed or booking link.", ["booking"]);

    const genericTitle = GENERIC_TITLES.includes(title.toLowerCase());
    if (!title || genericTitle) {
      addSignal(signals, "no_title", 0.6, genericTitle ? `The page title is just "${title.toLowerCase()}", so Google shows nothing useful.` : "No page title was found.", ["website", "seo"]);
    }
    if (!description) addSignal(signals, "no_meta_description", 0.45, "No non-empty meta description was found.", ["seo"]);
    if (builder) addSignal(signals, "builder_template", 0.35, `The page identifies the ${builder} site builder.`, ["website", "seo"]);

    const names = tags.map((t) => t.name);
    const tableLayout = names.filter((n) => n === "table").length >= 6 && !names.some((n) => n === "nav" || n === "header" || n === "footer" || n === "section");
    let legacySeverity = 0;
    if (names.some((n) => n === "font" || n === "frameset" || n === "marquee") || tableLayout) legacySeverity = 0.65;
    const flashTag = tags.some((t) => (t.name === "object" || t.name === "embed") && /swf|shockwave|flash/i.test(t.body.slice(0, MAX_TAG)));
    if (flashTag || /\.swf(?:$|[?#\s])/i.test(assetText)) legacySeverity = Math.max(legacySeverity, 0.75);
    const wp = /wordpress\s{0,3}(\d{1,3})/i.exec(generator ?? "");
    if (wp && Number(wp[1]) < 6) legacySeverity = 0.8;
    if (legacySeverity) addSignal(signals, "flash_or_legacy", legacySeverity, "Legacy markup or an outdated platform was found.", ["website", "seo"]);

    const tel = tags.some((t) => t.name === "a" && /^\s{0,10}tel\s{0,3}:/i.test(attrs(t.body).get("href") ?? ""));
    if (!tel && /\+?\d[\d().\s-]{6,30}\d/.test(visible)) addSignal(signals, "no_click_to_call", 0.4, "A phone number appears, but no click-to-call tel link was found.", ["website"]);

    signals.sort((a, b) => b.severity - a.severity);
    return { url, reachable: true, https, copyrightYear: year, viewportMeta: viewport, bookingProvider: booking?.name ?? null, generator, signals };
  } catch {
    // never throw: report that the site could not be inspected rather than guess
    return { url, reachable: false, https: null, copyrightYear: null, viewportMeta: null, bookingProvider: null, generator: null, signals: [{ id: "site_unreachable", severity: 0.55, evidence: "Could not inspect the site: the page could not be read.", offers: ["website"] }] };
  }
}
