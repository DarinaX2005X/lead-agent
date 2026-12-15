// The could-be design for one business, made AFTER the chat reply by the could-be studio (lib/studio):
// it reads their site, plans the page from what the site is for, builds it from their own content,
// renders it in the Luxor Chrome and has a critic look at it, within about four minutes. It runs in a
// request of its own and is stored on the pitch; the proof page shows the studio's real steps until it
// lands. If the worker dies, the page's next poll takes the job over (lease in claimDesign) and the
// studio resumes from its saved steps.
import "server-only";
import { env } from "@/lib/env";
import { baseUrl } from "@/lib/pitch/run";
import { claimDesign, keepPrevious, releaseDesign, saveDesign } from "@/lib/pitch/store";
import { runStudio, STUDIO_BUDGET_MS } from "@/lib/studio/run";

export const DESIGN_BUDGET_MS = STUDIO_BUDGET_MS;

export async function runDesign(slug: string): Promise<void> {
  const p = await claimDesign(slug);
  if (!p) return;
  const started = Date.now();
  const out = await runStudio({ slug, base: baseUrl() });
  if ("waiting" in out) {
    // its drafts could not be checked in the browser yet: the next poll after the wait tries again
    await releaseDesign(slug);
    return;
  }
  if ("unchecked" in out) {
    // nothing unchecked is published: a page published before shows that version again, a first one waits
    if (await keepPrevious(slug)) console.log("couldbe kept the previous page", slug);
    else await releaseDesign(slug);
    return;
  }
  if ("paused" in out) {
    // the next step needs a fresh request: let go of the lease and start it
    await releaseDesign(slug);
    await triggerDesign(slug, baseUrl());
    return;
  }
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
