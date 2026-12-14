// Readings: what the proof page and the chat say about a business's site, each a measured fact and
// what it means for a visitor. Built only from this pitch's own capture and the business's own HTML;
// a site we could not see gets no claims about its content (the honesty rule in PLAN).
import type { CaptureResult, FaultMarkId, Offer, Signal, SignalId, SiteSignals } from "@/lib/contracts";

export type Reading = {
  id: string;
  title: string; // the fault in plain words: "Text too small to read"
  fact: string; // what was measured, checkable: "Most words show about 5 px tall on the screen."
  meaning: string; // what it means for a visitor
  at: { x: number; y: number } | null; // where its tag sits on the capture (0..1), when it has a place
  weight: number; // 0..1, strongest first
};

type CaptureOk = Extract<CaptureResult, { ok: true }>;
export const CAPTURE_BUDGET_MS = 8000;

// Where a snag tag goes for a marked element: just inside its top-left corner, kept off the screen edge.
function tagAt(c: CaptureOk, id: FaultMarkId): Reading["at"] {
  const m = c.marks?.[id];
  if (!m) return null;
  const clamp = (v: number) => Math.round(Math.max(0.06, Math.min(0.94, v)) * 1000) / 1000;
  return { x: clamp(m.x + Math.min(m.w / 2, 0.06)), y: clamp(m.y + Math.min(m.h / 2, 0.025)) };
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const secs = (ms: number) => (ms / 1000).toFixed(1).replace(/\.0$/, "");

export function hostOf(url: string | null | undefined): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

// Firewall and bot-check pages are not the business's site.
// Judged on the page title and, for a short page only, its visible words: real sites often carry
// "captcha" in a contact form script, a wall page is short and says it.
export function looksBlocked(c: CaptureOk): boolean {
  if (c.status !== null && [401, 403, 407, 429].includes(c.status)) return true;
  const WALL = /just a moment|attention required|access denied|request blocked|are you a robot|verify you are (a )?human|security check|checking your browser|ddos protection|access to this site has been limited|403 forbidden|pardon our interruption/i;
  if (WALL.test(c.title ?? "")) return true;
  if (c.html.length > 30_000) return false;
  const text = c.html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").slice(0, 3000);
  return WALL.test(text) || /cf-browser-verification|challenge-platform/i.test(c.html);
}

// The site answered with its own error page (the link on Google is broken, or the server fails):
// what a customer who taps "Website" on Google actually gets. The screen shows that error page.
export function errorPageReading(c: CaptureOk): Reading | null {
  if (c.status === null || (c.status < 400 && c.status !== 0) || [401, 403, 407, 429].includes(c.status)) return null;
  const where = (() => {
    try {
      const u = new URL(c.finalUrl);
      return (u.hostname.replace(/^www\./, "") + u.pathname).replace(/\/$/, "");
    } catch {
      return c.finalUrl;
    }
  })();
  const said = c.title ? ` and the page says “${c.title.slice(0, 80)}”` : "";
  if (c.status === 404 || c.status === 410)
    return {
      id: "broken_link",
      title: "The website link on Google is broken",
      fact: `${where} answers with error ${c.status}${said}.`,
      meaning: "Customers who tap Website on the Google listing land on an error page instead of the business.",
      at: null,
      weight: 1,
    };
  if (c.status >= 500)
    return {
      id: "server_error",
      title: "The site answers with an error",
      fact: `${where} answered with server error ${c.status} when I opened it in Chrome on a phone.`,
      meaning: "A visitor sees an error page instead of the business.",
      at: null,
      weight: 0.95,
    };
  return null;
}

const digits10 =(s: string | null | undefined) => (s ?? "").replace(/\D/g, "").slice(-10);

// businessPhone: the number on its Google listing; an untappable number on the page is reported only
// when it is that number, so an order id or a licence number is never taken for the phone.
export function readingsFromCapture(c: CaptureOk, signals: SiteSignals | null, offer: Offer, businessPhone: string | null = null): Reading[] {
  const out: Reading[] = [];
  const scale = c.visualScale ?? (c.viewportMeta ? 1 : 390 / Math.max(390, c.pageWidthPx));
  const desktopOnly = !c.viewportMeta || scale < 0.9;
  const sig = (id: SignalId) => signals?.signals.find((s) => s.id === id) ?? null;

  if (desktopOnly) {
    out.push({
      id: "desktop_only",
      title: "Not built for phones",
      fact:
        `There is no mobile layout, so the browser shrinks the whole desktop page to ${pct(scale)} of its size` +
        (c.textPx ? ` and most words show about ${Math.round(c.textPx)} px tall.` : "."),
      meaning: "Visitors have to pinch and zoom before they can read anything or tap a button.",
      at: tagAt(c, "small_text"),
      weight: offer === "website" ? 0.95 : 0.85,
    });
  } else if (c.smallTextShare !== null && c.smallTextShare >= 0.25) {
    out.push({
      id: "small_text",
      title: "Text too small to read",
      fact: `${pct(c.smallTextShare)} of the words show smaller than 12 px on a phone screen.`,
      meaning: "Most people need about 16 px to read without zooming, so they squint or leave.",
      at: tagAt(c, "small_text"),
      weight: 0.7,
    });
  }

  if (!c.loadedInBudget) {
    out.push({
      id: "slow",
      title: "Slow to open on a phone",
      fact: `The page was still loading after ${secs(CAPTURE_BUDGET_MS)} seconds in Chrome on a phone.`,
      meaning: "Many visitors give up on a page that takes more than three seconds.",
      at: null,
      weight: 0.8,
    });
  } else {
    const shown = c.lcpMs ?? c.loadMs;
    if (shown !== null && shown > 4000)
      out.push({
        id: "slow",
        title: "Slow to open on a phone",
        fact: `The main content took ${secs(shown)} seconds to appear in Chrome on a phone.`,
        meaning: "Many visitors give up on a page that takes more than three seconds.",
        at: null,
        weight: shown > 7000 ? 0.75 : 0.6,
      });
  }

  if (c.phoneText && digits10(c.phoneText).length === 10 && digits10(c.phoneText) === digits10(businessPhone)) {
    out.push({
      id: "phone_not_tappable",
      title: "The phone number can't be tapped",
      fact: `${c.phoneText} is plain text on the page, not a call link.`,
      meaning: "A caller on a phone has to copy it by hand, and many simply call the next business.",
      at: tagAt(c, "phone_not_tappable"),
      weight: 0.68,
    });
  }

  if (!desktopOnly && c.horizontalOverflowPx > 16) {
    out.push({
      id: "overflow",
      title: "Wider than the screen",
      fact: `The page is ${c.pageWidthPx} px wide on a 390 px phone screen.`,
      meaning: "It slides sideways under the thumb and part of it sits off the screen.",
      at: tagAt(c, "overflow"),
      weight: 0.62,
    });
  }

  if (c.tapTargets >= 4 && c.tinyTapTargets >= 3 && c.tinyTapTargets / c.tapTargets >= 0.3) {
    out.push({
      id: "tiny_tap",
      title: "Links too small to tap",
      fact: `${c.tinyTapTargets} of ${c.tapTargets} links and buttons are smaller than 32 px on the screen.`,
      meaning: "A thumb easily hits the wrong one, so visitors tap twice or give up.",
      at: tagAt(c, "tiny_tap"),
      weight: desktopOnly ? 0.5 : 0.58,
    });
  }

  if (!c.https) {
    out.push({
      id: "no_https",
      title: "Marked “Not secure”",
      fact: "The site loads over plain http, without encryption.",
      meaning: "Chrome shows “Not secure” next to the address, which puts people off calling or booking.",
      at: null,
      weight: offer === "seo" ? 0.7 : 0.6,
    });
  }

  const stale = sig("stale_copyright");
  if (stale && signals?.copyrightYear) {
    out.push({
      id: "stale_copyright",
      title: `The footer still says © ${signals.copyrightYear}`,
      fact: `The newest year anywhere on the page is ${signals.copyrightYear}.`,
      meaning: "An old year makes visitors wonder whether the business is still open.",
      at: tagAt(c, "stale_copyright"),
      weight: Math.min(0.7, stale.severity * 0.8),
    });
  }

  if (sig("no_online_booking") && (offer === "booking" || offer === "website")) {
    out.push({
      id: "no_online_booking",
      title: "No way to book online",
      fact: "I found no booking link or widget on the homepage.",
      meaning: "Someone deciding in the evening has to wait and call during opening hours.",
      at: null,
      weight: offer === "booking" ? 0.9 : 0.35,
    });
  }

  const legacy = sig("flash_or_legacy");
  if (legacy) out.push({ id: "legacy", title: "Built the old way", fact: legacy.evidence.replace(/\.?$/, "."), meaning: "Pages like this are hard to update and break on today's phones.", at: null, weight: 0.45 });

  if (c.transferBytes > 6_000_000) {
    out.push({
      id: "heavy",
      title: "A heavy page",
      fact: `Opening the homepage downloads ${(c.transferBytes / 1_000_000).toFixed(1)} MB.`,
      meaning: "On mobile data it loads slowly and eats into the visitor's plan.",
      at: null,
      weight: 0.4,
    });
  }

  return out.sort((a, b) => b.weight - a.weight).slice(0, 3);
}

// What a signal from the lead search means for a visitor, for pitches where the browser could not see
// the site (its firewall refused us) or there is no site: the search's own evidence still holds.
const MEANING: Partial<Record<SignalId, string>> = {
  no_website: "A customer comparing businesses on a phone finds no page with services, prices or a way to book.",
  site_unreachable: "Customers who tap the website link on Google get an error instead of the business.",
  no_https: "Chrome shows “Not secure” next to the address, which puts people off calling or booking.",
  no_viewport_meta: "Visitors have to pinch and zoom before they can read anything.",
  stale_copyright: "An old year makes visitors wonder whether the business is still open.",
  no_online_booking: "Someone deciding in the evening has to wait and call during opening hours.",
  no_title: "Google has nothing useful to show for the page in search results.",
  no_meta_description: "Google writes its own snippet, which is rarely the best reason to click.",
  builder_template: "It looks like many other template sites and is hard to tell apart.",
  flash_or_legacy: "Pages like this are hard to update and break on today's phones.",
  no_click_to_call: "A caller on a phone has to copy the number by hand.",
  low_rating: "It is the first number a customer sees, before the site.",
  few_reviews: "Customers trust businesses with more recent reviews.",
};

export function readingsFromLead(signals: Signal[], offer: Offer): Reading[] {
  return signals
    .filter((s) => s.severity > 0 && (offer === "other" || s.offers.includes(offer) || s.id === "no_website"))
    .slice(0, 3)
    .map((s) => ({
      id: s.id,
      title: s.evidence.replace(/\.$/, ""),
      fact: "",
      meaning: s.id === "site_unreachable" && /did not respond/i.test(s.evidence) ? "Many visitors give up on a page that takes more than three seconds." : (MEANING[s.id] ?? ""),
      at: null,
      weight: s.severity,
    }));
}

export function noWebsiteReading(niche: string | null): Reading {
  return {
    id: "no_website",
    title: "No website",
    fact: "Its Google listing has no website link.",
    meaning: `A customer comparing ${niche || "businesses like it"} on a phone finds no page with services, prices or a way to book, and picks one that has it.`,
    at: null,
    weight: 1,
  };
}

// Measured failure of the capture itself, said only as measured.
export function readingFromFailure(error: string, detail: string | undefined, host: string): Reading | null {
  if (error === "timeout")
    return {
      id: "did_not_open",
      title: `Did not open in ${secs(CAPTURE_BUDGET_MS)} seconds`,
      fact: `When I opened ${host} in Chrome on a phone, it had not loaded after ${secs(CAPTURE_BUDGET_MS)} seconds.`,
      meaning: "Most visitors would have left by then.",
      at: null,
      weight: 0.9,
    };
  if (error === "unreachable" && /dns|ERR_NAME_NOT_RESOLVED/i.test(detail ?? ""))
    return {
      id: "site_unreachable",
      title: "The website no longer exists",
      fact: `${host} does not resolve: the domain points nowhere.`,
      meaning: "Customers who tap the website link on Google get an error instead of the business.",
      at: null,
      weight: 0.95,
    };
  return null;
}

// Plain sentence for the page's failed window, never a guess about the site.
export function failureText(error: string, detail: string | undefined, blocked: boolean): string {
  if (blocked) return "Its firewall turned away the browser I used, so this page makes no claims about how the site looks.";
  if (error === "timeout") return `The site had not opened after ${secs(CAPTURE_BUDGET_MS)} seconds in Chrome on a phone.`;
  if (error === "unreachable" && /dns|ERR_NAME_NOT_RESOLVED/i.test(detail ?? "")) return "The address on its Google listing points nowhere: the domain does not resolve.";
  if (error === "unreachable") return "The site did not answer when Chrome tried to open it.";
  if (error === "invalid_url") return "The address on its Google listing is not a public web address, so it was not opened.";
  return "The browser could not open the site this time, so this page makes no claims about it.";
}
