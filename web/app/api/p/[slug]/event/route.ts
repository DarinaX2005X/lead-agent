// Proof page events: open, time on page, the owner's answer, and the request to remove the page.
// No personal data: the visitor is a random id in a first-party cookie, no IP or user agent is stored.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env } from "@/lib/env";
import { takeQuota } from "@/lib/db";
import { getPitch, recordOpen, recordTime, removePitch, setResponse } from "@/lib/pitch/store";
import { previewToken } from "@/lib/pitch/run";

export const preferredRegion = "iad1";

const Body = z.object({
  type: z.enum(["open", "time_on_page", "want", "not_interested", "remove"]),
  valueMs: z.number().int().min(0).max(30 * 60_000).optional(),
  preview: z.string().max(64).optional(),
});

const COOKIE = "ft_v";

// The visitor cookie is "<id>.<signature>": only an id this server issued and signed is trusted.
const sign = (id: string) => createHmac("sha256", `${env.agentToken ?? "frontage"}:visitor`).update(id).digest("base64url").slice(0, 16);

function visitorFrom(req: Request): string | null {
  const m = req.headers.get("cookie")?.match(/(?:^|;\s*)ft_v=([A-Za-z0-9_-]{12,40})\.([A-Za-z0-9_-]{16})/);
  return m && same(m[2], sign(m[1])) ? m[1] : null;
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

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
    if (body.type === "remove") await removePitch(slug, visitor);
    else {
      const record = (await takeQuota(`ans:${slug}:${ipKey}`, 20)) && (await takeQuota(`ans:${slug}`, 200));
      if (record) await setResponse(slug, body.type, visitor);
      return withCookie(new Response(null, { status: 204 }));
    }
  } catch (e) {
    console.error("proof event failed", (e as Error).message);
    return Response.json({ error: "not_saved" }, { status: 503 });
  }
  return withCookie(Response.json({ ok: true }));
}
