// Site-signal scoring: what a business's own homepage HTML proves about what it needs.
// Contract: scoreSite(SiteInput) -> SiteSignals, pure, never throws (see lib/contracts.ts).
// v1 baseline written by the tech lead so lead search works today; the Shelled build owns this
// folder next and replaces it with a fuller, tested module behind the same signature.
import type { Offer, Signal, SiteInput, SiteSignals } from "@/lib/contracts";

const BOOKING_PROVIDERS: [string, RegExp][] = [
  ["Calendly", /calendly\.com/i],
  ["Acuity", /acuityscheduling\.com|as\.me\//i],
  ["Square Appointments", /squareup\.com\/appointments|square\.site\/book/i],
  ["Housecall Pro", /housecallpro\.com/i],
  ["ServiceTitan", /servicetitan\.com|scheduler\.servicetitan/i],
  ["Jobber", /getjobber\.com|clienthub\.getjobber/i],
  ["Booksy", /booksy\.com/i],
  ["Vagaro", /vagaro\.com/i],
  ["Fresha", /fresha\.com/i],
  ["Mindbody", /mindbodyonline\.com|healcode/i],
  ["Setmore", /setmore\.com/i],
  ["SimplyBook", /simplybook\.me/i],
  ["Zocdoc", /zocdoc\.com/i],
  ["OpenTable", /opentable\.com/i],
  ["Resy", /resy\.com/i],
  ["Schedulicity", /schedulicity\.com/i],
  ["Podium", /podium\.com/i],
  ["Booking form", /\bbook (an |your )?(appointment|online|now)\b|schedule (an |your )?(appointment|service) online/i],
];

const BUILDERS: [string, RegExp][] = [
  ["Wix", /wix\.com|_wixCIDX|X-Wix/i],
  ["GoDaddy Website Builder", /godaddy|img1\.wsimg\.com/i],
  ["Weebly", /weebly\.com/i],
  ["Squarespace", /squarespace\.com|static1\.squarespace/i],
  ["Yola", /yola\.com/i],
];

// Firewall / bot-protection pages are not the business's site.
function isBotWall(html: string): boolean {
  const head = html.slice(0, 4000).toLowerCase();
  return /access to this site has been limited|just a moment\.\.\.|attention required|cf-browser-verification|captcha|access denied|403 forbidden|request blocked|are you a robot|ddos protection/.test(head);
}

function sig(id: Signal["id"], severity: number, evidence: string, offers: Offer[]): Signal {
  return { id, severity: Math.max(0, Math.min(1, severity)), evidence, offers };
}

export function scoreSite(input: SiteInput): SiteSignals {
  const now = input.now ?? new Date();
  const finalUrl = input.finalUrl ?? input.url;
  const out: SiteSignals = {
    url: input.url,
    reachable: Boolean(input.html),
    https: null,
    copyrightYear: null,
    viewportMeta: null,
    bookingProvider: null,
    generator: null,
    signals: [],
  };
  try {
    out.https = finalUrl.startsWith("https://");
    const status = input.httpStatus ?? 200;
    const seen = Boolean(input.html) && status >= 200 && status < 400 && !isBotWall(input.html!);
    if (!seen) {
      // We could not see the real site, so we claim nothing about its content.
      out.reachable = false;
      out.https = null;
      if (input.fetchError === "dns_failed") {
        let host = input.url;
        try { host = new URL(input.url).hostname; } catch {}
        out.signals.push(sig("site_unreachable", 0.95, `The website on its Google listing, ${host}, no longer exists (the domain does not resolve)`, ["website", "seo"]));
      } else if (input.fetchError === "timeout") {
        out.signals.push(sig("site_unreachable", 0.5, "The website did not respond within 4 seconds when I checked", ["website"]));
      }
      return out;
    }
    const html = input.html as string;
    const lower = html.toLowerCase();
    const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&copy;|&#169;/gi, "©");

    if (!out.https) out.signals.push(sig("no_https", 0.6, "The site still loads over plain http, so browsers mark it \"Not secure\"", ["website", "seo"]));

    out.viewportMeta = /<meta[^>]+name=["']?viewport/i.test(html);
    if (!out.viewportMeta)
      out.signals.push(sig("no_viewport_meta", 0.85, "No mobile viewport tag: on a phone the page shows as a shrunken desktop page", ["website", "seo"]));

    // Copyright year: the latest year that follows a © or "copyright" mark.
    const years = [...text.matchAll(/(?:©|copyright)\s*(?:\d{4}\s*[-–]\s*)?((?:19|20)\d{2})/gi)].map((m) => Number(m[1]));
    const ranges = [...text.matchAll(/(?:©|copyright)\s*(?:19|20)\d{2}\s*[-–]\s*((?:19|20)\d{2})/gi)].map((m) => Number(m[1]));
    const all = [...years, ...ranges].filter((y) => y <= now.getFullYear());
    if (all.length) {
      out.copyrightYear = Math.max(...all);
      const age = now.getFullYear() - out.copyrightYear;
      const dynamicYear = /new Date\(\)\.getFullYear|document\.write\(.*getFullYear/i.test(html);
      if (age >= 3 && !dynamicYear)
        out.signals.push(sig("stale_copyright", age >= 6 ? 0.85 : age >= 4 ? 0.7 : 0.55, `The footer still says © ${out.copyrightYear}`, ["website", "seo"]));
    }

    for (const [name, re] of BOOKING_PROVIDERS) if (re.test(html)) { out.bookingProvider = name; break; }
    if (out.bookingProvider) out.signals.push(sig("has_online_booking", 0, `Already takes bookings online (${out.bookingProvider})`, []));
    else out.signals.push(sig("no_online_booking", 0.6, "No way to book or schedule online, only a phone number or a form", ["booking"]));

    const gen = html.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)/i)?.[1] ?? null;
    out.generator = gen;
    for (const [name, re] of BUILDERS) if (re.test(html)) { out.generator = out.generator ?? name; out.signals.push(sig("builder_template", 0.35, `Built on ${name}`, ["website"])); break; }
    const wp = gen?.match(/WordPress\s+(\d+)\.(\d+)/i);
    if (wp && Number(wp[1]) < 6)
      out.signals.push(sig("flash_or_legacy", 0.6, `Runs WordPress ${wp[1]}.${wp[2]}, several major versions behind`, ["website"]));
    if (/<font[\s>]|\.swf["']|<frameset|<marquee/i.test(lower))
      out.signals.push(sig("flash_or_legacy", 0.8, "Uses page markup from the early 2000s (font tags, frames or Flash)", ["website"]));
    else if ((lower.match(/<table/g) || []).length >= 6 && !/<(nav|header|footer|section)[\s>]/i.test(lower))
      out.signals.push(sig("flash_or_legacy", 0.65, "The layout is built from tables, the way sites were made before phones", ["website"]));

    const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim() ?? "";
    if (!title || /^(home|welcome|untitled|index)$/i.test(title))
      out.signals.push(sig("no_title", 0.6, title ? `The page title is just "${title}", so Google shows nothing useful` : "The page has no title for Google to show", ["seo"]));
    if (!/<meta[^>]+name=["']description["'][^>]+content=["'][^"']{20,}/i.test(html))
      out.signals.push(sig("no_meta_description", 0.45, "No meta description, so Google writes its own snippet", ["seo"]));
    if (!/href=["']tel:/i.test(html))
      out.signals.push(sig("no_click_to_call", 0.4, "The phone number is not tappable on a phone", ["website"]));
  } catch {
    // never throw: return what was found so far
  }
  out.signals.sort((a, b) => b.severity - a.severity);
  return out;
}
