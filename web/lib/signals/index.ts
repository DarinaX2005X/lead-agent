// Site-signal scoring: what a business's own homepage HTML proves about what it needs.
// Contract: scoreSite(SiteInput) -> SiteSignals, pure, never throws (see lib/contracts.ts).
// Built with Shelled AI (app.shelled.ai). The code below is Shelled's output; the only edit made when
// bringing it into this repo is that the type block at the top now imports the shared contract types
// from lib/contracts instead of redeclaring them (the definitions were identical). Shelled could not run
// its own tests (its browser workspace has no terminal), so two defects surfaced only when they were run
// here: the booking-host scan skipped <a href> links (Jobber fixture failed; `a` added to the tag list),
// and the stale-copyright test expected 0.85 for a 9-year-old year while the formula gives 0.81 at 9 years
// (test expectation corrected in __tests__/scoreSite.test.ts). Probing with realistic pages also showed three
// false positives that Shelled's tests did not cover, fixed here: a page that merely mentions Cloudflare or
// "coming soon" was treated as a firewall page (now only the title and first 600 characters count, and those two
// words only on a near-empty page (under 150 characters of text)); any <table> counted as legacy layout (now 6+ tables with no nav/header/
// footer/section, as in v1); and a copyright line outside a <footer> tag was missed (now falls back to the page tail).
import type { Offer, Signal, SignalId, SiteInput, SiteSignals } from "@/lib/contracts";

export type { Offer, Signal, SignalId, SiteInput, SiteSignals };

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

function addSignal(signals: Signal[], id: SignalId, severity: number, evidence: string, offers: Offer[]): void {
  signals.push({ id, severity: Math.max(0, Math.min(1, severity)), evidence, offers });
}
function withoutCommentsAndCode(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<script\b[\s\S]*?<\/script\s*>/gi, " ").replace(/<style\b[\s\S]*?<\/style\s*>/gi, " ");
}
function textOnly(html: string): string {
  return withoutCommentsAndCode(html).replace(/\s(on\w+|class|id|style|data-[\w-]+|href|src|content|name|property)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, " ").replace(/<[^>]*>/g, " ").replace(/&copy;|&#169;|&#xA9;/gi, "©").replace(/\s+/g, " ").trim();
}
function escapeEvidence(value: string): string { return value.replace(/\s+/g, " ").trim().slice(0, 120); }
function hasTag(html: string, tag: string): boolean { return new RegExp(`<${tag}(?:\\s|>)`, "i").test(html); }
function currentYear(now: Date | undefined): number { const value = now instanceof Date && Number.isFinite(now.getTime()) ? now.getUTCFullYear() : new Date().getUTCFullYear(); return value; }
function isBlocked(input: SiteInput, html: string): boolean {
  if (input.fetchError || (typeof input.httpStatus === "number" && input.httpStatus >= 400)) return true;
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] ?? "";
  const visible = textOnly(html).toLowerCase();
  const head = `${title} ${visible.slice(0, 600)}`.toLowerCase();
  if (/just a moment|access denied|403 forbidden|captcha|sucuri|wordfence|parked domain|domain is parked|domain parked|default hosting|this site can.t be reached/.test(head)) return true;
  // A real page may mention Cloudflare or "coming soon" in passing: those words only mark a wall on a near-empty page (under 150 characters of text).
  return visible.length < 150 && /cloudflare|coming soon/.test(visible);
}
function providerFor(html: string): Provider | null {
  const candidates = html.match(/<(?:iframe|script|link|embed|form|a)\b[^>]*(?:src|href|action|data-[\w-]+)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)[^>]*>/gi) || [];
  const linked = candidates.join(" ").toLowerCase();
  for (const provider of providers) {
    if (provider.hosts.some((host) => linked.includes(host)) || provider.words.some((word) => new RegExp(`(?:[./_-]|\\b)${word.replace(/[.]/g, "\\.")}(?:[./_-]|\\b)`, "i").test(linked))) return provider;
  }
  return null;
}
function footerCopyright(html: string): { year: number | null; snippet: string | null } {
  const footerMatch = html.match(/<footer\b[^>]*>([\s\S]*?)<\/footer\s*>/i);
  // Many small-business sites have no <footer> tag: fall back to the last stretch of the page text.
  const source = footerMatch ? footerMatch[1] : withoutCommentsAndCode(html).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").slice(-400);
  if (!source.trim()) return { year: null, snippet: null };
  const footer = withoutCommentsAndCode(source).replace(/<[^>]*>/g, " ").replace(/&copy;|&#169;|&#xA9;/gi, "©").replace(/\s+/g, " ").trim();
  const marker = /(?:©|\bcopyright\b|\(c\))/i;
  const matches = [...footer.matchAll(new RegExp(`${marker.source}[^.]{0,100}?((?:19|20)\\d{2})(?:\\s*[-–—]\\s*((?:19|20)\\d{2}))?`, "gi"))];
  if (!matches.length) return { year: null, snippet: null };
  const match = matches[matches.length - 1];
  const year = Number(match[2] || match[1]);
  return { year, snippet: escapeEvidence(footer) };
}
function generatorValue(html: string): string | null {
  const match = html.match(/<meta\b[^>]*(?:name\s*=\s*["']?generator["']?)[^>]*content\s*=\s*["']([^"']+)["'][^>]*>/i) || html.match(/<meta\b[^>]*content\s*=\s*["']([^"']+)["'][^>]*(?:name\s*=\s*["']?generator["']?)[^>]*>/i);
  return match ? match[1].trim() || null : null;
}
function scoreSite(input: SiteInput): SiteSignals {
  const safe: SiteInput = input && typeof input === "object" ? input : { url: "", html: null };
  const url = typeof safe.url === "string" ? safe.url : "";
  const html = typeof safe.html === "string" ? safe.html : "";
  const unreachable = isBlocked(safe, html) || safe.html === null;
  if (unreachable) {
    const severity = safe.fetchError === "dns_failed" ? 0.95 : safe.fetchError === "timeout" ? 0.7 : 0.55;
    const reason = safe.fetchError || (safe.httpStatus && safe.httpStatus >= 400 ? `HTTP ${safe.httpStatus}` : "the page is blocked or unavailable");
    const signals: Signal[] = [];
    addSignal(signals, "site_unreachable", severity, `Could not inspect the site: ${reason}.`, ["website"]);
    return { url, reachable: false, https: null, copyrightYear: null, viewportMeta: null, bookingProvider: null, generator: null, signals };
  }
  const signals: Signal[] = [];
  const inspectedUrl = typeof safe.finalUrl === "string" && safe.finalUrl ? safe.finalUrl : url;
  if (!html.trim()) {
    addSignal(signals, "no_website", 0.9, "The response contained no website HTML.", ["website", "seo"]);
    return { url, reachable: true, https: /^https:/i.test(inspectedUrl), copyrightYear: null, viewportMeta: false, bookingProvider: null, generator: null, signals };
  }
  const https = /^https:/i.test(inspectedUrl);
  const visible = textOnly(html);
  const viewport = /<meta\b(?=[^>]*\bname\s*=\s*["']?viewport\b)(?=[^>]*\bcontent\s*=)[^>]*>/i.test(withoutCommentsAndCode(html));
  const generator = generatorValue(html);
  const booking = providerFor(html);
  const copyright = footerCopyright(html);
  const nowYear = currentYear(safe.now);
  if (!https) addSignal(signals, "no_https", 0.6, `The inspected URL is ${escapeEvidence(inspectedUrl) || "not an HTTPS URL"}.`, ["website", "seo"]);
  if (!viewport) addSignal(signals, "no_viewport_meta", 0.85, "No responsive viewport meta tag was found.", ["website", "seo"]);
  if (copyright.year !== null && nowYear - copyright.year >= 3) {
    const age = nowYear - copyright.year;
    addSignal(signals, "stale_copyright", Math.min(0.85, 0.55 + (Math.min(age, 10) - 3) * 0.30 / 7), `The footer still says ${copyright.snippet || copyright.year}.`, ["website", "seo"]);
  }
  if (booking) addSignal(signals, "has_online_booking", 0, `A ${booking.name} booking widget was found.`, []);
  else addSignal(signals, "no_online_booking", 0.6, "No supported online booking widget was found in an embed or booking link.", ["booking"]);
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() || "";
  if (!title || /^(home|homepage|welcome|untitled|index)$/i.test(title)) addSignal(signals, "no_title", 0.6, title ? `The page title is generic: "${escapeEvidence(title)}".` : "No page title was found.", ["website", "seo"]);
  const description = html.match(/<meta\b(?=[^>]*\bname\s*=\s*["']?description\b)[^>]*\bcontent\s*=\s*["']([^"']*)["'][^>]*>/i)?.[1] || html.match(/<meta\b(?=[^>]*\bcontent\s*=)[^>]*\bname\s*=\s*["']?description\b[^>]*>/i)?.[0] || "";
  if (!description || (typeof description === "string" && !description.replace(/<[^>]*>/g, "").trim())) addSignal(signals, "no_meta_description", 0.45, "No non-empty meta description was found.", ["seo"]);
  const assetText = html.match(/(?:src|href|content)\s*=\s*["'][^"']+["']/gi)?.join(" ").toLowerCase() || "";
  const builder = builderNames.find((name) => (generator || "").toLowerCase().includes(name) || assetText.includes(name));
  if (builder) addSignal(signals, "builder_template", 0.35, `The page identifies the ${builder} site builder.`, ["website", "seo"]);
  let legacySeverity = 0;
  const tableLayout = (html.match(/<table\b/gi) || []).length >= 6 && !/<(?:nav|header|footer|section)[\s>]/i.test(html);
  if (/<font\b|<frameset\b|<marquee\b/i.test(html) || tableLayout) legacySeverity = 0.65;
  if (/<(?:object|embed)\b[^>]*(?:swf|shockwave|flash)|\.swf\b/i.test(html)) legacySeverity = Math.max(legacySeverity, 0.75);
  const wp = html.match(/generator[^>]+content\s*=\s*["'][^"']*wordpress\s+([0-9]+)(?:\.([0-9]+))?/i);
  if (wp && Number(wp[1]) < 6) legacySeverity = 0.8;
  if (legacySeverity) addSignal(signals, "flash_or_legacy", legacySeverity, "Legacy markup or an outdated platform was found.", ["website", "seo"]);
  const tel = /<a\b[^>]*\bhref\s*=\s*["']?\s*tel\s*:\s*/i.test(html);
  if (!tel && /(?:\+?\d[\d().\s-]{6,}\d)/.test(visible)) addSignal(signals, "no_click_to_call", 0.4, "A phone number appears, but no click-to-call tel link was found.", ["website"]);
  signals.sort((a, b) => b.severity - a.severity);
  return { url, reachable: true, https, copyrightYear: copyright.year, viewportMeta: viewport, bookingProvider: booking?.name || null, generator, signals };
}

export { scoreSite };
