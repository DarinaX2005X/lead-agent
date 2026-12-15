// Polled by a proof page while its capture or its could-be design is still running. If the worker that
// started either one died (its request ended first), the next poll takes the job over and finishes it.
import { after } from "next/server";
import { claimStale, failStale, getPitch } from "@/lib/pitch/store";
import { runCapture } from "@/lib/pitch/run";
import { runDesign } from "@/lib/pitch/design";
import { studioProgress } from "@/lib/studio/store";

export const maxDuration = 300;
export const preferredRegion = "iad1";

export async function GET(_req: Request, ctx: RouteContext<"/api/p/[slug]/status">) {
  const { slug } = await ctx.params;
  const p = await getPitch(slug).catch(() => null);
  if (!p) return Response.json({ error: "not_found" }, { status: 404, headers: { "cache-control": "no-store" } });
  if (!p.removed_at) {
    if (p.status === "capturing") {
      if (Date.now() - new Date(p.created_at).getTime() > 3 * 60_000) await failStale(slug);
      else {
        const claimed = await claimStale(slug).catch(() => null);
        if (claimed) after(() => runCapture(slug, null).catch((e) => console.error("pitch resume failed", slug, (e as Error).message)));
      }
    } else if (p.couldbe_status === "building" && Date.now() - new Date(p.updated_at).getTime() > 8_000) {
      // the triggered design request normally holds the lease; this only runs when nobody does
      after(() => runDesign(slug).catch((e) => console.error("design resume failed", slug, (e as Error).message)));
    }
  }
  // the studio's stage and what it has decided so far, for the agent's progress messages
  const prog = p.status !== "capturing" ? await studioProgress(slug).catch(() => null) : null;
  const now = prog?.view.steps.find((x) => x.state === "now") ?? null;
  return Response.json(
    { status: p.status, kind: p.kind, step: p.step, design: p.couldbe_status, removed: Boolean(p.removed_at), studio: prog ? { now: now?.label ?? null, details: prog.details, draftUrl: prog.draftUrl } : null },
    { headers: { "cache-control": "no-store" } },
  );
}
