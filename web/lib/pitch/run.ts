// The pitch operation: a lead -> live Places details -> a pitch record -> Luxor capture at phone size
// -> readings, could-be content and the email -> saved. The chat reply waits for it only until its
// deadline; past that the reply goes out with the link and the same work finishes after the response
// (Vercel waitUntil via `after`). A pitch whose worker died is taken over by the page's next poll.
import "server-only";
import { createHmac, randomBytes } from "node:crypto";
import { after } from "next/server";
import type { Offer, Signal } from "@/lib/contracts";
import { env } from "@/lib/env";
import { captureSite } from "@/lib/luxor";
import { allowedUrl } from "@/lib/safe-fetch";
import { scoreSite } from "@/lib/signals";
import { placeDetails } from "@/lib/pitch/place";
import { extractMakeover, findBookingUrl, siteText, writeEmail } from "@/lib/pitch/content";
import { triggerDesign } from "@/lib/pitch/design";
import {
  CAPTURE_BUDGET_MS,
  errorPageReading,
  failureText,
  hostOf,
  looksBlocked,
  noWebsiteReading,
  readingFromFailure,
  readingsFromCapture,
  readingsFromLead,
  type Reading,
} from "@/lib/pitch/readings";
import { byStory, giftLine } from "@/lib/leads/story";
import { completePitch, getPitch, getSigner, insertPitch, recentPitchFor, recentPitchForUrl, setStep, type PitchRow } from "@/lib/pitch/store";

export function baseUrl(): string {
  const fromEnv = process.env.PUBLIC_BASE_URL?.trim();
  if (fromEnv && !/lead-agent\.vercel\.app/.test(fromEnv)) return fromEnv.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3417";
}

export const pageUrl = (slug: string) => `${baseUrl()}/p/${slug}`;

// The freelancer's own link: the first browser that opens it is remembered as theirs, so their own
// visits are not counted as the owner's. The email carries the clean link.
export function previewToken(slug: string): string {
  return createHmac("sha256", env.agentToken ?? "frontage").update(`preview:${slug}`).digest("base64url").slice(0, 16);
}
export const senderUrl = (slug: string) => `${pageUrl(slug)}?you=${previewToken(slug)}`;

export type PitchTarget = {
  placeId: string;
  leadN: number | null;
  searchId: string | null;
  offer: Offer;
  niche: string | null;
  reason: Signal | null;
  others: Signal[];
  opener: string | null;
};

export type PitchOutcome =
  | { kind: "done"; pitch: PitchRow; name: string; reused: boolean }
  | { kind: "pending"; pitch: PitchRow; name: string; reused: boolean }
  | { kind: "no_place" }
  | { kind: "bad_site"; name: string };

// Lead-search findings the phone capture measures again for itself.
const REMEASURED = new Set(["site_unreachable", "no_viewport_meta", "no_https", "stale_copyright", "no_online_booking", "no_click_to_call", "flash_or_legacy"]);

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, Math.max(0, ms)));

export async function startPitch(senderId: string, t: PitchTarget, deadline: number): Promise<PitchOutcome> {
  const [existing, place] = await Promise.all([recentPitchFor(senderId, t.placeId), placeDetails(t.placeId, 3000)]);
  const name = place?.name ?? existing?.site_title ?? hostOf(existing?.site_url) ?? "This business";
  if (existing) return { kind: existing.status === "capturing" ? "pending" : "done", pitch: existing, name, reused: true };
  if (!place) return { kind: "no_place" };

  const slug = randomBytes(9).toString("base64url");
  const lead = { reason: t.reason, others: t.others, opener: t.opener, niche: t.niche };
  const signer = await getSigner(senderId);

  let site: URL | null = null;
  if (place.website) {
    try {
      const u = new URL(place.website);
      site = allowedUrl(u) ? u : null;
    } catch {
      site = null;
    }
    if (!site) return { kind: "bad_site", name: place.name };
  }

  if (!site) {
    // No website: nothing to open. The page shows what a customer finds instead.
    await insertPitch({ slug, senderId, searchId: t.searchId, leadN: t.leadN, placeId: t.placeId, siteUrl: "", offer: t.offer, kind: "no_site", lead });
    const placeSignals = [t.reason, ...t.others].filter((s): s is Signal => Boolean(s) && s!.id !== "no_website");
    const readings: Reading[] = byStory([noWebsiteReading(t.niche), ...readingsFromLead(placeSignals, t.offer)].slice(0, 3), (r) => r.weight);
    await completePitch(slug, {
      status: "ready",
      capture: null,
      signals: null,
      readings,
      headline: readings[0].title,
      email: writeEmail({ businessName: place.name, host: null, link: pageUrl(slug), opener: t.opener, readings, kind: "no_site", offer: t.offer, hasServices: false, signer }),
      makeover: null,
      siteTitle: null,
      bookingUrl: null,
      siteText: null,
      error: null,
      shot: null,
    });
    designLater(slug);
    return { kind: "done", pitch: (await getPitch(slug))!, name: place.name, reused: false };
  }

  await insertPitch({ slug, senderId, searchId: t.searchId, leadN: t.leadN, placeId: t.placeId, siteUrl: site.href, offer: t.offer, kind: "site", lead });
  const work = runCapture(slug, deadline).catch((e) => console.error("pitch capture failed", slug, (e as Error).message));
  try {
    after(() => work);
  } catch {
    // outside a request (scripts): the caller awaits `work` through the race below
  }
  await Promise.race([work, sleep(deadline - Date.now())]);
  const pitch = (await getPitch(slug))!;
  return { kind: pitch.status === "capturing" ? "pending" : "done", pitch, name: place.name, reused: false };
}

// "Redesign https://…": a pitch from a bare address, with no Google listing behind it. The site is
// captured and measured like any lead's, and the studio redesigns it from what it holds.
export async function startUrlPitch(senderId: string, raw: string, deadline: number): Promise<PitchOutcome | { kind: "bad_url" }> {
  let site: URL;
  try {
    site = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { kind: "bad_url" };
  }
  site.hash = "";
  if (!allowedUrl(site) || !/\.[a-z]{2,}$/i.test(site.hostname)) return { kind: "bad_url" };
  const host = hostOf(site.href);
  const existing = await recentPitchForUrl(senderId, site.href);
  if (existing) return { kind: existing.status === "capturing" ? "pending" : "done", pitch: existing, name: existing.site_title?.split(/\s[|\-–—:]\s/)[0]?.trim() || host, reused: true };
  const slug = randomBytes(9).toString("base64url");
  await insertPitch({ slug, senderId, searchId: null, leadN: null, placeId: null, siteUrl: site.href, offer: "website", kind: "site", lead: { reason: null, others: [], opener: null, niche: null } });
  const work = runCapture(slug, deadline).catch((e) => console.error("pitch capture failed", slug, (e as Error).message));
  try {
    after(() => work);
  } catch {
    // outside a request (scripts): the caller awaits `work` through the race below
  }
  await Promise.race([work, sleep(deadline - Date.now())]);
  const pitch = (await getPitch(slug))!;
  const name = pitch.site_title?.split(/\s[|\-–—:]\s/)[0]?.trim() || host;
  return { kind: pitch.status === "capturing" ? "pending" : "done", pitch, name, reused: false };
}

// Captures the site and completes the pitch. `deadline` only shortens the model call so an in-time
// capture still makes the chat reply; after the deadline the model gets its normal time.
export async function runCapture(slug: string, deadline: number | null): Promise<void> {
  const p = await getPitch(slug);
  if (!p || p.status !== "capturing") return;
  const [place, signer] = await Promise.all([placeDetails(p.place_id, 3000), getSigner(p.sender_id)]);
  const host = hostOf(p.site_url);
  const leadSignals = [p.lead?.reason, ...(p.lead?.others ?? [])].filter((s): s is Signal => Boolean(s));

  const cap = await captureSite(p.site_url, CAPTURE_BUDGET_MS);
  await setStep(slug, 2);

  let readings: Reading[];
  let status: "ready" | "failed" = "ready";
  let error: string | null = null;
  let makeover = null;
  let bookingUrl: string | null = null;
  let shot: { width: number; height: number; bytes: Buffer } | null = null;
  let capture = null;
  let signals = null;
  let siteTitle: string | null = null;
  let text: string | null = null;
  let openerHolds = true;
  let kind: "site" | "unseen" = "site";

  if (cap.ok && !looksBlocked(cap)) {
    signals = scoreSite({ url: p.site_url, businessPhone: place?.phone, finalUrl: cap.finalUrl, html: cap.html, httpStatus: cap.status });
    // an error page is what visitors get: that is the reading, not the layout of the error page
    const broken = errorPageReading(cap);
    readings = broken ? [broken] : readingsFromCapture(cap, signals, p.offer, place?.phone ?? null);
    if (!broken && readings.length < 3) {
      // findings from the lead search that the phone capture does not measure itself (a builder
      // template, a missing description, a rating) still hold; the ones it re-measured are not repeated
      const extra = readingsFromLead(leadSignals.filter((s) => !REMEASURED.has(s.id)), p.offer);
      readings = [...readings, ...extra].slice(0, 3);
    }
    // The search read the raw HTML; the browser sees the page as visitors do. If the browser no longer
    // finds the search's reason (a footer year a script updates), the opener built on it is not used.
    const reason = p.lead?.reason;
    if (reason && REMEASURED.has(reason.id) && !readings.some((r) => r.id === reason.id || (reason.id === "no_viewport_meta" && r.id === "desktop_only"))) openerHolds = false;
    // inside the chat deadline the model gets what is left of it; once the reply has gone, its full time
    const left = deadline ? deadline - Date.now() - 600 : 0;
    const modelMs = left >= 900 ? Math.min(3000, left) : 4000;
    // an error page holds none of the business's own content
    makeover = broken ? null : await extractMakeover(cap.html, modelMs);
    bookingUrl = broken ? null : findBookingUrl(cap.html, cap.finalUrl);
    siteTitle = cap.title?.slice(0, 200) ?? null;
    text = broken ? null : siteText(cap.html);
    shot = { width: cap.screenshot.width, height: cap.screenshot.height, bytes: Buffer.from(cap.screenshot.base64, "base64") };
    const { screenshot: _s, html: _h, ...facts } = cap;
    void _s;
    void _h;
    capture = facts;
  } else {
    status = "failed";
    kind = "unseen";
    const blocked = cap.ok;
    error = cap.ok ? "blocked" : cap.error;
    const measured = cap.ok ? null : readingFromFailure(cap.error, cap.detail, host);
    readings = [...(measured ? [measured] : []), ...readingsFromLead(leadSignals, p.offer)].slice(0, 3);
    // what the page says in the dark window, kept with the error
    error = `${error}|${failureText(cap.ok ? "blocked" : cap.error, cap.ok ? undefined : cap.detail, blocked)}`;
    if (measured) kind = "site";
  }

  const name = place?.name ?? siteTitle?.split(/\s[|\-–—:]\s/)[0]?.trim() ?? host;
  // one story (lib/leads/story.ts): the page leads with what customers lose, and the opener says the same
  readings = byStory(readings, (r) => r.weight);
  void openerHolds;
  const email = writeEmail({
    businessName: name,
    host,
    link: pageUrl(slug),
    opener: readings[0] ? giftLine({ name, reasonId: readings[0].id }) : (p.lead?.opener ?? null),
    readings,
    kind,
    offer: p.offer,
    hasServices: Boolean(makeover?.services.length),
    listing: Boolean(place),
    signer,
  });
  const completed = await completePitch(slug, { status, capture, signals, readings, headline: readings[0]?.title ?? null, email, makeover, siteTitle, bookingUrl, siteText: text, error, shot });
  if (completed) designLater(slug);
}

// The could-be design starts after the current response, in its own request; never awaited by the chat.
function designLater(slug: string): void {
  const base = baseUrl();
  try {
    after(() => triggerDesign(slug, base));
  } catch {
    void triggerDesign(slug, base);
  }
}
