// Proof page events: open, time on page, the owner's answer, and the request to remove the page.
// No personal data: the visitor is a random id in a first-party cookie, no IP or user agent is stored.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "@/lib/env";
import { takeQuota } from "@/lib/db";
import { getPitch, recordOpen, recordTime, removePitch, setReminder, setResponse } from "@/lib/pitch/store";
import { previewToken } from "@/lib/pitch/run";
import { VISITOR_COOKIE, signVisitor, sameString, visitorFromCookieHeader } from "@/lib/pitch/visitor";
import { COMMENT_MAX, cleanText as clean, validContact } from "@/lib/pitch/reply";

export const preferredRegion = "iad1";

const Body = z.object({
  type: z.enum(["open", "time_on_page", "want", "not_interested", "remove", "remind"]),
  valueMs: z.number().int().min(0).max(30 * 60_000).optional(),
  preview: z.string().max(64).optional(),
  contact: z.string().max(200).optional(), // "I want this": an email or a phone, required
  comment: z.string().max(1200).optional(), // optional comment, or the reason for "Not interested"
});

const COOKIE = VISITOR_COOKIE;
const sign = signVisitor;
const same = sameString;
const visitorFrom = (req: Request) => visitorFromCookieHeader(req.headers.get("cookie"));

export async function POST(req: Request, ctx: RouteContext<"/api/p/[slug]/event">) {
  const { slug } = await ctx.params;
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(JSON.parse(await req.text()));
  } catch {
    return Response.json({ error: "invalid_event" }, { status: 400 });
  }
  const p = await getPitch(slug).catch(() => null);
  if (!p) return Response.json({ error: "not_found" }, { status: 404 });
  if (p.removed_at) return Response.json({ error: "removed" }, { status: 410 });

  let visitor = visitorFrom(req);
  const fresh = !visitor;
  if (!visitor) visitor = randomBytes(12).toString("base64url");

  // The client: the address Vercel itself saw (x-vercel-forwarded-for / x-real-ip are set by the platform;
  // the first x-forwarded-for entry is the client's own claim and is not used), kept only as a keyed hash
  // that changes every day, plus the browser's cookie id when it already had one.
  const ip = req.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip")?.trim() || "unknown";
  const day = new Date().toISOString().slice(0, 10);
  const ipKey = createHmac("sha256", `${env.agentToken ?? "frontage"}:${day}`).update(ip).digest("base64url").slice(0, 16);
  const client = fresh ? `ip.${ipKey}` : `v.${visitor}`;

  const withCookie = (res: Response) => {
    if (fresh) {
      const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
      res.headers.append("set-cookie", `${COOKIE}=${visitor}.${sign(visitor!)}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${secure}`);
    }
    return res;
  };

  try {
    if (body.type === "open" || body.type === "time_on_page") {
      // Counting events are always accepted (204) and only RECORDED when they pass, in this order: the
      // address, then the browser, then (for opens) one per client per half hour, and last the page's
      // daily ceiling, which only what passed the others counts toward. A flood never answers the owner 429.
      const half = Math.floor(Date.now() / 1_800_000);
      const record =
        (await takeQuota(`evip:${ipKey}`, 600)) &&
        (fresh || (await takeQuota(`ev:${slug}:${visitor}`, 120))) &&
        (body.type !== "open" || (await takeQuota(`open:${slug}:${client}:${half}`, 1))) &&
        (await takeQuota(`evslug:${slug}`, 2000));
      if (record) {
        if (body.type === "open") await recordOpen(slug, visitor, Boolean(body.preview && same(body.preview, previewToken(slug))));
        else if ((body.valueMs ?? 0) >= 1000) await recordTime(slug, visitor, body.valueMs!);
      }
      return withCookie(new Response(null, { status: 204 }));
    }
    // Removing is idempotent and always allowed. An answer is limited per network address (as the
    // platform saw it), then by a small per-page ceiling; past either it is accepted but not recorded.
    // "Remind me in a month": a date for the designer, limited like an answer; the page says it once stored
    if (body.type === "remind") {
      const allowed = (await takeQuota(`ans:${slug}:${ipKey}`, 20)) && (await takeQuota(`ans:${slug}`, 200));
      if (!allowed) return withCookie(Response.json({ error: "too_many" }, { status: 429 }));
      const dueAt = await setReminder(slug, 30);
      return withCookie(Response.json({ ok: true, stored: true, dueAt }));
    }
    if (body.type === "remove") {
      // The freelancer's own browser never removes the page (it is theirs to send, not to take down).
      if (p.sender_visitor && p.sender_visitor === visitor) return withCookie(Response.json({ error: "sender" }, { status: 403 }));
      const result = await removePitch(slug, visitor);
      return withCookie(Response.json({ ok: true, result }));
    } else {
      // "I want this" carries a way to reach them; the answer is confirmed only once it is stored
      const contact = body.type === "want" ? validContact(body.contact) : null;
      if (body.type === "want" && !contact) return withCookie(Response.json({ error: "contact" }, { status: 422 }));
      const comment = clean(body.comment, COMMENT_MAX);
      const allowed = (await takeQuota(`ans:${slug}:${ipKey}`, 20)) && (await takeQuota(`ans:${slug}`, 200));
      if (!allowed) return withCookie(Response.json({ error: "too_many" }, { status: 429 }));
      const stored = await setResponse(slug, body.type, visitor, contact, comment);
      if (!stored) return withCookie(Response.json({ error: "not_saved" }, { status: 503 }));
      return withCookie(Response.json({ ok: true, stored: true }));
    }
  } catch (e) {
    console.error("proof event failed", (e as Error).message);
    return Response.json({ error: "not_saved" }, { status: 503 });
  }
  return withCookie(Response.json({ ok: true }));
}
