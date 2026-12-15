// POST: runs the could-be studio for one pitch in a request of its own (called by the pitch flow
// after the chat reply). Answers at once; the work continues after the response within maxDuration.
// GET: the studio's real steps for the proof page's could-be phone (our own words only, public).
import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { env } from "@/lib/env";
import { runDesign } from "@/lib/pitch/design";
import { getPitch } from "@/lib/pitch/store";
import { studioProgress } from "@/lib/studio/store";
import { studioView } from "@/lib/studio/progress";

export const maxDuration = 300;
export const preferredRegion = "iad1";

export async function POST(req: Request, ctx: RouteContext<"/api/p/[slug]/design">) {
  const given = Buffer.from(req.headers.get("x-agent-token") ?? "");
  const want = Buffer.from(env.agentToken ?? "");
  if (!want.length || given.length !== want.length || !timingSafeEqual(given, want)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { slug } = await ctx.params;
  after(() => runDesign(slug).catch((e) => console.error("design failed", slug, (e as Error).message)));
  return Response.json({ ok: true }, { status: 202 });
}

export async function GET(_req: Request, ctx: RouteContext<"/api/p/[slug]/design">) {
  const { slug } = await ctx.params;
  const headers = { "cache-control": "no-store" };
  const p = await getPitch(slug).catch(() => null);
  if (!p || p.removed_at) return Response.json({ error: "not_found" }, { status: 404, headers });
  const progress = await studioProgress(slug);
  const done = p.couldbe_status === "ready";
  return Response.json(
    {
      design: p.couldbe_status,
      view: progress?.view ?? studioView([], done),
      note: done ? (progress?.note ?? null) : null,
      details: progress?.details ?? null,
      draftUrl: progress?.draftUrl ?? null,
    },
    { headers },
  );
}
