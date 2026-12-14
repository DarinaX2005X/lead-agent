// Runs the could-be design for one pitch in a request of its own (called by the pitch flow after the
// chat reply). Answers at once; the work continues after the response within maxDuration.
import { timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import { env } from "@/lib/env";
import { runDesign } from "@/lib/pitch/design";

export const maxDuration = 90;
export const preferredRegion = "iad1";

export async function POST(req: Request, ctx: RouteContext<"/api/p/[slug]/design">) {
  const given = Buffer.from(req.headers.get("x-agent-token") ?? "");
  const want = Buffer.from(env.agentToken ?? "");
  if (!want.length || given.length !== want.length || !timingSafeEqual(given, want)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { slug } = await ctx.params;
  after(() => runDesign(slug).catch((e) => console.error("design failed", slug, (e as Error).message)));
  return Response.json({ ok: true }, { status: 202 });
}
