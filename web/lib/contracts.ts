// Shared contracts between the Fetch agent, the web API, the Luxor capture server,
// the site-signal module and the proof pages. One definition each; PLAN.md points here.
import { z } from "zod";

// ---------- Agent <-> web API ----------
// The Agentverse-hosted agent forwards every non-empty chat text here:
// POST /api/agent/message, header `x-agent-token: $AGENT_API_TOKEN`.
export const AgentMessageSchema = z.object({
  // Stable pseudonymous id of the ASI:One user: "u_" + 24 hex, HMAC of the sender address
  // computed by the agent. Never the raw agent address.
  senderId: z.string().regex(/^u_[0-9a-f]{24}$/),
  text: z.string().min(1).max(2000),
  // Chat session id from ASI:One, when present (lets "#3" refer to the last list in this chat).
  sessionId: z.string().max(100).optional(),
});
export type AgentMessage = z.infer<typeof AgentMessageSchema>;

export type AgentReply = {
  // Markdown shown in ASI:One. Always present, even on failure (a readable next step).
  text: string;
  // What happened, for logs and tests; never shown raw to the user.
  kind: "leads" | "pitch" | "pitch_pending" | "status" | "clarify" | "help" | "error";
  // Optional ASI:One interactive card payload (card_kind etc.), sent by the agent as MetadataContent.
  card?: Record<string, unknown>;
  elapsedMs: number;
};

// ---------- Parsed request ----------
export const OFFERS = ["website", "seo", "booking", "reviews", "other"] as const;
export type Offer = (typeof OFFERS)[number];

export type ParsedRequest =
  | { intent: "search"; offer: Offer; offerText: string; niche: string; city: string; count: number }
  | { intent: "more" } // next leads from the same search
  | { intent: "pitch"; leadNumber: number } // "make the pitch for #3"
  | { intent: "status" } // "how are my pitches?"
  | { intent: "help" }
  | { intent: "clarify"; missing: ("offer" | "niche" | "city")[]; partial: Partial<{ offer: Offer; offerText: string; niche: string; city: string }> };

// ---------- Site signals (module owned by the Shelled build: web/lib/signals/) ----------
// Pure function, no I/O: scoreSite(input) -> SiteSignals. Works on HTML fetched by the server (v1 search)
// or on the rendered HTML from the Luxor capture (pitch). Must never throw; unknown stays null.
export type SiteInput = {
  businessPhone?: string | null; // verified listing contact, when available
  url: string; // the URL that was requested
  finalUrl?: string; // after redirects
  html: string | null; // null when the site could not be fetched
  // dns_failed = the domain no longer resolves (a real, checkable fault). Any other failure, a 4xx/5xx,
  // or a bot wall means we could NOT see the site: no claims are made about it.
  fetchError?: "timeout" | "unreachable" | "dns_failed" | "http_error" | "not_html" | "blocked" | null;
  httpStatus?: number | null;
  now?: Date; // injectable clock for tests (copyright age)
};

export type SignalId =
  | "no_website"
  | "site_unreachable"
  | "no_https"
  | "no_viewport_meta" // not built for phones
  | "stale_copyright" // footer year is old
  | "no_online_booking"
  | "has_online_booking" // positive fact, lowers fit for "booking"
  | "no_title"
  | "no_meta_description"
  | "builder_template" // Wix/GoDaddy/Weebly default-ish site
  | "flash_or_legacy" // tables layout, <font>, flash
  | "no_click_to_call"
  // from Google Places data, computed in lib/leads (not by the site module)
  | "low_rating"
  | "few_reviews";

export type Signal = {
  id: SignalId;
  // 0..1 how strongly this signal shows the business needs help
  severity: number;
  // The concrete, checkable evidence in plain words, quoting what was found.
  // e.g. "Footer still says © 2016", "No <meta name=viewport>: the page renders as a desktop page on phones".
  evidence: string;
  // which offers this signal argues for
  offers: Offer[];
};

export type SiteSignals = {
  url: string;
  reachable: boolean;
  https: boolean | null;
  copyrightYear: number | null;
  viewportMeta: boolean | null;
  bookingProvider: string | null; // "calendly", "square", ... when found
  generator: string | null; // "WordPress 5.2", "Wix", ...
  signals: Signal[]; // sorted by severity desc
};

// ---------- Leads ----------
export type Lead = {
  n: number; // 1-based number shown in chat ("#3")
  placeId: string; // Google place id (storable)
  name: string;
  address: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  mapsUrl: string | null;
  primaryType: string | null;
  // the one decisive reason this business needs what the freelancer sells
  reason: Signal;
  others: Signal[]; // other findings, weaker
  fit: number; // 0..1 ranking score
  opener: string; // ready first line, built on `reason`
  // what the business published on its own site to reach it (lib/leads/contacts.ts); the phone is not stored
  contacts?: { channels: { kind: string; value: string; url: string | null }[]; checked: string[] };
};

export type LeadSearch = {
  id: string; // search id
  senderId: string;
  offer: Offer;
  offerText: string;
  niche: string;
  city: string;
  leads: Lead[]; // ranked, numbered
  shown: number; // how many already shown (for "more")
  createdAt: string;
};

// ---------- Luxor capture (sandbox/capture-server.mjs, POST /capture) ----------
export type FaultMarkId = "small_text" | "tiny_tap" | "phone_not_tappable" | "stale_copyright" | "overflow";
export type FaultMark = { x: number; y: number; w: number; h: number }; // top-left and size, fractions of the screen

export type CaptureResult =
  | {
      ok: true;
      url: string;
      finalUrl: string;
      status: number | null;
      redirects: string[];
      https: boolean;
      loadedInBudget: boolean;
      navigationMs: number;
      requests: number;
      failedRequests: number;
      consoleErrors: number;
      title: string | null;
      ttfbMs: number | null;
      domContentLoadedMs: number | null;
      loadMs: number | null;
      lcpMs: number | null;
      cls: number;
      transferBytes: number;
      viewportMeta: string | null;
      pageWidthPx: number;
      viewportWidthPx: number;
      horizontalOverflowPx: number;
      smallTextShare: number | null;
      tapTargets: number;
      tinyTapTargets: number;
      // As the visitor sees it: the browser shrinks a page without a mobile layout (visualScale < 1),
      // so sizes above are on-screen sizes. Optional: older capture servers did not send them.
      visualScale?: number;
      textPx?: number | null; // typical (median) on-screen text size
      phoneText?: string | null; // a phone number on the page that no tel: link dials
      // Where each fault sits on the first screen, as fractions (0..1) of the 390 x 844 screenshot,
      // for the numbered snag tags. A fault below the first screen has no entry.
      marks?: Partial<Record<FaultMarkId, FaultMark>>;
      screenshot: { type: "image/jpeg"; width: number; height: number; base64: string };
      html: string;
      htmlTruncated: boolean;
      browser: string;
      capturedAt: string;
      elapsedMs: number;
    }
  | { ok: false; error: "invalid_url" | "unreachable" | "timeout" | "capture_failed" | "unauthorized"; detail?: string; url?: string; elapsedMs?: number };

// ---------- Pitch and proof page (v2) ----------
export type PitchStatus = "capturing" | "ready" | "failed";

export type Pitch = {
  slug: string; // public proof page path: /p/<slug>, unguessable (10+ chars)
  senderId: string; // owner (hashed ASI:One sender)
  searchId: string | null;
  placeId: string; // business identity; Places content is fetched live at render, never stored
  siteUrl: string;
  siteTitle: string | null; // from the business's own site
  offer: Offer;
  status: PitchStatus;
  capture: Omit<Extract<CaptureResult, { ok: true }>, "screenshot" | "html"> | null; // measured facts
  signals: SiteSignals | null; // from the rendered HTML
  headline: string | null; // the one problem the page leads with
  email: { subject: string; body: string } | null; // for the freelancer, links to the page
  // "could be" page content extracted by the LLM from the business's OWN site HTML (not Places)
  makeover: { tagline: string; services: string[]; cta: string } | null;
  createdAt: string;
  updatedAt: string;
};

export type ProofEventType = "open" | "time_on_page" | "want" | "not_interested";
export type ProofEvent = { slug: string; type: ProofEventType; valueMs?: number; at: string };

export type PitchStatusRow = {
  slug: string;
  name: string | null;
  status: PitchStatus;
  opens: number;
  lastOpenAt: string | null;
  totalTimeMs: number;
  response: "want" | "not_interested" | null;
};
