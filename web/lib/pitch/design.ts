// The could-be design for one business, made AFTER the chat reply by the could-be studio (lib/studio):
// art direction, copy from their own site, the draft rendered in the Luxor Chrome and measured, a
// critic and up to two revisions, within about 80 s. It runs in a request of its own and is stored on
// the pitch; the proof page shows the studio's real steps until it lands. If the worker dies, the
// page's next poll takes the job over (lease in claimDesign) and the studio resumes from its saved steps.
import "server-only";
import { env } from "@/lib/env";
import { placeDetailsForRun } from "@/lib/pitch/place";
import { hostOf } from "@/lib/pitch/readings";
import { baseUrl } from "@/lib/pitch/run";
import { claimDesign, saveDesign } from "@/lib/pitch/store";
import { listingFacts, specInputFor } from "@/lib/studio/data";
import { runStudio, STUDIO_BUDGET_MS } from "@/lib/studio/run";

export const DESIGN_BUDGET_MS = STUDIO_BUDGET_MS;

export async function runDesign(slug: string): Promise<void> {
  const p = await claimDesign(slug);
  if (!p) return;
  const place = await placeDetailsForRun(p.place_id, 3000).catch(() => null);
  const started = Date.now();
  const out = await runStudio({
    slug,
    input: specInputFor(p, place),
    listing: listingFacts(place),
    base: baseUrl(),
    host: p.site_text ? hostOf(p.site_url) || null : null,
  });
  console.log("couldbe done", slug, out.source, `${Date.now() - started} ms`);
  await saveDesign(slug, out.spec, out.source);
}

// Starts the design in its own serverless request (so it has its own time limit), without waiting for it.
export async function triggerDesign(slug: string, base: string): Promise<void> {
  await fetch(`${base}/api/p/${slug}/design`, {
    method: "POST",
    headers: { "x-agent-token": env.agentToken ?? "" },
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  }).catch((e) => console.error("design trigger failed", slug, (e as Error).message));
}
