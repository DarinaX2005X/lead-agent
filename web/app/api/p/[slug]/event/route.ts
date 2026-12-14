// Proof page events: open, time on page, the owner's answer, and the request to remove the page.
// No personal data: the visitor is a random id in a first-party cookie, no IP or user agent is stored.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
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

function visitorFrom(req: Request): string | null {
  const m = req.headers.get("cookie")?.match(/(?:^|;\s*)ft_v=([A-Za-z0-9_-]{12,40})/);
  return m ? m[1] : null;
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

  // a page cannot be flooded: events per page per day are capped
  if (!(await takeQuota(`ev:${slug}`, 600))) return Response.json({ error: "busy" }, { status: 429 });

  try {
    if (body.type === "open") await recordOpen(slug, visitor, Boolean(body.preview && same(body.preview, previewToken(slug))));
    else if (body.type === "time_on_page") {
      if ((body.valueMs ?? 0) >= 1000) await recordTime(slug, visitor, body.valueMs!);
    } else if (body.type === "remove") await removePitch(slug, visitor);
    else await setResponse(slug, body.type, visitor);
  } catch (e) {
    console.error("proof event failed", (e as Error).message);
    return Response.json({ error: "not_saved" }, { status: 503 });
  }

  const res = Response.json({ ok: true });
  if (fresh) {
    const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
    res.headers.append("set-cookie", `${COOKIE}=${visitor}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${secure}`);
  }
  return res;
}
